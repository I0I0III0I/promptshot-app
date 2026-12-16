#[path = "../../src-tauri/src/scroll_session.rs"]
mod scroll_session;
#[path = "../../src-tauri/src/scroll_stitch.rs"]
mod scroll_stitch;
use scroll_session::*;
fn frame(offset: usize) -> Vec<u8> {
    (offset..offset + 8)
        .flat_map(|y| (0..4).flat_map(move |x| [y as u8, x as u8, (y * x) as u8]))
        .collect()
}
#[test]
fn explicit_stop_requires_motion_and_never_infers_end() {
    let mut s = Vertical::new(4, 8, &frame(0)).unwrap();
    assert!(s.finish().is_err());
    let mut s = Vertical::new(4, 8, &frame(0)).unwrap();
    assert_eq!(s.push(&frame(0)).unwrap(), Observation::NoMotionUnknown);
    assert_eq!(s.push(&frame(3)).unwrap(), Observation::Moved);
    let r = s.finish().unwrap();
    assert_eq!((r.width, r.height), (4, 11));
    assert_eq!(
        r.rgb,
        (0..11)
            .flat_map(|y| (0..4).flat_map(move |x| [y, x, y * x]))
            .collect::<Vec<u8>>()
    );
}
#[test]
fn failed_registration_cannot_publish_prefix() {
    let mut s = Vertical::new(4, 8, &frame(0)).unwrap();
    s.push(&frame(3)).unwrap();
    assert!(s.push(&vec![99; 96]).is_err());
    assert!(s.finish().is_err());
}
#[test]
fn physical_negative_origin_and_overflow_refusal() {
    assert!(validate_region([-1920, -1200, 1920, 1200], [-1800, -1100, 640, 480]).is_ok());
    for r in [
        [i32::MAX, 0, 2, 2],
        [-1921, -1100, 640, 480],
        [0, 0, 8193, 1],
        [0, 0, 8192, 8192],
    ] {
        assert!(validate_region([-1920, -1200, 1920, 1200], r).is_err());
    }
}
#[test]
fn hud_never_overlaps_content_and_fullscreen_is_refused() {
    let m = [-1920, 0, 1920, 1080];
    let r = [-1800, 100, 640, 480];
    let h = hud_region(m, r, 460, 210).unwrap();
    assert!(
        h[0] + h[2] <= r[0] || r[0] + r[2] <= h[0] || h[1] + h[3] <= r[1] || r[1] + r[3] <= h[1]
    );
    assert!(hud_region(m, m, 460, 210).is_err());
}
#[test]
fn view_budget_includes_first_frame_and_failure_is_terminal() {
    let mut s = Vertical::new(4, 8, &frame(0)).unwrap();
    for _ in 1..128 {
        assert_eq!(s.push(&frame(0)).unwrap(), Observation::NoMotionUnknown);
    }
    assert!(s.push(&frame(0)).is_err());
    assert!(s.finish().is_err());
}
#[test]
fn extreme_negative_monitor_origin_never_panics() {
    assert!(hud_region([i32::MIN, 0, 1920, 1080], [i32::MIN, 0, 640, 480], 460, 210).is_ok());
}
