//! Product policy around the unchanged pixel-only stitcher. No target offsets.
use super::scroll_stitch::{self, Axis, Raster, Stitcher};
#[derive(Debug, PartialEq)]
pub enum Observation {
    Moved,
    NoMotionUnknown,
}
pub struct Manual {
    stitch: Stitcher,
    width: usize,
    height: usize,
    moved: bool,
    failed: bool,
    steps: usize,
}
// Keep existing vertical-only callers/harnesses source-compatible.
pub type Vertical = Manual;
impl Manual {
    pub fn new(w: usize, h: usize, rgb: &[u8]) -> Result<Self, String> {
        Self::with_axis(Axis::Vertical, w, h, rgb)
    }
    pub fn with_axis(axis: Axis, w: usize, h: usize, rgb: &[u8]) -> Result<Self, String> {
        Ok(Self {
            stitch: Stitcher::new(axis, w, h, rgb).map_err(message)?,
            width: w,
            height: h,
            moved: false,
            failed: false,
            steps: 1,
        })
    }
    pub fn push(&mut self, rgb: &[u8]) -> Result<Observation, String> {
        if self.failed {
            return Err("Assemblage refusé. Annulez puis recommencez.".into());
        }
        self.steps += 1;
        if self.steps > 128 {
            self.failed = true;
            return Err("Limite de 128 vues atteinte ; annulez cette session.".into());
        }
        match self.stitch.push(self.width, self.height, rgb) {
            Ok(scroll_stitch::Progress::Moved(_)) => {
                self.moved = true;
                Ok(Observation::Moved)
            }
            Ok(scroll_stitch::Progress::NoMotionUnknown) => Ok(Observation::NoMotionUnknown),
            Err(e) => {
                self.failed = true;
                Err(message(e))
            }
        }
    }
    pub fn finish(self) -> Result<Raster, String> {
        if self.failed || !self.moved {
            return Err(
                "Aucun assemblage défilant publiable ; annulez ou acquérez une vue déplacée."
                    .into(),
            );
        }
        self.stitch.finish().map_err(message)
    }
}
fn message(e: scroll_stitch::Error) -> String {
    match e {
        scroll_stitch::Error::Bounds => "Image trop grande (8192 px par côté, 16 Mpx maximum).",
        scroll_stitch::Error::Ambiguous => "Chevauchement ambigu : assemblage refusé, aucun résultat publié.",
        scroll_stitch::Error::NoOverlap => "Aucun chevauchement exact : défilement trop grand ou contenu modifié. Assemblage refusé.",
        _ => "Pixels invalides ou capture annulée : aucun résultat publié."
    }.into()
}
pub fn validate_region(m: [i32; 4], r: [i32; 4]) -> Result<(), String> {
    let [x, y, w, h] = r;
    if w <= 0 || h <= 0 {
        return Err("Zone vide".into());
    }
    scroll_stitch::checked_len(w as usize, h as usize).map_err(message)?;
    let right = x.checked_add(w).ok_or("Coordonnées invalides")?;
    let bottom = y.checked_add(h).ok_or("Coordonnées invalides")?;
    if x < m[0]
        || y < m[1]
        || right > m[0].checked_add(m[2]).ok_or("Écran invalide")?
        || bottom > m[1].checked_add(m[3]).ok_or("Écran invalide")?
    {
        return Err("Zone hors écran physique".into());
    }
    Ok(())
}
/// C5 : panneau latéral (aperçu qui grandit) à droite de la zone, sinon à gauche, aligné sur son haut
/// et borné à l'écran. `None` si aucune place : on retombe sur la barre compacte de `hud_region`.
pub fn hud_panel(m: [i32; 4], r: [i32; 4], w: i32, h: i32, gap: i32) -> Option<[i32; 4]> {
    validate_region(m, r).ok()?;
    if w <= 0 || h <= 0 || h > m[3] {
        return None;
    }
    let y = r[1].clamp(m[1], m[1] + m[3] - h);
    let right = r[0].checked_add(r[2])?.checked_add(gap)?;
    let left = r[0].checked_sub(gap)?.checked_sub(w)?;
    [right, left].into_iter().map(|x| [x, y, w, h]).find(|a| {
        validate_region(m, *a).is_ok()
            && (i64::from(a[0]) + i64::from(a[2]) <= i64::from(r[0]) || i64::from(r[0]) + i64::from(r[2]) <= i64::from(a[0]))
    })
}
/// Refuse a viewport leaving no room for the existing overlay's compact HUD.
/// All positions/sizes are physical, including negative desktop origins.
pub fn hud_region(m: [i32; 4], r: [i32; 4], w: i32, h: i32) -> Result<[i32; 4], String> {
    validate_region(m, r)?;
    if w <= 0 || h <= 0 {
        return Err("Taille HUD invalide".into());
    }
    for (x, y) in [
        (m[0], m[1]),
        (m[0], r[1] + r[3]),
        (r[0] + r[2], m[1]),
        (r[0].saturating_sub(w), m[1]),
    ] {
        let a = [x, y, w, h];
        if validate_region(m, a).is_ok()
            && (i64::from(x) + i64::from(w) <= i64::from(r[0])
                || i64::from(r[0]) + i64::from(r[2]) <= i64::from(x)
                || i64::from(y) + i64::from(h) <= i64::from(r[1])
                || i64::from(r[1]) + i64::from(r[3]) <= i64::from(y))
        {
            return Ok(a);
        }
    }
    Err(
        "Réduisez la zone : il faut une place hors contenu pour les commandes de défilement."
            .into(),
    )
}
#[cfg(test)]
mod panel_tests {
    use super::*;
    use crate::capture::scroll_stitch::{Axis, Stitcher};
    #[test]
    fn side_panel_sits_beside_the_zone_never_over_it_including_negative_origins() {
        let m = [-2560, -1440, 2560, 1440];
        // Zone à gauche : panneau à droite, aligné sur le haut de la zone.
        let r = [-2400, -1200, 800, 900];
        let p = hud_panel(m, r, 324, 840, 24).unwrap();
        assert_eq!(p, [-2400 + 800 + 24, -1200, 324, 840]);
        // Zone collée au bord droit : panneau à gauche.
        let r = [-1000, -1400, 1000, 600];
        let p = hud_panel(m, r, 324, 840, 24).unwrap();
        assert_eq!(p[0] + p[2], -1000 - 24);
        // Haut de zone trop bas : le panneau remonte pour tenir sur l'écran.
        let r = [-2400, -300, 800, 290];
        assert_eq!(hud_panel(m, r, 324, 840, 24).unwrap()[1], -1440 + 1440 - 840);
        // Zone plein écran : aucune place, on retombera sur la barre compacte.
        assert_eq!(hud_panel(m, m, 324, 840, 24), None);
        assert_eq!(hud_panel(m, [-2560, -1440, 2400, 1440], 324, 840, 24), None);
        assert_eq!(hud_panel(m, r, 324, 2000, 24), None);
    }
    #[test]
    fn preview_grows_with_the_stitched_height_and_stays_bounded() {
        let (w, h) = (40, 20);
        let frame = |shift: usize| -> Vec<u8> {
            (0..h).flat_map(|y| (0..w).flat_map(move |x| { let v = ((y + shift) * 7 + x * 3) as u8; [v, v.wrapping_mul(3), v ^ 0x55] })).collect()
        };
        let mut s = Stitcher::new(Axis::Vertical, w, h, &frame(0)).unwrap();
        let first = s.preview(10, 1000).unwrap();
        assert_eq!((first.width, first.height), (10, 5));
        s.push(w, h, &frame(5)).unwrap();
        assert_eq!(s.size(), (40, 25));
        let grown = s.preview(10, 1000).unwrap();
        assert!(grown.height > first.height);
        assert_eq!(grown.rgb.len(), grown.width * grown.height * 3);
        let capped = s.preview(10, 3).unwrap();
        assert!(capped.width <= 10 && capped.height <= 3);
        s.cancel();
        assert!(s.preview(10, 10).is_none());
    }
}
