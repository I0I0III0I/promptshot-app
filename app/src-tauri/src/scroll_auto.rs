//! Automatic bounded sampling policy; pixel registration uses the unchanged stitcher.
use super::scroll_stitch::{Axis, Error, Progress, Raster, Stitcher};

pub const PERIOD_MS: u64 = 100;
pub const GRACE_MS: u64 = 400;
pub const STOP_MS: u64 = 500;
pub const MAX_MS: u64 = 300_000;
pub const MAX_MOVES: usize = 127;

pub struct Auto {
    axis: Axis,
    w: usize,
    h: usize,
    core: Option<Stitcher>,
    last: Option<Vec<u8>>,
    pending: Option<Vec<u8>>,
    seed: Option<Vec<u8>>,
    started: u64,
    next: u64,
    previous: Option<u64>,
    uncertain: Option<u64>,
    stop_at: Option<u64>,
    failed: Option<String>,
    cancelled: bool,
    settled: bool,
    pub samples: usize,
    pub moves: usize,
    pub quarantined: usize,
}
impl Auto {
    pub fn new(axis: Axis, w: usize, h: usize, now: u64) -> Self {
        Self {
            axis,
            w,
            h,
            core: None,
            last: None,
            pending: None,
            seed: None,
            started: now,
            next: now,
            previous: None,
            uncertain: None,
            stop_at: None,
            failed: None,
            cancelled: false,
            settled: false,
            samples: 0,
            moves: 0,
            quarantined: 0,
        }
    }
    fn fail(&mut self, reason: &str) -> Result<(), String> {
        self.failed = Some(reason.into());
        self.core = None;
        self.last = None;
        self.pending = None;
        self.seed = None;
        Err(reason.into())
    }
    fn live(&self) -> Result<(), String> {
        if self.cancelled {
            return Err("cancelled".into());
        }
        if let Some(e) = &self.failed {
            return Err(e.clone());
        }
        Ok(())
    }
    pub fn due(&self, now: u64) -> bool {
        !self.cancelled && self.failed.is_none() && now >= self.next
    }
    fn pair(&self, a: &[u8], b: &[u8]) -> Result<Progress, Error> {
        Stitcher::new(self.axis, self.w, self.h, a)?.push(self.w, self.h, b)
    }
    fn uncertain(&mut self, now: u64) -> Result<(), String> {
        self.quarantined += 1;
        let since = *self.uncertain.get_or_insert(now);
        if now - since >= GRACE_MS {
            return self.fail("overlap/animation unresolved; no publication");
        }
        Ok(())
    }
    /// Caller supplies one fresh sample only when due. No target offsets accepted.
    pub fn sample(&mut self, now: u64, rgb: Vec<u8>) -> Result<(), String> {
        self.live()?;
        if self.previous.is_some_and(|t| now < t) || now < self.started {
            return self.fail("nonmonotonic clock");
        }
        if now - self.started >= MAX_MS {
            return self.fail("session timeout");
        }
        if self.stop_at.is_some_and(|t| now - t >= STOP_MS) {
            return self.fail("stop did not settle");
        }
        if !self.due(now) {
            return Err("sample not due".into());
        }
        self.previous = Some(now);
        self.next = now + PERIOD_MS;
        self.samples += 1;
        if super::scroll_stitch::checked_len(self.w, self.h).ok() != Some(rgb.len()) {
            return self.fail("invalid frame shape");
        }
        if self.core.is_none() {
            if self.seed.as_ref() == Some(&rgb) {
                self.core = Some(
                    Stitcher::new(self.axis, self.w, self.h, &rgb).map_err(|e| format!("{e:?}"))?,
                );
                self.last = Some(rgb);
                self.seed = None;
                self.settled = true;
                self.uncertain = None;
            } else {
                self.seed = Some(rgb);
                self.settled = false;
                self.uncertain(now)?;
            }
            return Ok(());
        }
        self.settled = false;
        if let Some(pending) = self.pending.take() {
            match self.pair(&pending, &rgb) {
                Ok(_) => {
                    if self.moves >= MAX_MOVES {
                        return self.fail("move capacity");
                    }
                    match self.core.as_mut().unwrap().push(self.w, self.h, &pending) {
                        Ok(Progress::Moved(_)) => self.moves += 1,
                        Ok(Progress::NoMotionUnknown) => {}
                        Err(_) => return self.fail("commit refused"),
                    }
                    self.last = Some(pending);
                    self.uncertain = None;
                }
                Err(Error::Ambiguous) => return self.fail("ambiguous registration"),
                Err(_) => {
                    // This frame was only provisional: never commit its pixels.
                    // Decide quarantine from last committed -> current below.
                    // A failed provisional confirmation is not lost coverage if
                    // that independent exact, unique bridge still exists.
                }
            }
        }
        let last = self.last.as_ref().unwrap();
        match self.pair(last, &rgb) {
            Ok(Progress::NoMotionUnknown) => {
                self.settled = true;
                self.uncertain = None;
            }
            Ok(Progress::Moved(_)) => {
                self.pending = Some(rgb);
            }
            Err(Error::Ambiguous) => return self.fail("ambiguous registration"),
            Err(_) => {
                self.uncertain(now)?;
            }
        }
        Ok(())
    }
    /// Stop means finish after a stable tail, never infer target-end from duplicates.
    pub fn request_stop(&mut self, now: u64) -> Result<(), String> {
        self.live()?;
        if self.stop_at.is_some() {
            return Ok(());
        }
        if self.previous.is_some_and(|t| now < t) {
            return self.fail("nonmonotonic stop");
        }
        if self.previous.is_none_or(|t| now > t) {
            self.settled = false; // Never publish from a stale stable observation.
        }
        self.stop_at.get_or_insert(now);
        Ok(())
    }
    pub fn quarantined_now(&self) -> bool {
        self.core.is_some() && self.uncertain.is_some()
    }
    pub fn ready(&self) -> bool {
        self.stop_at.is_some()
            && self.settled
            && self.pending.is_none()
            && self.moves > 0
            && self.failed.is_none()
            && !self.cancelled
    }
    pub fn finish(mut self) -> Result<Raster, String> {
        self.live()?;
        if !self.ready() {
            return Err("not stopped/settled/displaced".into());
        }
        self.core
            .take()
            .unwrap()
            .finish()
            .map_err(|e| format!("{e:?}"))
    }
    pub fn cancel(&mut self) {
        self.cancelled = true;
        if let Some(c) = &mut self.core {
            c.cancel()
        }
        self.core = None;
        self.last = None;
        self.pending = None;
        self.seed = None;
    }
    /// C5 : taille cumulée assemblée (None tant que rien n'a été acquis).
    pub fn extent(&self) -> Option<(usize, usize)> {
        self.core.as_ref().map(Stitcher::size)
    }
    /// C5 : aperçu réduit du résultat assemblé, pour le panneau latéral.
    pub fn preview(&self, max_w: usize, max_h: usize) -> Option<Raster> {
        self.core.as_ref().and_then(|c| c.preview(max_w, max_h))
    }
    pub fn retained_bytes(&self) -> usize {
        self.last.as_ref().map_or(0, Vec::len)
            + self.pending.as_ref().map_or(0, Vec::len)
            + self.seed.as_ref().map_or(0, Vec::len)
    }
}
