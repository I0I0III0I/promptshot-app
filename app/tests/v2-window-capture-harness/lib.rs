#[path = "../../src-tauri/src/window_capture.rs"]
pub mod window_capture;

#[cfg(test)]
mod tests {
    use super::window_capture::*;

    fn fixture(bytes: &[u8]) -> RgbaRaster {
        let mut reader = png::Decoder::new(std::io::Cursor::new(bytes))
            .read_info()
            .unwrap();
        let mut rgba = vec![0; reader.output_buffer_size()];
        let info = reader.next_frame(&mut rgba).unwrap();
        assert_eq!(info.color_type, png::ColorType::Rgba);
        rgba.truncate(info.buffer_size());
        RgbaRaster {
            w: info.width,
            h: info.height,
            rgba,
        }
    }
    fn raster(r: &RgbaRaster) -> RasterRef<'_> {
        RasterRef {
            w: r.w,
            h: r.h,
            rgba: &r.rgba,
        }
    }
    fn source(r: &RgbaRaster) -> WindowLayer<'_> {
        WindowLayer {
            bounds: PhysicalBounds {
                x: -1921,
                y: -301,
                w: r.w,
                h: r.h,
            },
            dpi: 144,
            pixels: raster(r),
            alpha: AlphaEvidence::SyntheticFixture,
        }
    }
    fn pixel(r: &RgbaRaster, x: u32, y: u32) -> &[u8] {
        let i = ((y * r.w + x) * 4) as usize;
        &r.rgba[i..i + 4]
    }

    #[test]
    fn straight_rgba_fixture_preserves_alpha_without_chroma_loss() {
        let input = fixture(include_bytes!("fixtures/window-straight.png"));
        let window = source(&input);
        let output = composite_window(window, window.bounds, None, Shadow::Omit).unwrap();
        assert_eq!((output.w, output.h), (4, 3));
        for (actual, original) in output
            .rgba
            .as_chunks::<4>()
            .0
            .iter()
            .zip(input.rgba.as_chunks::<4>().0.iter())
        {
            if original[3] == 0 {
                assert_eq!(*actual, [0, 0, 0, 0]);
            } else {
                assert_eq!(actual, original);
            }
        }
        assert_eq!(pixel(&output, 2, 0), [0, 255, 0, 255]);
        assert_eq!(pixel(&output, 1, 0), [255, 0, 255, 128]);
        assert_eq!(pixel(&output, 1, 2), [40, 80, 120, 1]);
    }

    #[test]
    fn core_background_rasters_composite_at_physical_size_on_negative_origins() {
        let input = fixture(include_bytes!("fixtures/window-straight.png"));
        let window = source(&input);
        let bounds = PhysicalBounds {
            x: -1923,
            y: -302,
            w: 8,
            h: 6,
        };
        for bytes in [
            include_bytes!("fixtures/background-solid.png").as_slice(),
            include_bytes!("fixtures/background-cover.png").as_slice(),
            include_bytes!("fixtures/background-contain.png").as_slice(),
        ] {
            let background = fixture(bytes);
            let output =
                composite_window(window, bounds, Some(raster(&background)), Shadow::Omit).unwrap();
            assert_eq!((output.w, output.h), (8, 6));
            for y in 0..6 {
                for x in 0..8 {
                    let actual = pixel(&output, x, y);
                    let back = pixel(&background, x, y);
                    if (2..6).contains(&x) && (1..4).contains(&y) {
                        let front = pixel(&input, x - 2, y - 1);
                        // Independent floating-point source-over oracle; implementation uses integers.
                        let sa = front[3] as f64 / 255.0;
                        let da = back[3] as f64 / 255.0;
                        let a = sa + da * (1.0 - sa);
                        let mut expected = [0u8; 4];
                        if a > 0.0 {
                            for c in 0..3 {
                                expected[c] =
                                    ((front[c] as f64 * sa + back[c] as f64 * da * (1.0 - sa)) / a)
                                        .round() as u8;
                            }
                        }
                        expected[3] = (a * 255.0).round() as u8;
                        assert_eq!(actual, expected, "pixel ({x},{y})");
                    } else {
                        assert_eq!(actual, back);
                    }
                }
            }
            // Full opaque detail survives at 1:1, regardless of monitor DPI metadata.
            assert_eq!(pixel(&output, 3, 2), [7, 29, 251, 255]);
            for dpi in [96, 120, 144, 192] {
                assert_eq!(
                    composite_window(
                        WindowLayer { dpi, ..window },
                        bounds,
                        Some(raster(&background)),
                        Shadow::Omit
                    )
                    .unwrap(),
                    output
                );
            }
        }
    }

    #[test]
    fn optional_supplied_shadow_is_below_window_and_never_a_default_kernel() {
        let input = fixture(include_bytes!("fixtures/window-straight.png"));
        let shadow = fixture(include_bytes!("fixtures/shadow-layer.png"));
        let window = source(&input);
        let output = PhysicalBounds {
            x: -1923,
            y: -302,
            w: 8,
            h: 6,
        };
        let layer = ShadowLayer {
            bounds: PhysicalBounds {
                x: -1922,
                y: -302,
                w: 6,
                h: 5,
            },
            pixels: raster(&shadow),
        };
        let without = composite_window(window, output, None, Shadow::Omit).unwrap();
        let with = composite_window(window, output, None, Shadow::Include(Some(layer))).unwrap();
        assert_eq!(pixel(&without, 1, 0), [0, 0, 0, 0]);
        assert_eq!(pixel(&with, 1, 0), [0, 0, 0, 64]);
        assert_eq!(pixel(&with, 0, 0), [0, 0, 0, 0]);
        assert_eq!(pixel(&with, 3, 2), [7, 29, 251, 255]);
        assert_eq!(pixel(&with, 2, 1), [0, 0, 0, 128]);
        assert_eq!(
            composite_window(window, output, None, Shadow::Include(None)),
            Err(CompositeError::ShadowUnavailable)
        );
    }

    #[test]
    fn invalid_rasters_bounds_dpi_and_clipping_fail_before_allocation_or_paint() {
        let input = fixture(include_bytes!("fixtures/window-straight.png"));
        let window = source(&input);
        let b = window.bounds;
        // First case is bounded even on the RED implementation; later cases test admission limits.
        for (output, error) in [
            (
                PhysicalBounds { w: 0, ..b },
                CompositeError::InvalidDimensions,
            ),
            (
                PhysicalBounds {
                    w: 16385,
                    h: 1,
                    ..b
                },
                CompositeError::InvalidDimensions,
            ),
            (
                PhysicalBounds {
                    w: 8193,
                    h: 8193,
                    ..b
                },
                CompositeError::InvalidDimensions,
            ),
            (
                PhysicalBounds {
                    w: u32::MAX,
                    h: u32::MAX,
                    ..b
                },
                CompositeError::InvalidDimensions,
            ),
            (
                PhysicalBounds { x: i32::MAX, ..b },
                CompositeError::InvalidBounds,
            ),
            (
                PhysicalBounds { x: b.x + 1, ..b },
                CompositeError::LayerOutsideOutput,
            ),
            (
                PhysicalBounds { w: 3, ..b },
                CompositeError::LayerOutsideOutput,
            ),
        ] {
            assert_eq!(
                composite_window(window, output, None, Shadow::Omit),
                Err(error)
            );
        }
        assert_eq!(
            composite_window(WindowLayer { dpi: 0, ..window }, b, None, Shadow::Omit),
            Err(CompositeError::InvalidDpi)
        );
        assert_eq!(
            composite_window(
                WindowLayer {
                    bounds: PhysicalBounds { w: 3, ..b },
                    ..window
                },
                b,
                None,
                Shadow::Omit
            ),
            Err(CompositeError::InvalidBounds)
        );
        for bytes in [&input.rgba[..47], &input.rgba[..46]] {
            let bad = WindowLayer {
                pixels: RasterRef {
                    rgba: bytes,
                    ..window.pixels
                },
                ..window
            };
            assert_eq!(
                composite_window(bad, b, None, Shadow::Omit),
                Err(CompositeError::InvalidBuffer)
            );
        }
        let bad = RasterRef {
            w: 1,
            h: 1,
            rgba: &[0, 0, 0, 0],
        };
        assert_eq!(
            composite_window(window, b, Some(bad), Shadow::Omit),
            Err(CompositeError::InvalidBounds)
        );
        let bad = RasterRef {
            rgba: &[],
            ..window.pixels
        };
        assert_eq!(
            composite_window(window, b, Some(bad), Shadow::Omit),
            Err(CompositeError::InvalidBuffer)
        );
        let shadow = ShadowLayer {
            bounds: b,
            pixels: bad,
        };
        assert_eq!(
            composite_window(window, b, None, Shadow::Include(Some(shadow))),
            Err(CompositeError::InvalidBuffer)
        );
        let shadow = ShadowLayer {
            bounds: PhysicalBounds { x: b.x - 1, ..b },
            pixels: window.pixels,
        };
        assert_eq!(
            composite_window(window, b, None, Shadow::Include(Some(shadow))),
            Err(CompositeError::LayerOutsideOutput)
        );
        let shadow = ShadowLayer {
            bounds: PhysicalBounds { w: 1, ..b },
            pixels: window.pixels,
        };
        assert_eq!(
            composite_window(window, b, None, Shadow::Include(Some(shadow))),
            Err(CompositeError::InvalidBounds)
        );
        // Extreme negative origins and an explicitly attested isolated source are valid.
        let extreme = WindowLayer {
            bounds: PhysicalBounds {
                x: i32::MIN,
                y: i32::MIN,
                ..b
            },
            alpha: AlphaEvidence::IsolatedStraightRgba,
            ..window
        };
        assert!(composite_window(extreme, extreme.bounds, None, Shadow::Omit).is_ok());
    }

    #[test]
    fn desktop_composite_is_not_admitted_as_a_transparent_window() {
        let bytes = [23, 67, 91, 255];
        let bounds = PhysicalBounds {
            x: -1,
            y: 0,
            w: 1,
            h: 1,
        };
        let window = WindowLayer {
            bounds,
            dpi: 144,
            pixels: RasterRef {
                w: 1,
                h: 1,
                rgba: &bytes,
            },
            alpha: AlphaEvidence::DesktopComposite,
        };
        assert_eq!(
            composite_window(window, bounds, None, Shadow::Omit),
            Err(CompositeError::SourceAlphaUnavailable)
        );
    }
}
