#[path = "../../src-tauri/src/scroll_session.rs"] mod scroll_session;
#[path = "../../src-tauri/src/scroll_stitch.rs"] mod scroll_stitch;
use scroll_session::{Manual, Observation};
use scroll_stitch::Axis;
fn frame(axis: Axis, offset: usize, w: usize, h: usize) -> Vec<u8> {
    (0..h).flat_map(|y| (0..w).flat_map(move |x| {
        let (x,y)=match axis {Axis::Horizontal=>(x+offset,y),Axis::Vertical=>(x,y+offset)};
        [(x % 251) as u8,(y % 251) as u8,((x*17+y*31) % 253) as u8]
    })).collect()
}
#[test]
fn horizontal_product_policy_has_exact_row_major_output_and_unknown_end() {
    let mut s=Manual::with_axis(Axis::Horizontal,8,4,&frame(Axis::Horizontal,0,8,4)).unwrap();
    assert_eq!(s.push(&frame(Axis::Horizontal,0,8,4)).unwrap(),Observation::NoMotionUnknown);
    assert_eq!(s.push(&frame(Axis::Horizontal,3,8,4)).unwrap(),Observation::Moved);
    assert_eq!(s.push(&frame(Axis::Horizontal,6,8,4)).unwrap(),Observation::Moved);
    let r=s.finish().unwrap();
    assert_eq!((r.width,r.height),(14,4));
    assert_eq!(r.rgb,frame(Axis::Horizontal,0,14,4));
}
#[test]
fn vertical_policy_still_has_exact_output() {
    let mut s=Manual::with_axis(Axis::Vertical,4,8,&frame(Axis::Vertical,0,4,8)).unwrap();
    assert_eq!(s.push(&frame(Axis::Vertical,3,4,8)).unwrap(),Observation::Moved);
    let r=s.finish().unwrap();assert_eq!((r.width,r.height),(4,11));
    assert_eq!(r.rgb,frame(Axis::Vertical,0,4,11));
}
#[test]
fn horizontal_no_motion_is_not_publishable_and_ambiguity_poisoning_is_terminal() {
    let mut s=Manual::with_axis(Axis::Horizontal,8,4,&frame(Axis::Horizontal,0,8,4)).unwrap();
    assert_eq!(s.push(&frame(Axis::Horizontal,0,8,4)).unwrap(),Observation::NoMotionUnknown);
    assert!(s.finish().is_err());
    let alternating=|offset| (0..4).flat_map(|_| (offset..offset+8).flat_map(|x| [x as u8%2,0,0])).collect::<Vec<_>>();
    let mut s=Manual::with_axis(Axis::Horizontal,8,4,&alternating(0)).unwrap();
    assert!(s.push(&alternating(1)).unwrap_err().contains("ambigu"));
    assert!(s.finish().is_err());
}
#[test]
fn horizontal_side_and_view_budget_fail_closed() {
    let mut s=Manual::with_axis(Axis::Horizontal,8192,1,&frame(Axis::Horizontal,0,8192,1)).unwrap();
    assert!(s.push(&frame(Axis::Horizontal,1,8192,1)).unwrap_err().contains("8192"));
    assert!(s.finish().is_err());
    let mut s=Manual::with_axis(Axis::Horizontal,8,4,&frame(Axis::Horizontal,0,8,4)).unwrap();
    for _ in 1..128 { assert_eq!(s.push(&frame(Axis::Horizontal,0,8,4)).unwrap(),Observation::NoMotionUnknown); }
    assert!(s.push(&frame(Axis::Horizontal,0,8,4)).is_err());assert!(s.finish().is_err());
}
#[test]
fn initial_pixel_budget_is_shared_by_both_axes() {
    for axis in [Axis::Horizontal,Axis::Vertical] {
        assert!(Manual::with_axis(axis,8193,1,&[]).is_err());
        assert!(Manual::with_axis(axis,8192,8192,&[]).is_err());
    }
}
