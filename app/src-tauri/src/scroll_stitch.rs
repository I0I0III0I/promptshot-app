//! S00 standalone exact RGB overlap experiment. Not wired into the product.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Axis {
    Vertical,
    Horizontal,
}
#[derive(Debug, PartialEq)]
pub enum Error {
    Bounds,
    Shape,
    NoOverlap,
    Ambiguous,
    Cancelled,
}
#[derive(Debug, PartialEq)]
pub enum Progress {
    Moved(usize),
    NoMotionUnknown,
}
pub struct Raster {
    pub width: usize,
    pub height: usize,
    pub rgb: Vec<u8>,
}
pub struct Stitcher {
    axis: Axis,
    w: usize,
    h: usize,
    last: Vec<u8>,
    result: Raster,
    cancelled: bool,
}
pub fn checked_len(w: usize, h: usize) -> Result<usize, Error> {
    if w == 0 || h == 0 || w > 8192 || h > 8192 {
        return Err(Error::Bounds);
    }
    let pixels = w.checked_mul(h).ok_or(Error::Bounds)?;
    if pixels > 16 * 1024 * 1024 {
        return Err(Error::Bounds);
    }
    pixels.checked_mul(3).ok_or(Error::Bounds)
}
impl Stitcher {
    pub fn new(axis: Axis, w: usize, h: usize, rgb: &[u8]) -> Result<Self, Error> {
        if checked_len(w, h)? != rgb.len() {
            return Err(Error::Shape);
        }
        Ok(Self {
            axis,
            w,
            h,
            last: rgb.to_vec(),
            result: Raster {
                width: w,
                height: h,
                rgb: rgb.to_vec(),
            },
            cancelled: false,
        })
    }
    pub fn push(&mut self, w: usize, h: usize, rgb: &[u8]) -> Result<Progress, Error> {
        if self.cancelled {
            return Err(Error::Cancelled);
        }
        if w != self.w || h != self.h || checked_len(w, h)? != rgb.len() {
            return Err(Error::Shape);
        }
        if self.last == rgb {
            return Ok(Progress::NoMotionUnknown);
        }
        let extent = match self.axis {
            Axis::Vertical => h,
            Axis::Horizontal => w,
        };
        let min_overlap = (extent / 4).max(2);
        let mut candidates = Vec::new();
        for d in 1..=extent.saturating_sub(min_overlap) {
            let matches = match self.axis {
                Axis::Vertical => self.last[d * w * 3..] == rgb[..(h - d) * w * 3],
                Axis::Horizontal => (0..h).all(|y| {
                    self.last[(y * w + d) * 3..(y + 1) * w * 3]
                        == rgb[y * w * 3..(y * w + w - d) * 3]
                }),
            };
            if matches {
                candidates.push(d)
            }
        }
        if candidates.len() > 1 {
            return Err(Error::Ambiguous);
        }
        let d = *candidates.first().ok_or(Error::NoOverlap)?;
        let (nw, nh) = match self.axis {
            Axis::Vertical => (w, self.result.height + d),
            Axis::Horizontal => (self.result.width + d, h),
        };
        checked_len(nw, nh)?;
        match self.axis {
            Axis::Vertical => {
                self.result.rgb.extend_from_slice(&rgb[(h - d) * w * 3..]);
                self.result.height += d;
            }
            Axis::Horizontal => {
                let old = self.result.width;
                let mut joined = Vec::with_capacity((old + d) * h * 3);
                for y in 0..h {
                    joined.extend_from_slice(&self.result.rgb[y * old * 3..(y + 1) * old * 3]);
                    joined.extend_from_slice(&rgb[(y * w + w - d) * 3..(y + 1) * w * 3]);
                }
                self.result.rgb = joined;
                self.result.width += d;
            }
        }
        self.last.copy_from_slice(rgb);
        Ok(Progress::Moved(d))
    }
    /// Irreversibly discard all owned pixel buffers.
    pub fn cancel(&mut self) {
        self.cancelled = true;
        self.last = Vec::new();
        self.result.rgb = Vec::new();
    }
    /// Caller-requested stop only; does not establish the end of the target.
    pub fn finish(self) -> Result<Raster, Error> {
        if self.cancelled {
            Err(Error::Cancelled)
        } else {
            Ok(self.result)
        }
    }
}
