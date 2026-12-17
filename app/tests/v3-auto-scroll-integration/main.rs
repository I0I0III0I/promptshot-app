#[path = "../../src-tauri/src/scroll_auto.rs"]
mod auto;
#[path = "../../src-tauri/src/scroll_stitch.rs"]
mod scroll_stitch;
use auto::Auto;
use scroll_stitch::{Axis, Raster};
use std::time::Instant;

// Independent coordinate oracle: no registration output/offset enters Auto.
fn oracle(w: usize, h: usize, ox: usize, oy: usize) -> Vec<u8> {
    let mut v = Vec::with_capacity(w * h * 3);
    for y in oy..oy + h {
        for x in ox..ox + w {
            let mut z = (x as u64).wrapping_mul(0x9e3779b185ebca87)
                ^ (y as u64).wrapping_mul(0xc2b2ae3d27d4eb4f);
            z ^= z >> 30;
            z = z.wrapping_mul(0xbf58476d1ce4e5b9);
            z ^= z >> 27;
            v.extend_from_slice(&[(z >> 8) as u8, (z >> 24) as u8, (z >> 40) as u8]);
        }
    }
    v
}
fn frame(axis: Axis, w: usize, h: usize, p: usize) -> Vec<u8> {
    match axis {
        Axis::Vertical => oracle(w, h, 0, p),
        Axis::Horizontal => oracle(w, h, p, 0),
    }
}
fn run(axis: Axis, w: usize, h: usize, positions: &[usize]) -> (Auto, Vec<u128>) {
    let mut a = Auto::new(axis, w, h, 0);
    let mut timings = Vec::new();
    for (i, p) in positions.iter().enumerate() {
        let rgb = frame(axis, w, h, *p);
        let start = Instant::now();
        a.sample(i as u64 * 100, rgb).unwrap();
        timings.push(start.elapsed().as_micros());
    }
    (a, timings)
}
fn exact(a: Auto, axis: Axis, w: usize, h: usize, last: usize) -> Raster {
    let r = a.finish().unwrap();
    let (ew, eh) = match axis {
        Axis::Vertical => (w, h + last),
        Axis::Horizontal => (w + last, h),
    };
    assert_eq!((r.width, r.height), (ew, eh));
    assert_eq!(r.rgb, oracle(ew, eh, 0, 0));
    r
}
fn stopped(axis: Axis, w: usize, h: usize, p: &[usize]) -> Raster {
    let (mut a, _) = run(axis, w, h, p);
    a.request_stop((p.len() - 1) as u64 * 100).unwrap();
    exact(a, axis, w, h, *p.last().unwrap())
}
fn seeded() -> Auto {
    run(Axis::Vertical, 64, 160, &[0, 0]).0
}

#[test]
fn slow_continuous() {
    stopped(Axis::Vertical, 64, 160, &[0, 0, 1, 2, 3, 4, 5, 5]);
}
#[test]
fn fast_continuous() {
    stopped(Axis::Vertical, 64, 160, &[0, 0, 100, 200, 300, 400, 400]);
}
#[test]
fn horizontal_continuous() {
    stopped(Axis::Horizontal, 160, 64, &[0, 0, 100, 200, 300, 300]);
}
#[test]
fn boundary_overlap_25_percent() {
    stopped(Axis::Vertical, 64, 160, &[0, 0, 120, 240, 240]);
}
#[test]
fn duplicates_do_not_count_as_moves_or_end() {
    let p = vec![0; 200];
    let (mut a, _) = run(Axis::Vertical, 64, 160, &p);
    assert_eq!(a.moves, 0);
    assert!(!a.ready());
    a.request_stop(19900).unwrap();
    assert!(a.finish().is_err());
}
#[test]
fn duplicates_between_moves() {
    stopped(Axis::Vertical, 64, 160, &[0, 0, 20, 20, 20, 40, 40]);
}
#[test]
fn no_explicit_stop_no_publish() {
    assert!(run(Axis::Vertical, 64, 160, &[0, 0, 20, 20])
        .0
        .finish()
        .is_err());
}
#[test]
fn stop_waits_for_tail() {
    let (mut a, _) = run(Axis::Vertical, 64, 160, &[0, 0, 20]);
    a.request_stop(200).unwrap();
    assert!(!a.ready());
    a.sample(300, frame(Axis::Vertical, 64, 160, 20)).unwrap();
    assert!(a.ready());
    exact(a, Axis::Vertical, 64, 160, 20);
}
#[test]
fn stop_continuing_motion_times_out() {
    let mut a = seeded();
    a.request_stop(100).unwrap();
    for i in 2..6 {
        a.sample(
            i * 100,
            frame(Axis::Vertical, 64, 160, (i as usize - 1) * 5),
        )
        .unwrap();
    }
    assert!(a.sample(600, frame(Axis::Vertical, 64, 160, 25)).is_err());
    assert!(a.finish().is_err());
}
#[test]
fn cancel_pending_drops_pixels_and_late_frame() {
    let (mut a, _) = run(Axis::Vertical, 64, 160, &[0, 0, 20]);
    a.cancel();
    assert_eq!(a.retained_bytes(), 0);
    assert!(!a.due(300));
    assert!(a.sample(300, frame(Axis::Vertical, 64, 160, 20)).is_err());
    assert!(a.finish().is_err());
}
#[test]
fn cancel_after_stop_before_publish() {
    let (mut a, _) = run(Axis::Vertical, 64, 160, &[0, 0, 20, 20]);
    a.request_stop(300).unwrap();
    a.cancel();
    assert!(a.finish().is_err());
}
#[test]
fn animation_then_recovery() {
    let mut a = seeded();
    let mut bad = frame(Axis::Vertical, 64, 160, 10);
    for p in bad.iter_mut().step_by(13) {
        *p ^= 255;
    }
    a.sample(200, bad).unwrap();
    a.sample(300, frame(Axis::Vertical, 64, 160, 20)).unwrap();
    a.sample(400, frame(Axis::Vertical, 64, 160, 20)).unwrap();
    assert!(a.quarantined > 1);
    a.request_stop(400).unwrap();
    exact(a, Axis::Vertical, 64, 160, 20);
}
#[test]
fn partial_new_tail_is_not_committed() {
    let mut a = seeded();
    let mut torn = frame(Axis::Vertical, 64, 160, 20);
    torn[150 * 64 * 3..].fill(255); // overlap looks exact; newly exposed tail is invalid
    a.sample(200, torn).unwrap();
    a.sample(300, frame(Axis::Vertical, 64, 160, 40)).unwrap();
    a.sample(400, frame(Axis::Vertical, 64, 160, 40)).unwrap();
    a.request_stop(400).unwrap();
    exact(a, Axis::Vertical, 64, 160, 40);
}
#[test]
fn persistent_animation_refused() {
    let mut a = seeded();
    let mut refused = false;
    for i in 2..9 {
        let mut f = frame(Axis::Vertical, 64, 160, 10);
        for b in &mut f {
            *b ^= i as u8;
        }
        if a.sample(i * 100, f).is_err() {
            refused = true;
            break;
        }
    }
    assert!(refused);
    assert!(a.finish().is_err());
}
#[test]
fn loss_of_overlap_never_publishes_prefix() {
    let (mut a, _) = run(Axis::Vertical, 64, 160, &[0, 0, 20, 20]);
    let mut refused = false;
    for i in 4..10 {
        if a.sample(i * 100, frame(Axis::Vertical, 64, 160, 220))
            .is_err()
        {
            refused = true;
            break;
        }
    }
    assert!(refused);
    assert_eq!(a.retained_bytes(), 0);
    assert!(a.finish().is_err());
}
#[test]
fn backwards_scroll_refused() {
    let (mut a, _) = run(Axis::Vertical, 64, 160, &[0, 0, 30, 30]);
    let mut refused = false;
    for i in 4..10 {
        if a.sample(i * 100, frame(Axis::Vertical, 64, 160, 20))
            .is_err()
        {
            refused = true;
            break;
        }
    }
    assert!(refused);
    assert!(a.finish().is_err());
}
#[test]
fn periodic_ambiguity_refused() {
    let mut a = Auto::new(Axis::Vertical, 64, 160, 0);
    let f = |offset: usize| {
        let mut v = vec![0; 64 * 160 * 3];
        for y in 0..160 {
            v[y * 64 * 3..(y + 1) * 64 * 3].fill(((y + offset) % 8) as u8);
        }
        v
    };
    a.sample(0, f(0)).unwrap();
    a.sample(100, f(0)).unwrap();
    assert!(a.sample(200, f(1)).is_err());
    assert!(a.finish().is_err());
}
#[test]
fn invalid_shape_refused() {
    let mut a = seeded();
    assert!(a.sample(200, vec![1, 2, 3]).is_err());
    assert!(a.finish().is_err());
}
#[test]
fn session_timeout_refused() {
    let mut a = seeded();
    assert!(a
        .sample(300000, frame(Axis::Vertical, 64, 160, 10))
        .is_err());
}
#[test]
fn clock_and_frequency() {
    let mut a = seeded();
    assert!(!a.due(199));
    assert!(a.sample(150, frame(Axis::Vertical, 64, 160, 10)).is_err());
    assert!(a.sample(99, vec![]).is_err());
}
#[test]
fn move_capacity_refused() {
    let mut a = seeded();
    let mut refused = false;
    for i in 1..132 {
        if a.sample((i + 1) * 100, frame(Axis::Vertical, 64, 160, i as usize))
            .is_err()
        {
            refused = true;
            break;
        }
    }
    assert!(refused);
    assert!(a.finish().is_err());
}
#[test]
fn output_bounds_refused() {
    let mut a = seeded();
    let mut refused = false;
    for i in 1..75 {
        if a.sample(
            (i + 1) * 100,
            frame(Axis::Vertical, 64, 160, i as usize * 120),
        )
        .is_err()
        {
            refused = true;
            break;
        }
    }
    assert!(refused);
    assert!(a.finish().is_err());
}
#[test]
fn stale_stop_requires_fresh_sample() {
    let (mut a, _) = run(Axis::Vertical, 64, 160, &[0, 0, 20, 20]);
    a.request_stop(350).unwrap();
    assert!(!a.ready());
    a.sample(400, frame(Axis::Vertical, 64, 160, 20)).unwrap();
    exact(a, Axis::Vertical, 64, 160, 20);
}
#[test]
fn known_limit_identical_corrupt_tail_is_indistinguishable() {
    let mut a = seeded();
    let mut torn = frame(Axis::Vertical, 64, 160, 20);
    torn[150 * 64 * 3..].fill(255);
    a.sample(200, torn.clone()).unwrap();
    a.sample(300, torn).unwrap();
    a.request_stop(300).unwrap();
    let r = a.finish().unwrap();
    // Deliberately exposes a limitation, NOT an acceptance of correct output.
    assert_ne!(r.rgb, oracle(64, 180, 0, 0));
}
#[test]
fn settle_only_loses_continuous_fast_path() {
    let p = [0, 0, 100, 200, 300, 400, 400];
    let mut naive =
        scroll_stitch::Stitcher::new(Axis::Vertical, 64, 160, &frame(Axis::Vertical, 64, 160, 0))
            .unwrap();
    assert!(naive
        .push(64, 160, &frame(Axis::Vertical, 64, 160, 400))
        .is_err());
    stopped(Axis::Vertical, 64, 160, &p);
}
fn wall_clock(out: &str) {
    let mut a = Auto::new(Axis::Vertical, 640, 480, 0);
    let start = Instant::now();
    let mut timestamps = Vec::new();
    let mut costs = Vec::new();
    let mut last = 0;
    loop {
        let now = start.elapsed().as_millis() as u64;
        if !a.due(now) {
            std::thread::sleep(std::time::Duration::from_millis(1));
            continue;
        }
        // Synthetic source determined by wall clock, not by registration result.
        let p = if now < 200 {
            0
        } else {
            (((now - 200) / 100 + 1) * 20).min(200) as usize
        };
        let begin = Instant::now();
        let rgb = frame(Axis::Vertical, 640, 480, p);
        a.sample(now, rgb).unwrap();
        costs.push(begin.elapsed().as_micros());
        timestamps.push(now);
        last = p;
        if now >= 1300 {
            a.request_stop(now).unwrap();
            if a.ready() {
                break;
            }
        }
        assert!(now < 2000, "wall-clock schedule failed to stop");
    }
    let r = exact(a, Axis::Vertical, 640, 480, last);
    let intervals: Vec<u64> = timestamps.windows(2).map(|t| t[1] - t[0]).collect();
    let json=format!("{{\"timestamps_ms\":{timestamps:?},\"interval_min_ms\":{},\"interval_max_ms\":{},\"capture_synthetic_plus_policy_max_us\":{},\"exact_rgb\":true,\"width\":{},\"height\":{}}}",intervals.iter().min().unwrap(),intervals.iter().max().unwrap(),costs.iter().max().unwrap(),r.width,r.height);
    std::fs::write(format!("{out}/wall-clock.json"), &json).unwrap();
    println!("{json}");
}
fn main() {
    let out = std::env::args().nth(1).expect("fresh output directory");
    wall_clock(&out);
    for (name, axis, w, h, step, n) in [
        ("slow", Axis::Vertical, 640, 480, 4, 40),
        ("fast", Axis::Vertical, 640, 480, 300, 16),
        ("fullhd", Axis::Vertical, 1920, 1080, 200, 16),
        ("horizontal", Axis::Horizontal, 1280, 720, 300, 16),
    ] {
        let mut p = vec![0, 0];
        for i in 1..=n {
            p.push(i * step);
        }
        p.push(n * step);
        let (mut a, mut timings) = run(axis, w, h, &p);
        let moves = a.moves;
        let samples = a.samples;
        a.request_stop((p.len() - 1) as u64 * 100).unwrap();
        let r = exact(a, axis, w, h, n * step);
        timings.sort_unstable();
        let mean = timings.iter().sum::<u128>() as f64 / timings.len() as f64;
        println!("{{\"scenario\":\"{name}\",\"width\":{},\"height\":{},\"samples\":{samples},\"moves\":{moves},\"policy_mean_us\":{mean:.3},\"policy_p95_us\":{},\"policy_max_us\":{},\"exact_rgb\":true,\"virtual_period_ms\":100}}",r.width,r.height,timings[(timings.len()-1)*95/100],timings.last().unwrap());
        let mut ppm = format!("P6\n{} {}\n255\n", r.width, r.height).into_bytes();
        ppm.extend_from_slice(&r.rgb);
        std::fs::write(format!("{out}/{name}.ppm"), ppm).unwrap();
    }
}

#[test]
fn repeated_stop_does_not_poison_later_tail_samples() {
    let mut a = seeded();
    a.sample(200, frame(Axis::Vertical, 64, 160, 40)).unwrap();
    a.request_stop(250).unwrap();
    a.sample(300, frame(Axis::Vertical, 64, 160, 50)).unwrap();
    a.request_stop(250).unwrap();
    a.sample(400, frame(Axis::Vertical, 64, 160, 50)).unwrap();
    exact(a, Axis::Vertical, 64, 160, 50);
}
