#[path = "../../src-tauri/src/scroll_codec.rs"]
mod scroll_codec;
#[path = "../../src-tauri/src/scroll_gdi.rs"]
mod scroll_gdi;
#[path = "../../src-tauri/src/scroll_session.rs"]
mod scroll_session;
#[path = "../../src-tauri/src/scroll_stitch.rs"]
mod scroll_stitch;
#[test]
fn png_admission_roundtrip_and_bounded_writer() {
    use std::io::Write;
    let r = scroll_stitch::Raster {
        width: 4,
        height: 8,
        rgb: vec![17; 96],
    };
    let (bgra, png) = scroll_codec::encode(r).unwrap();
    assert_eq!(bgra.len(), 128);
    assert_eq!(&bgra[..4], &[17, 17, 17, 255]);
    let mut reader = png::Decoder::new(std::io::Cursor::new(&png))
        .read_info()
        .unwrap();
    let mut pixels = vec![0; reader.output_buffer_size()];
    let info = reader.next_frame(&mut pixels).unwrap();
    assert_eq!((info.width, info.height), (4, 8));
    assert_eq!(pixels, vec![17; 96]);
    let mut out = scroll_codec::CappedPng::default();
    assert!(out.write_all(&vec![0; scroll_codec::MAX_PNG]).is_ok());
    assert!(out.write_all(&[1]).is_err());
    assert_eq!(out.len(), scroll_codec::MAX_PNG);
    assert!(scroll_codec::encode(scroll_stitch::Raster {
        width: 8193,
        height: 1,
        rgb: vec![]
    })
    .is_err());
}
#[test]
fn gdi_rejects_foreign_thread_without_desktop_access() {
    let foreign = std::thread::spawn(|| std::thread::current().id())
        .join()
        .unwrap();
    assert!(scroll_gdi::grab(foreign, [0, 0, 4, 8])
        .unwrap_err()
        .contains("GUI"));
}
#[test]
fn retained_gdi_views_pass_product_session_and_final_codec_without_offsets() {
    let base = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../out/v3-scroll-content/vertical-01");
    let first = std::fs::read(base.join("frame-00.rgb")).unwrap();
    let mut session = scroll_session::Vertical::new(640, 480, &first).unwrap();
    for n in 1..9 {
        let frame = std::fs::read(base.join(format!("frame-{n:02}.rgb"))).unwrap();
        session.push(&frame).unwrap();
    }
    let raster = session.finish().unwrap();
    assert_eq!((raster.width, raster.height), (640, 1800));
    let expected = std::fs::read(base.join("result.rgb")).unwrap();
    assert_eq!(raster.rgb, expected);
    let (png, _) = scroll_codec::encode_delivery(raster).unwrap();
    let mut reader = png::Decoder::new(std::io::Cursor::new(&png))
        .read_info()
        .unwrap();
    let mut decoded = vec![0; reader.output_buffer_size()];
    reader.next_frame(&mut decoded).unwrap();
    assert_eq!(decoded, expected);
    let out = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../out/v3-s01-integration/retained-vertical.png");
    std::fs::write(out, png).unwrap();
}
#[test]
fn encoded_delivery_prepares_thumbnail_before_gui_publication() {
    let r = scroll_stitch::Raster {
        width: 800,
        height: 1600,
        rgb: vec![31; 800 * 1600 * 3],
    };
    let (png, thumb) = scroll_codec::encode_delivery(r).unwrap();
    assert!(png.len() <= 8 * 1024 * 1024);
    assert!(thumb.len() <= 1024 * 1024);
    let reader = png::Decoder::new(std::io::Cursor::new(thumb))
        .read_info()
        .unwrap();
    assert!(reader.info().width <= 672 && reader.info().height <= 420);
}
