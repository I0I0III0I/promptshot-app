#[path = "../../src-tauri/src/scroll_stitch.rs"]
mod scroll_stitch;
use scroll_stitch::*;
#[test]
fn cancel_discards_partial() {
    let a: Vec<u8> = (0..80).flat_map(|i| [i, i, 0]).collect();
    let mut s = Stitcher::new(Axis::Vertical, 4, 12, &a[..144]).unwrap();
    s.push(4, 12, &a[48..192]).unwrap();
    s.cancel();
    assert!(matches!(s.finish(), Err(Error::Cancelled)));
}
#[test]
fn horizontal_exact_new_columns() {
    let full: Vec<u8> = (0..4)
        .flat_map(|y| (0..16).flat_map(move |x| [x, y, 0]))
        .collect();
    let left: Vec<u8> = full
        .chunks(48)
        .flat_map(|r| r[..36].iter().copied())
        .collect();
    let right: Vec<u8> = full
        .chunks(48)
        .flat_map(|r| r[12..].iter().copied())
        .collect();
    let mut s = Stitcher::new(Axis::Horizontal, 12, 4, &left).unwrap();
    assert_eq!(s.push(12, 4, &right), Ok(Progress::Moved(4)));
    let r = s.finish().unwrap();
    assert_eq!((r.width, r.height), (16, 4));
    assert_eq!(r.rgb, full);
}
#[test]
fn repeated_pattern_is_ambiguous() {
    let a: Vec<u8> = (0..32).flat_map(|y| [y % 4, 0, 0]).collect();
    let b: Vec<u8> = (0..32).flat_map(|y| [(y + 1) % 4, 0, 0]).collect();
    let mut s = Stitcher::new(Axis::Vertical, 1, 32, &a).unwrap();
    assert_eq!(s.push(1, 32, &b), Err(Error::Ambiguous));
}
#[test]
fn animated_pixels_refused() {
    let a = vec![0; 4 * 12 * 3];
    let b = vec![1; 4 * 12 * 3];
    let mut s = Stitcher::new(Axis::Vertical, 4, 12, &a).unwrap();
    assert_eq!(s.push(4, 12, &b), Err(Error::NoOverlap));
}
#[test]
fn tiny_changed_frame_refused_without_panic() {
    let mut s = Stitcher::new(Axis::Vertical, 1, 1, &[0, 0, 0]).unwrap();
    assert_eq!(s.push(1, 1, &[1, 0, 0]), Err(Error::NoOverlap));
}
#[test]
fn limit_math_exact_boundary() {
    assert_eq!(checked_len(8192, 2048), Ok(16 * 1024 * 1024 * 3));
    assert_eq!(checked_len(8192, 2049), Err(Error::Bounds));
    assert_eq!(checked_len(8192, 1), Ok(8192 * 3));
    assert_eq!(checked_len(usize::MAX, usize::MAX), Err(Error::Bounds));
}
#[test]
fn no_motion_does_not_claim_end() {
    let a = vec![3; 12 * 4 * 3];
    let mut s = Stitcher::new(Axis::Vertical, 4, 12, &a).unwrap();
    assert_eq!(s.push(4, 12, &a), Ok(Progress::NoMotionUnknown));
}
#[test]
fn bounds_before_copy() {
    assert!(matches!(
        Stitcher::new(Axis::Vertical, 8193, 1, &[]),
        Err(Error::Bounds)
    ));
    assert!(matches!(
        Stitcher::new(Axis::Vertical, 0, 12, &[]),
        Err(Error::Bounds)
    ));
    assert!(matches!(
        Stitcher::new(Axis::Vertical, 8192, 8192, &[]),
        Err(Error::Bounds)
    ));
}
#[test]
fn vertical_exact_new_rows() {
    let a: Vec<u8> = (0..80).flat_map(|i| [i, i, 0]).collect();
    let mut s = Stitcher::new(Axis::Vertical, 4, 12, &a[..144]).unwrap();
    assert_eq!(s.push(4, 12, &a[48..192]), Ok(Progress::Moved(4)));
    let r = s.finish().unwrap();
    assert_eq!((r.width, r.height), (4, 16));
    assert_eq!(r.rgb, &a[..192]);
}
