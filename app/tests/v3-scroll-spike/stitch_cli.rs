#[path = "../../src-tauri/src/scroll_stitch.rs"]
mod scroll_stitch;
use scroll_stitch::*;
fn main() {
    if let Err(e) = run() {
        eprintln!("{e}");
        std::process::exit(2)
    }
}
fn run() -> Result<(), String> {
    let a: Vec<String> = std::env::args().collect();
    if a.len() < 7 {
        return Err("axis width height output.rgb frame.rgb ...".into());
    }
    let axis = match a[1].as_str() {
        "vertical" => Axis::Vertical,
        "horizontal" => Axis::Horizontal,
        _ => return Err("axis".into()),
    };
    let w: usize = a[2].parse().map_err(|_| "width")?;
    let h: usize = a[3].parse().map_err(|_| "height")?;
    let n = checked_len(w, h).map_err(|e| format!("{e:?}"))?;
    let read = |p: &str| -> Result<Vec<u8>, String> {
        if std::fs::metadata(p).map_err(|e| e.to_string())?.len() != n as u64 {
            return Err("frame length".into());
        }
        std::fs::read(p).map_err(|e| e.to_string())
    };
    let mut s = Stitcher::new(axis, w, h, &read(&a[5])?).map_err(|e| format!("{e:?}"))?;
    for (i, p) in a[6..].iter().enumerate() {
        let frame = read(p)?;
        let t = std::time::Instant::now();
        let r = s.push(w, h, &frame).map_err(|e| format!("{e:?}"))?;
        println!(
            "step={} progress={:?} registration_us={}",
            i + 1,
            r,
            t.elapsed().as_micros()
        );
    }
    let r = s.finish().map_err(|e| format!("{e:?}"))?;
    std::fs::write(&a[4], &r.rgb).map_err(|e| e.to_string())?;
    println!(
        "result={}x{} stop=ExplicitCallerStop_NotAutomaticEnd",
        r.width, r.height
    );
    Ok(())
}
