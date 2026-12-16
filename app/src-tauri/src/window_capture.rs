//! Pure V2 window matte/composite seam. No OS capture or app integration.

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PhysicalBounds {
    pub x: i32,
    pub y: i32,
    pub w: u32,
    pub h: u32,
}

/// Top-down, tightly packed, straight (not premultiplied) 8-bit sRGB RGBA.
#[derive(Clone, Copy, Debug)]
pub struct RasterRef<'a> {
    pub w: u32,
    pub h: u32,
    pub rgba: &'a [u8],
}

/// Attestation supplied by a future adapter, not inferred from pixel values.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AlphaEvidence {
    /// Existing Frame::grab/read output; never an isolated window matte.
    DesktopComposite,
    /// Adapter has independently established uncontaminated source RGB + alpha.
    IsolatedStraightRgba,
    /// Explicit test-only synthetic raster, never an OS observation.
    SyntheticFixture,
}

#[derive(Clone, Copy, Debug)]
pub struct WindowLayer<'a> {
    pub bounds: PhysicalBounds,
    /// Metadata only. Coordinates and pixels are already physical; never rescale.
    pub dpi: u32,
    pub pixels: RasterRef<'a>,
    pub alpha: AlphaEvidence,
}

#[derive(Clone, Copy, Debug)]
pub struct ShadowLayer<'a> {
    pub bounds: PhysicalBounds,
    pub pixels: RasterRef<'a>,
}

/// No procedural default: native-vs-generated shadow policy is unresolved.
#[derive(Clone, Copy, Debug)]
pub enum Shadow<'a> {
    Omit,
    Include(Option<ShadowLayer<'a>>),
}

#[derive(Debug, PartialEq, Eq)]
pub enum CompositeError {
    SourceAlphaUnavailable,
    InvalidDimensions,
    InvalidBuffer,
    InvalidBounds,
    InvalidDpi,
    LayerOutsideOutput,
    ShadowUnavailable,
    AllocationFailed,
}

#[derive(Debug, PartialEq, Eq)]
pub struct RgbaRaster {
    pub w: u32,
    pub h: u32,
    pub rgba: Vec<u8>,
}

/// Background is the full-size raster painted by the existing Background core.
/// Placement/ratio/padding/image fitting stay there, not in this native seam.
pub fn composite_window(
    window: WindowLayer<'_>,
    output: PhysicalBounds,
    background: Option<RasterRef<'_>>,
    shadow: Shadow<'_>,
) -> Result<RgbaRaster, CompositeError> {
    if window.alpha == AlphaEvidence::DesktopComposite {
        return Err(CompositeError::SourceAlphaUnavailable);
    }
    let len = validate_bounds(output)?;
    if window.dpi == 0 {
        return Err(CompositeError::InvalidDpi);
    }
    validate_layer(window.bounds, window.pixels, output)?;
    if let Some(background) = background {
        validate_raster(background)?;
        if (background.w, background.h) != (output.w, output.h) {
            return Err(CompositeError::InvalidBounds);
        }
    }
    let shadow = match shadow {
        Shadow::Omit => None,
        Shadow::Include(None) => return Err(CompositeError::ShadowUnavailable),
        Shadow::Include(Some(layer)) => {
            validate_layer(layer.bounds, layer.pixels, output)?;
            Some(layer)
        }
    };
    // Admission precedes allocation; no image decoding/OS access/fallback here.
    let mut rgba = Vec::new();
    rgba.try_reserve_exact(len)
        .map_err(|_| CompositeError::AllocationFailed)?;
    match background {
        Some(background) => rgba.extend_from_slice(background.rgba),
        None => rgba.resize(len, 0),
    }
    if let Some(layer) = shadow {
        paint(&mut rgba, output, layer.bounds, layer.pixels);
    }
    paint(&mut rgba, output, window.bounds, window.pixels);
    for pixel in rgba.as_chunks_mut::<4>().0 {
        if pixel[3] == 0 {
            pixel[..3].fill(0);
        }
    }
    Ok(RgbaRaster {
        w: output.w,
        h: output.h,
        rgba,
    })
}

fn dimensions(w: u32, h: u32) -> Result<usize, CompositeError> {
    // Same admission budget as model/background.ts::outputDimensions.
    let area = u64::from(w) * u64::from(h);
    if w == 0 || h == 0 || w > 16384 || h > 16384 || area > 67_108_864 {
        return Err(CompositeError::InvalidDimensions);
    }
    usize::try_from(area * 4).map_err(|_| CompositeError::InvalidDimensions)
}

fn validate_bounds(bounds: PhysicalBounds) -> Result<usize, CompositeError> {
    let len = dimensions(bounds.w, bounds.h)?;
    if i64::from(bounds.x) + i64::from(bounds.w) > i64::from(i32::MAX)
        || i64::from(bounds.y) + i64::from(bounds.h) > i64::from(i32::MAX)
    {
        return Err(CompositeError::InvalidBounds);
    }
    Ok(len)
}

fn validate_raster(raster: RasterRef<'_>) -> Result<(), CompositeError> {
    if raster.rgba.len() != dimensions(raster.w, raster.h)? {
        return Err(CompositeError::InvalidBuffer);
    }
    Ok(())
}

fn validate_layer(
    bounds: PhysicalBounds,
    pixels: RasterRef<'_>,
    output: PhysicalBounds,
) -> Result<(), CompositeError> {
    validate_bounds(bounds)?;
    validate_raster(pixels)?;
    if (bounds.w, bounds.h) != (pixels.w, pixels.h) {
        return Err(CompositeError::InvalidBounds);
    }
    let dx = i64::from(bounds.x) - i64::from(output.x);
    let dy = i64::from(bounds.y) - i64::from(output.y);
    if dx < 0
        || dy < 0
        || dx + i64::from(bounds.w) > i64::from(output.w)
        || dy + i64::from(bounds.h) > i64::from(output.h)
    {
        return Err(CompositeError::LayerOutsideOutput);
    }
    Ok(())
}

fn paint(target: &mut [u8], output: PhysicalBounds, bounds: PhysicalBounds, source: RasterRef<'_>) {
    let dx = (i64::from(bounds.x) - i64::from(output.x)) as usize;
    let dy = (i64::from(bounds.y) - i64::from(output.y)) as usize;
    for y in 0..source.h as usize {
        for x in 0..source.w as usize {
            let src = (y * source.w as usize + x) * 4;
            let dst = ((y + dy) * output.w as usize + x + dx) * 4;
            let foreground = &source.rgba[src..src + 4];
            let background = &mut target[dst..dst + 4];
            // Exact source-over on straight sRGB bytes. Keep full alpha precision
            // for RGB division; round only the final byte, including alpha.
            let sa = u64::from(foreground[3]);
            let da = u64::from(background[3]);
            let a = sa * 255 + da * (255 - sa);
            for c in 0..3 {
                let numerator = u64::from(foreground[c]) * sa * 255
                    + u64::from(background[c]) * da * (255 - sa);
                // Alpha zero has no visible RGB; canonicalize instead of dividing.
                background[c] = (numerator + a / 2).checked_div(a).unwrap_or(0) as u8;
            }
            background[3] = ((a + 127) / 255) as u8;
        }
    }
}
