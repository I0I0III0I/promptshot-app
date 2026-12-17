//! Automatic bounded sampling policy; pixel registration is exact (scroll_stitch).
//!
//! Cadence adaptative : ~60 vues/s pendant le mouvement, ~30 vues/s au repos. Chaque vue n'est
//! enregistrée qu'UNE fois (empreintes de lignes calculées une fois, décalage provisoire mémorisé
//! puis engagé sans nouvelle recherche), ce qui tient la cadence.
//!
//! Raccord perdu (défilement trop rapide, retour arrière, vue partielle) : la session n'est plus
//! abandonnée d'emblée. Rien n'est engagé ; l'état « perdu » est signalé et la capture reprend dès
//! qu'une vue raccorde de nouveau exactement à la dernière vue engagée (l'utilisateur remonte un
//! peu). Au-delà de `LOST_MS`, ou si l'on termine sans avoir retrouvé le raccord : refus, aucun
//! résultat publié. Jamais de pixels non prouvés, jamais de préfixe silencieusement tronqué.
use super::scroll_stitch::{register, Axis, Error, Progress, Raster, Stitcher, View};

/// Période entre deux acquisitions pendant le mouvement (≈ 60 vues/s).
pub const PERIOD_MS: u64 = 16;
/// Période au repos (aucun mouvement depuis `IDLE_AFTER_MS`) : économise CPU et GDI.
pub const IDLE_PERIOD_MS: u64 = 33;
pub const IDLE_AFTER_MS: u64 = 600;
/// Amorçage : deux vues identiques attendues au plus pendant ce délai.
pub const GRACE_MS: u64 = 400;
/// Raccord perdu : délai pour le retrouver avant refus.
pub const LOST_MS: u64 = 15_000;
pub const STOP_MS: u64 = 500;
pub const MAX_MS: u64 = 300_000;
/// Les vues sont petites à haute cadence : la vraie borne est celle du raster (8192 px, 16 Mpx).
pub const MAX_MOVES: usize = 8192;

pub const LOST_MESSAGE: &str =
    "Raccord perdu (défilement trop rapide ou retour arrière) : aucun résultat publié.";

pub struct Auto {
    axis: Axis,
    w: usize,
    h: usize,
    core: Option<Stitcher>,
    /// Vue provisoire et son décalage exact depuis la dernière vue engagée.
    pending: Option<(View, usize)>,
    seed: Option<View>,
    started: u64,
    next: u64,
    previous: Option<u64>,
    uncertain: Option<u64>,
    lost: Option<u64>,
    motion: Option<u64>,
    stop_at: Option<u64>,
    failed: Option<String>,
    cancelled: bool,
    settled: bool,
    /// Taille maximale du raster atteinte : on garde ce qui est assemblé et on publie.
    full: bool,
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
            pending: None,
            seed: None,
            started: now,
            next: now,
            previous: None,
            uncertain: None,
            lost: None,
            motion: None,
            stop_at: None,
            failed: None,
            cancelled: false,
            settled: false,
            full: false,
            samples: 0,
            moves: 0,
            quarantined: 0,
        }
    }
    fn fail(&mut self, reason: &str) -> Result<(), String> {
        self.failed = Some(reason.into());
        self.core = None;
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
    /// Prochain instant (ms de session) où une acquisition est admissible.
    pub fn next_due(&self) -> u64 {
        self.next
    }
    fn period(&self, now: u64) -> u64 {
        let active = self.core.is_none()
            || self.pending.is_some()
            || self.lost.is_some()
            || self.stop_at.is_some()
            || self.motion.is_some_and(|t| now.saturating_sub(t) < IDLE_AFTER_MS);
        if active {
            PERIOD_MS
        } else {
            IDLE_PERIOD_MS
        }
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
        if self.full {
            // Résultat plein : plus rien n'est acquis, la publication est déjà admissible.
            return Ok(());
        }
        if self.previous.is_some_and(|t| now < t) || now < self.started {
            return self.fail("nonmonotonic clock");
        }
        if now - self.started >= MAX_MS {
            return self.fail("session timeout");
        }
        if self.stop_at.is_some_and(|t| now - t >= STOP_MS) {
            return self.fail(if self.lost.is_some() { LOST_MESSAGE } else { "stop did not settle" });
        }
        if !self.due(now) {
            return Err("sample not due".into());
        }
        self.previous = Some(now);
        self.samples += 1;
        let result = self.observe(now, rgb);
        self.next = now + self.period(now);
        result
    }
    fn observe(&mut self, now: u64, rgb: Vec<u8>) -> Result<(), String> {
        let Ok(view) = View::new(self.axis, self.w, self.h, rgb) else {
            return self.fail("invalid frame shape");
        };
        let (axis, w, h) = (self.axis, self.w, self.h);
        if self.core.is_none() {
            if self.seed.as_ref().is_some_and(|s| s.same(&view)) {
                self.core = Some(Stitcher::from_view(axis, w, h, view).map_err(|e| format!("{e:?}"))?);
                self.seed = None;
                self.settled = true;
                self.uncertain = None;
            } else {
                self.seed = Some(view);
                self.settled = false;
                self.uncertain(now)?;
            }
            return Ok(());
        }
        self.settled = false;
        if let Some((pending, d)) = self.pending.take() {
            // Confirmation : la vue provisoire raccorde exactement à la vue courante.
            if let Ok(next) = register(axis, w, h, &pending, &view) {
                if self.moves >= MAX_MOVES {
                    self.cap();
                    return Ok(());
                }
                match self.core.as_mut().unwrap().commit_capped(pending, d) {
                    Ok(full) => {
                        self.moves += 1;
                        if full {
                            // Taille maximale : on garde l'image jusqu'ici au lieu de bloquer.
                            self.cap();
                            return Ok(());
                        }
                    }
                    Err(_) => return self.fail("commit refused"),
                }
                self.motion = Some(now);
                return self.settle(now, Ok(next), view);
            }
            // Vue provisoire jetée sans engager ses pixels ; le raccord indépendant
            // « dernière vue engagée → vue courante » décide ci-dessous.
        }
        let result = register(axis, w, h, self.core.as_ref().unwrap().last(), &view);
        self.settle(now, result, view)
    }
    fn settle(&mut self, now: u64, result: Result<Progress, Error>, view: View) -> Result<(), String> {
        match result {
            Ok(Progress::NoMotionUnknown) => {
                self.settled = true;
                self.lost = None;
            }
            Ok(Progress::Moved(d)) => {
                self.pending = Some((view, d));
                self.lost = None;
                self.motion = Some(now);
            }
            Err(Error::NoOverlap | Error::Ambiguous) => {
                self.quarantined += 1;
                let since = *self.lost.get_or_insert(now);
                if now - since >= LOST_MS {
                    return self.fail(LOST_MESSAGE);
                }
            }
            Err(e) => return self.fail(&format!("{e:?}")),
        }
        Ok(())
    }
    fn cap(&mut self) {
        self.full = true;
        self.pending = None;
        self.seed = None;
        self.lost = None;
        self.settled = true;
    }
    /// Taille maximale atteinte : l'image assemblée jusqu'ici est publiée telle quelle.
    pub fn full(&self) -> bool {
        self.full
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
    /// Raccord perdu en cours (attente d'une vue qui raccorde à la dernière vue engagée).
    pub fn quarantined_now(&self) -> bool {
        self.core.is_some() && self.lost.is_some()
    }
    pub fn ready(&self) -> bool {
        if self.full {
            return self.moves > 0 && self.failed.is_none() && !self.cancelled && self.core.is_some();
        }
        self.stop_at.is_some()
            && self.settled
            && self.pending.is_none()
            && self.lost.is_none()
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
        self.core.as_ref().map_or(0, |c| c.last().len())
            + self.pending.as_ref().map_or(0, |(v, _)| v.len())
            + self.seed.as_ref().map_or(0, View::len)
    }
}

#[cfg(test)]
mod tests {
    use super::super::scroll_stitch::{max_shift, Axis};
    use super::*;
    fn page(w: usize, h: usize, ox: usize, oy: usize) -> Vec<u8> {
        let mut v = Vec::with_capacity(w * h * 3);
        for y in oy..oy + h {
            for x in ox..ox + w {
                let mut z = (x as u64).wrapping_mul(0x9e37_79b1_85eb_ca87) ^ (y as u64).wrapping_mul(0xc2b2_ae3d_27d4_eb4f);
                z ^= z >> 30;
                z = z.wrapping_mul(0xbf58_476d_1ce4_e5b9);
                z ^= z >> 27;
                v.extend_from_slice(&[(z >> 8) as u8, (z >> 24) as u8, (z >> 40) as u8]);
            }
        }
        v
    }
    fn dims(axis: Axis) -> (usize, usize) {
        match axis {
            Axis::Vertical => (48, 160),
            Axis::Horizontal => (160, 48),
        }
    }
    fn frame(axis: Axis, p: usize) -> Vec<u8> {
        let (w, h) = dims(axis);
        match axis {
            Axis::Vertical => page(w, h, 0, p),
            Axis::Horizontal => page(w, h, p, 0),
        }
    }
    /// Simule l'acquisition : chaque vue arrive dès qu'elle est admissible (horloge virtuelle).
    struct Run {
        a: Auto,
        t: u64,
        axis: Axis,
    }
    impl Run {
        fn new(axis: Axis) -> Self {
            let (w, h) = dims(axis);
            Self { a: Auto::new(axis, w, h, 0), t: 0, axis }
        }
        fn at(&mut self, p: usize) -> Result<(), String> {
            self.t = self.t.max(self.a.next_due());
            self.a.sample(self.t, frame(self.axis, p))
        }
        fn raw(&mut self, rgb: Vec<u8>) -> Result<(), String> {
            self.t = self.t.max(self.a.next_due());
            self.a.sample(self.t, rgb)
        }
        fn all(&mut self, ps: &[usize]) {
            for &p in ps {
                self.at(p).unwrap_or_else(|e| panic!("position {p}: {e}"));
            }
        }
        fn finish(mut self, last: usize) {
            self.a.request_stop(self.t).unwrap();
            self.at(last).unwrap();
            assert!(self.a.ready(), "queue stable attendue");
            let r = self.a.finish().unwrap();
            let (w, h) = dims(self.axis);
            let (ew, eh) = match self.axis {
                Axis::Vertical => (w, h + last),
                Axis::Horizontal => (w + last, h),
            };
            assert_eq!((r.width, r.height), (ew, eh));
            // Oracle indépendant : aucun pixel dupliqué, manquant ou inventé.
            assert_eq!(r.rgb, page(ew, eh, 0, 0));
        }
    }

    #[test]
    fn cadence_is_about_sixty_views_per_second_while_moving_and_thirty_at_rest() {
        let mut r = Run::new(Axis::Vertical);
        r.all(&[0, 0]);
        // Amorcé et encore immobile : cadence de repos.
        assert_eq!(r.a.next_due() - r.t, IDLE_PERIOD_MS);
        r.all(&[10, 20]);
        assert_eq!(r.a.next_due() - r.t, PERIOD_MS);
        // Repos prolongé : la cadence ralentit, puis repart dès le premier mouvement.
        for _ in 0..60 {
            r.at(20).unwrap();
        }
        assert_eq!(r.a.next_due() - r.t, IDLE_PERIOD_MS);
        r.at(60).unwrap();
        assert_eq!(r.a.next_due() - r.t, PERIOD_MS);
        assert_eq!(1000 / PERIOD_MS, 62);
    }

    #[test]
    fn very_fast_scroll_with_maximal_and_variable_shifts_is_pixel_exact_on_both_axes() {
        for axis in [Axis::Vertical, Axis::Horizontal] {
            let max = max_shift(160);
            assert_eq!(max, 144);
            // Décalages entre deux vues : maximal (144 = 90 %), au-delà de l'ancienne limite
            // (120 = 75 %), variables, avec pauses et reprises brutales.
            let steps = [144, 144, 131, 121, 144, 0, 0, 97, 144, 3, 144, 128, 0, 144, 144];
            let mut p = 0;
            let mut ps = vec![0, 0];
            for s in steps {
                p += s;
                ps.push(p);
            }
            let mut r = Run::new(axis);
            r.all(&ps);
            r.finish(p);
        }
    }

    #[test]
    fn long_fast_session_is_no_longer_capped_at_127_views() {
        // ~60 vues/s : 400 petits mouvements (≈ 7 s de défilement) restent sous la borne raster.
        let mut r = Run::new(Axis::Vertical);
        let ps: Vec<usize> = std::iter::once(0).chain((0..=400).map(|i| i * 13)).collect();
        r.all(&ps);
        assert!(r.a.moves >= 399);
        r.finish(400 * 13);
    }

    #[test]
    fn lost_overlap_is_recovered_by_scrolling_back_without_duplicates() {
        let mut r = Run::new(Axis::Vertical);
        r.all(&[0, 0, 60, 120]);
        // Saut trop grand (au-delà de toute vue) : rien n'est engagé, état « perdu ».
        r.at(700).unwrap();
        assert!(r.a.quarantined_now());
        r.at(900).unwrap();
        assert!(r.a.quarantined_now());
        // L'utilisateur remonte : au-dessus de la dernière vue engagée, toujours perdu...
        r.at(30).unwrap();
        assert!(r.a.quarantined_now());
        // ...puis repasse sur la partie capturée : raccord exact retrouvé, reprise.
        r.all(&[100, 150, 220, 300]);
        assert!(!r.a.quarantined_now());
        r.finish(300);
    }

    #[test]
    fn backward_scroll_mid_session_pauses_then_resumes_exactly() {
        let mut r = Run::new(Axis::Horizontal);
        r.all(&[0, 0, 50, 100, 140]);
        r.at(90).unwrap(); // retour arrière : jamais engagé
        assert!(r.a.quarantined_now());
        r.all(&[140, 200, 260]);
        r.finish(260);
    }

    #[test]
    fn partial_frames_during_fast_scroll_are_never_committed() {
        let (w, h) = dims(Axis::Vertical);
        let mut r = Run::new(Axis::Vertical);
        r.all(&[0, 0, 140]);
        // Vue rendue à moitié (bas blanc) en plein défilement rapide.
        let mut partial = frame(Axis::Vertical, 270);
        for b in &mut partial[(h - 40) * w * 3..] {
            *b = 255;
        }
        r.raw(partial).unwrap();
        r.all(&[280, 420, 560]);
        r.finish(560);
    }

    #[test]
    fn lost_for_too_long_fails_with_a_clear_message_and_publishes_nothing() {
        let mut r = Run::new(Axis::Vertical);
        r.all(&[0, 0, 80]);
        r.at(2000).unwrap();
        let start = r.t;
        let mut err = None;
        while r.t < start + LOST_MS + 100 {
            if let Err(e) = r.at(2000 + (r.t as usize % 7)) {
                err = Some(e);
                break;
            }
        }
        assert_eq!(err.as_deref(), Some(LOST_MESSAGE));
        assert!(r.a.finish().is_err());
    }

    #[test]
    fn stopping_while_lost_never_publishes_a_truncated_prefix() {
        let mut r = Run::new(Axis::Vertical);
        r.all(&[0, 0, 80, 160]);
        r.at(900).unwrap();
        r.a.request_stop(r.t).unwrap();
        let mut last = Ok(());
        for _ in 0..40 {
            assert!(!r.a.ready());
            last = r.at(900);
            if last.is_err() {
                break;
            }
        }
        assert_eq!(last.unwrap_err(), LOST_MESSAGE);
    }

    #[test]
    fn repetitive_content_at_high_speed_never_duplicates_rows() {
        // Page faite de blocs identiques (période 40 lignes) puis de contenu unique : toute vue
        // ambiguë est mise en attente, jamais raccordée au hasard.
        let (w, h) = (48, 160);
        let doc: Vec<u8> = (0..1200)
            .flat_map(|y| {
                (0..w).flat_map(move |x| {
                    if y < 500 {
                        let v = ((y % 40) * 5 + x) as u8;
                        [v, v ^ 0x33, v.wrapping_mul(3)]
                    } else {
                        let p = page(1, 1, x, y);
                        [p[0], p[1], p[2]]
                    }
                })
            })
            .collect();
        let at = |p: usize| doc[p * w * 3..(p + h) * w * 3].to_vec();
        let mut a = Auto::new(Axis::Vertical, w, h, 0);
        let mut t = 0;
        let mut positions = vec![0, 0];
        positions.extend((1..=20).map(|i| i * 50));
        for p in positions {
            t = t.max(a.next_due());
            if a.sample(t, at(p)).is_err() {
                return; // refus honnête : rien de publié
            }
        }
        t = t.max(a.next_due());
        a.request_stop(t).unwrap();
        a.sample(t, at(1000)).unwrap();
        if a.ready() {
            let r = a.finish().unwrap();
            // Si un résultat est publié, il est exactement la page, sans répétition.
            assert_eq!(r.rgb, doc[..r.height * w * 3].to_vec());
            assert_eq!(r.height, h + 1000);
        }
    }

    #[test]
    fn raster_bound_keeps_the_image_at_max_size_instead_of_failing() {
        for axis in [Axis::Vertical, Axis::Horizontal] {
            let (w, h) = dims(axis);
            let mut r = Run::new(axis);
            r.all(&[0, 0]);
            let mut p = 0;
            // Défile bien au-delà de la borne (8192 px) : jamais d'erreur, l'image se fige pleine.
            while !r.a.full() {
                p += 137;
                r.at(p).unwrap();
                assert!(p < 20_000, "la borne n'a jamais été atteinte");
            }
            assert!(r.a.ready(), "plein = publiable sans Terminer");
            // Les vues suivantes sont ignorées sans erreur.
            r.at(p + 50).unwrap();
            let out = r.a.finish().unwrap();
            let (ew, eh) = match axis {
                Axis::Vertical => (w, 8192),
                Axis::Horizontal => (8192, h),
            };
            assert_eq!((out.width, out.height), (ew, eh));
            let truth = match axis {
                Axis::Vertical => page(w, 8192, 0, 0),
                Axis::Horizontal => page(8192, h, 0, 0),
            };
            assert!(out.rgb == truth, "pixels exacts jusqu'à la borne ({axis:?})");
        }
    }

    /// Mesure (hors suite) : `cargo test --release --lib mesure_registration -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn mesure_registration_pleine_zone() {
        for (w, h) in [(1280usize, 720usize), (1920, 1080)] {
            // Page réaliste : marges blanches + « texte » pseudo-aléatoire, défilement rapide.
            let doc: Vec<u8> = (0..h * 12)
                .flat_map(|y| (0..w).flat_map(move |x| {
                    if x < w / 5 || x > w * 4 / 5 || y % 24 > 15 { [255, 255, 255] } else { let p = page(1, 1, x, y); [p[0], p[1], p[2]] }
                }))
                .collect();
            let at = |p: usize| doc[p * w * 3..(p + h) * w * 3].to_vec();
            let mut a = Auto::new(Axis::Vertical, w, h, 0);
            let mut t = 0;
            let step = max_shift(h) - 7;
            let positions: Vec<usize> = [0, 0].into_iter().chain((1..=6).map(|i| i * step)).collect();
            let started = std::time::Instant::now();
            for &p in &positions {
                t = t.max(a.next_due());
                a.sample(t, at(p)).unwrap();
            }
            let per = started.elapsed().as_secs_f64() * 1000.0 / positions.len() as f64;
            println!("{w}x{h} : {per:.2} ms par vue (décalage {step} px), mouvements {}", a.moves);
        }
    }
}
