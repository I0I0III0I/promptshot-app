//! Registration RGB exacte des vues défilantes : recouvrement exact et unique, sens bas/droite.
//!
//! Pré-filtre par empreintes de lignes (lignes en vertical, colonnes en horizontal) : chaque
//! décalage candidat est d'abord comparé sur les empreintes (O(étendue)), puis vérifié octet par
//! octet. Une collision d'empreinte ne coûte que du temps : aucun raccord n'est accepté sans
//! égalité RGB exacte.
//!
//! Deux paliers de recouvrement :
//! 1. Palier normal : au moins un quart de l'étendue (règle historique, inchangée).
//! 2. Palier « grande vitesse », consulté seulement si le palier normal ne trouve RIEN : bande
//!    plus fine (un dixième de l'étendue, 16 lignes au moins), acceptée uniquement si elle est
//!    informative (assez de lignes distinctes : une bande unie ne prouve aucun raccord) et unique.
//!    Toute pluralité reste `Ambiguous` : jamais de choix heuristique entre deux raccords.
//!
//! Garde anti-répétition (les deux paliers) : si la bande de recouvrement réapparaît ailleurs dans
//! l'une des deux vues, le contenu est périodique et le raccord pourrait être un alias : refus
//! (`Ambiguous`), jamais de contenu dupliqué.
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
/// Bande minimale du palier grande vitesse (lignes), quelle que soit l'étendue.
pub const MIN_STRIP: usize = 16;
/// Lignes distinctes minimales dans une bande du palier grande vitesse.
const MIN_DISTINCT: usize = 8;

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

/// Décalage maximal (lignes) entre deux vues successives que la registration sait encore raccorder.
#[cfg_attr(not(test), allow(dead_code))]
pub fn max_shift(extent: usize) -> usize {
    let min_overlap = (extent / 4).max(2);
    let strip = strip_len(extent, min_overlap);
    extent.saturating_sub(strip.min(min_overlap))
}
fn strip_len(extent: usize, min_overlap: usize) -> usize {
    (extent / 10).max(MIN_STRIP).min(min_overlap)
}

const K: u64 = 0x9e37_79b9_7f4a_7c15;
#[inline]
fn mix(h: u64, v: u64) -> u64 {
    (h ^ v).wrapping_mul(K).rotate_left(29)
}
#[inline]
fn finish_hash(mut z: u64) -> u64 {
    z ^= z >> 31;
    z = z.wrapping_mul(0xbf58_476d_1ce4_e5b9);
    z ^ (z >> 29)
}
/// Empreintes déterministes par ligne le long de l'axe : octets égaux ⇒ empreintes égales.
fn hash_lines(axis: Axis, w: usize, rgb: &[u8]) -> Vec<u64> {
    match axis {
        Axis::Vertical => rgb
            .chunks_exact(w * 3)
            .map(|row| {
                let mut z = K;
                let (words, rest) = row.as_chunks::<8>();
                for c in words {
                    z = mix(z, u64::from_le_bytes(*c));
                }
                for &b in rest {
                    z = mix(z, u64::from(b));
                }
                finish_hash(z)
            })
            .collect(),
        Axis::Horizontal => {
            let mut cols = vec![K; w];
            for row in rgb.chunks_exact(w * 3) {
                for (z, p) in cols.iter_mut().zip(row.as_chunks::<3>().0) {
                    *z = mix(*z, u64::from(p[0]) | u64::from(p[1]) << 8 | u64::from(p[2]) << 16);
                }
            }
            cols.into_iter().map(finish_hash).collect()
        }
    }
}

/// Vue acquise (RGB) et ses empreintes de lignes, calculées une seule fois.
pub struct View {
    rgb: Vec<u8>,
    lines: Vec<u64>,
}
impl View {
    pub fn new(axis: Axis, w: usize, h: usize, rgb: Vec<u8>) -> Result<Self, Error> {
        if checked_len(w, h)? != rgb.len() {
            return Err(Error::Shape);
        }
        let lines = hash_lines(axis, w, &rgb);
        Ok(Self { rgb, lines })
    }
    #[allow(dead_code)] // pour `Auto::retained_bytes` (diagnostic)
    pub fn len(&self) -> usize {
        self.rgb.len()
    }
    /// Égalité exacte (empreintes d'abord, puis octets).
    pub fn same(&self, other: &View) -> bool {
        self.lines == other.lines && self.rgb == other.rgb
    }
}

/// Le décalage `d` raccorde-t-il exactement `a` (vue précédente) à `b` (vue suivante) ?
fn matches(axis: Axis, w: usize, h: usize, a: &View, b: &View, d: usize) -> bool {
    let extent = a.lines.len();
    if d == 0 || d >= extent || a.lines[d..] != b.lines[..extent - d] {
        return false;
    }
    match axis {
        Axis::Vertical => a.rgb[d * w * 3..] == b.rgb[..(h - d) * w * 3],
        Axis::Horizontal => (0..h).all(|y| {
            a.rgb[(y * w + d) * 3..(y + 1) * w * 3] == b.rgb[y * w * 3..(y * w + w - d) * 3]
        }),
    }
}
/// La bande `lines[start..start + len]` réapparaît-elle ailleurs dans la même vue ?
/// Si oui, le contenu est périodique à cette échelle : un raccord « unique » peut n'être qu'un
/// alias (bord de motif répété) et dupliquerait du contenu. Comparaison sur empreintes : une
/// collision ne peut que refuser à tort, jamais accepter.
fn recurs(lines: &[u64], start: usize, len: usize) -> bool {
    let strip = &lines[start..start + len];
    (0..=lines.len() - len).any(|s| s != start && lines[s..s + len] == *strip)
}
/// Raccord exact, non périodique dans `a` (au-dessus) ni dans `b` (au-dessous).
fn proven(a: &View, b: &View, d: usize) -> Result<(), Error> {
    let len = a.lines.len() - d;
    if recurs(&a.lines, d, len) || recurs(&b.lines, 0, len) {
        return Err(Error::Ambiguous);
    }
    Ok(())
}
fn informative(strip: &[u64], need: usize) -> bool {
    let mut v = strip.to_vec();
    v.sort_unstable();
    v.dedup();
    v.len() >= need
}

/// Décalage exact et unique de `a` vers `b`. Aucun état modifié.
pub fn register(axis: Axis, w: usize, h: usize, a: &View, b: &View) -> Result<Progress, Error> {
    let extent = match axis {
        Axis::Vertical => h,
        Axis::Horizontal => w,
    };
    if checked_len(w, h)? != a.rgb.len() || a.rgb.len() != b.rgb.len() || a.lines.len() != extent || b.lines.len() != extent {
        return Err(Error::Shape);
    }
    if a.same(b) {
        return Ok(Progress::NoMotionUnknown);
    }
    let min_overlap = (extent / 4).max(2);
    // Palier normal : recouvrement d'au moins un quart.
    let mut found = None;
    for d in 1..=extent.saturating_sub(min_overlap) {
        if matches(axis, w, h, a, b, d) {
            if found.is_some() {
                return Err(Error::Ambiguous);
            }
            found = Some(d);
        }
    }
    if let Some(d) = found {
        proven(a, b, d)?;
        return Ok(Progress::Moved(d));
    }
    // Palier grande vitesse : bande fine, informative et unique.
    let strip = strip_len(extent, min_overlap);
    if strip >= min_overlap {
        return Err(Error::NoOverlap);
    }
    for d in extent - min_overlap + 1..=extent - strip {
        let overlap = extent - d;
        if matches(axis, w, h, a, b, d)
            && informative(&a.lines[d..], (overlap / 4).max(MIN_DISTINCT))
        {
            if found.is_some() {
                return Err(Error::Ambiguous);
            }
            found = Some(d);
        }
    }
    let d = found.ok_or(Error::NoOverlap)?;
    proven(a, b, d)?;
    Ok(Progress::Moved(d))
}

/// Assemblage cumulé. Stockage interne « le long de l'axe » : lignes en vertical, colonnes en
/// horizontal, pour qu'un ajout coûte O(bande ajoutée) et jamais O(raster) dans les deux sens.
pub struct Stitcher {
    axis: Axis,
    w: usize,
    h: usize,
    last: View,
    data: Vec<u8>,
    /// Lignes (vertical) ou colonnes (horizontal) assemblées.
    count: usize,
    cancelled: bool,
}
impl Stitcher {
    pub fn new(axis: Axis, w: usize, h: usize, rgb: &[u8]) -> Result<Self, Error> {
        Self::from_view(axis, w, h, View::new(axis, w, h, rgb.to_vec())?)
    }
    pub fn from_view(axis: Axis, w: usize, h: usize, view: View) -> Result<Self, Error> {
        if checked_len(w, h)? != view.rgb.len() {
            return Err(Error::Shape);
        }
        let mut s = Self { axis, w, h, data: Vec::new(), count: 0, last: View { rgb: Vec::new(), lines: Vec::new() }, cancelled: false };
        let extent = match axis {
            Axis::Vertical => h,
            Axis::Horizontal => w,
        };
        s.append(&view.rgb, extent)?;
        s.last = view;
        Ok(s)
    }
    /// Vue engagée la plus récente (référence du prochain raccord).
    pub fn last(&self) -> &View {
        &self.last
    }
    fn append(&mut self, rgb: &[u8], d: usize) -> Result<(), Error> {
        self.append_part(rgb, d, d)
    }
    /// Ajoute les `keep` premières lignes (colonnes en horizontal) de la bande nouvelle de `d`
    /// lignes : elles sont contiguës au résultat, donc `keep < d` tronque sans trou.
    fn append_part(&mut self, rgb: &[u8], d: usize, keep: usize) -> Result<(), Error> {
        let (w, h) = (self.w, self.h);
        let keep = keep.min(d);
        let (nw, nh) = match self.axis {
            Axis::Vertical => (w, self.count + keep),
            Axis::Horizontal => (self.count + keep, h),
        };
        checked_len(nw, nh)?;
        let add = match self.axis {
            Axis::Vertical => keep * w * 3,
            Axis::Horizontal => keep * h * 3,
        };
        self.data.try_reserve(add).map_err(|_| Error::Bounds)?;
        match self.axis {
            Axis::Vertical => self.data.extend_from_slice(&rgb[(h - d) * w * 3..(h - d + keep) * w * 3]),
            Axis::Horizontal => {
                for x in w - d..w - d + keep {
                    for y in 0..h {
                        let p = (y * w + x) * 3;
                        self.data.extend_from_slice(&rgb[p..p + 3]);
                    }
                }
            }
        }
        self.count += keep;
        Ok(())
    }
    pub fn push(&mut self, w: usize, h: usize, rgb: &[u8]) -> Result<Progress, Error> {
        if self.cancelled {
            return Err(Error::Cancelled);
        }
        if w != self.w || h != self.h || checked_len(w, h)? != rgb.len() {
            return Err(Error::Shape);
        }
        let view = View::new(self.axis, w, h, rgb.to_vec())?;
        match register(self.axis, w, h, &self.last, &view)? {
            Progress::NoMotionUnknown => Ok(Progress::NoMotionUnknown),
            Progress::Moved(d) => {
                self.commit(view, d)?;
                Ok(Progress::Moved(d))
            }
        }
    }
    /// Engage `view` au décalage `d` déjà établi par `register(self.last(), view)`.
    /// Le raccord est revérifié octet par octet (une comparaison) : aucun décalage non prouvé.
    pub fn commit(&mut self, view: View, d: usize) -> Result<(), Error> {
        if self.cancelled {
            return Err(Error::Cancelled);
        }
        if view.rgb.len() != self.last.rgb.len() || view.lines.len() != self.last.lines.len() {
            return Err(Error::Shape);
        }
        if !matches(self.axis, self.w, self.h, &self.last, &view, d) {
            return Err(Error::NoOverlap);
        }
        self.append(&view.rgb, d)?;
        self.last = view;
        Ok(())
    }
    /// Lignes (colonnes en horizontal) encore admissibles avant la borne du raster
    /// (8192 px par côté, 16 Mpx).
    pub fn room(&self) -> usize {
        let across = match self.axis {
            Axis::Vertical => self.w,
            Axis::Horizontal => self.h,
        };
        8192usize.min(16 * 1024 * 1024 / across.max(1)).saturating_sub(self.count)
    }
    /// Comme `commit`, mais à la borne du raster n'engage que le début de la bande nouvelle
    /// qui tient encore (pixels prouvés, contigus) au lieu de refuser. Renvoie `true` quand le
    /// résultat a atteint la taille maximale.
    pub fn commit_capped(&mut self, view: View, d: usize) -> Result<bool, Error> {
        let room = self.room();
        if d <= room {
            self.commit(view, d)?;
            return Ok(self.room() == 0);
        }
        if self.cancelled {
            return Err(Error::Cancelled);
        }
        if view.rgb.len() != self.last.rgb.len() || view.lines.len() != self.last.lines.len() {
            return Err(Error::Shape);
        }
        if !matches(self.axis, self.w, self.h, &self.last, &view, d) {
            return Err(Error::NoOverlap);
        }
        self.append_part(&view.rgb, d, room)?;
        self.last = view;
        Ok(true)
    }
    /// C5 : taille cumulée actuelle (pixels physiques).
    pub fn size(&self) -> (usize, usize) {
        match self.axis {
            Axis::Vertical => (self.w, self.count),
            Axis::Horizontal => (self.count, self.h),
        }
    }
    #[inline]
    fn at(&self, x: usize, y: usize) -> usize {
        match self.axis {
            Axis::Vertical => (y * self.w + x) * 3,
            Axis::Horizontal => (x * self.h + y) * 3,
        }
    }
    /// C5 : aperçu réduit (plus proche voisin) du résultat cumulé, tenant dans `max_w × max_h`.
    /// Lecture seule : ne modifie ni ne copie le raster complet.
    pub fn preview(&self, max_w: usize, max_h: usize) -> Option<Raster> {
        let (width, height) = self.size();
        if self.cancelled || width == 0 || height == 0 || max_w == 0 || max_h == 0 {
            return None;
        }
        let k = (max_w as f64 / width as f64).min(max_h as f64 / height as f64).min(1.0);
        let w = ((width as f64 * k).round() as usize).clamp(1, max_w);
        let h = ((height as f64 * k).round() as usize).clamp(1, max_h);
        let mut rgb = Vec::new();
        rgb.try_reserve_exact(w * h * 3).ok()?;
        for y in 0..h {
            let sy = y * height / h;
            for x in 0..w {
                let p = self.at(x * width / w, sy);
                rgb.extend_from_slice(&self.data[p..p + 3]);
            }
        }
        Some(Raster { width: w, height: h, rgb })
    }
    /// Irreversibly discard all owned pixel buffers.
    pub fn cancel(&mut self) {
        self.cancelled = true;
        self.last = View { rgb: Vec::new(), lines: Vec::new() };
        self.data = Vec::new();
    }
    /// Caller-requested stop only; does not establish the end of the target.
    pub fn finish(self) -> Result<Raster, Error> {
        if self.cancelled {
            return Err(Error::Cancelled);
        }
        let (width, height) = self.size();
        match self.axis {
            Axis::Vertical => Ok(Raster { width, height, rgb: self.data }),
            Axis::Horizontal => {
                let len = checked_len(width, height)?;
                let mut rgb = Vec::new();
                rgb.try_reserve_exact(len).map_err(|_| Error::Bounds)?;
                for y in 0..height {
                    for x in 0..width {
                        let p = (x * height + y) * 3;
                        rgb.extend_from_slice(&self.data[p..p + 3]);
                    }
                }
                Ok(Raster { width, height, rgb })
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    /// Page synthétique pseudo-aléatoire : chaque pixel dépend seulement de (x, y) absolus.
    pub(crate) fn page(w: usize, h: usize, ox: usize, oy: usize) -> Vec<u8> {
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
    fn frame(axis: Axis, w: usize, h: usize, p: usize) -> Vec<u8> {
        match axis {
            Axis::Vertical => page(w, h, 0, p),
            Axis::Horizontal => page(w, h, p, 0),
        }
    }
    fn view(axis: Axis, w: usize, h: usize, rgb: Vec<u8>) -> View {
        View::new(axis, w, h, rgb).unwrap()
    }

    #[test]
    fn tolerated_shift_grows_from_three_quarters_to_ninety_percent() {
        // Avant : 75 % de l'étendue. Désormais : étendue − max(10 %, 16 lignes).
        assert_eq!(max_shift(160), 144);
        assert_eq!(max_shift(720), 648);
        assert_eq!(max_shift(1080), 972);
        assert_eq!(max_shift(1440), 1296);
        // Petites zones : la bande fine ne descend jamais sous 16 lignes ni au-delà du quart.
        assert_eq!(max_shift(40), 30);
        assert_eq!(max_shift(8), 6);
    }

    #[test]
    fn every_shift_up_to_the_maximum_is_exact_on_both_axes_and_beyond_is_refused() {
        for axis in [Axis::Vertical, Axis::Horizontal] {
            let (w, h) = match axis { Axis::Vertical => (48, 160), Axis::Horizontal => (160, 48) };
            let a = view(axis, w, h, frame(axis, w, h, 0));
            for d in 1..=max_shift(160) {
                let b = view(axis, w, h, frame(axis, w, h, d));
                assert_eq!(register(axis, w, h, &a, &b), Ok(Progress::Moved(d)), "{axis:?} d={d}");
            }
            for d in max_shift(160) + 1..=200 {
                let b = view(axis, w, h, frame(axis, w, h, d));
                assert_eq!(register(axis, w, h, &a, &b), Err(Error::NoOverlap), "{axis:?} d={d}");
            }
        }
    }

    #[test]
    fn thin_overlap_made_of_blank_lines_never_registers() {
        // Bas de page blanc sur 30 lignes : au-delà du palier normal, la seule « bande » commune
        // serait unie. Elle ne prouve rien : refus, jamais un faux raccord.
        let (w, h) = (48, 160);
        let mut doc = page(w, 400, 0, 0);
        for y in 100..400 {
            for b in &mut doc[y * w * 3..(y + 1) * w * 3] { *b = 255; }
        }
        let at = |p: usize| doc[p * w * 3..(p + h) * w * 3].to_vec();
        let a = view(Axis::Vertical, w, h, at(0));
        // Décalage 130 : recouvrement réel de 30 lignes, toutes blanches (rien d'informatif).
        let b = view(Axis::Vertical, w, h, at(130));
        assert!(matches!(register(Axis::Vertical, w, h, &a, &b), Err(Error::NoOverlap | Error::Ambiguous)));
    }

    #[test]
    fn periodic_content_is_ambiguous_not_stitched_twice() {
        // Motif strictement périodique (période 12 lignes) : plusieurs raccords exacts possibles.
        let (w, h) = (32, 160);
        let rows = |p: usize| -> Vec<u8> {
            (p..p + h).flat_map(|y| (0..w).flat_map(move |x| { let v = ((y % 12) * 19 + x) as u8; [v, v ^ 0x5a, v.wrapping_mul(7)] })).collect()
        };
        let a = view(Axis::Vertical, w, h, rows(0));
        for d in [5, 40, 100, 130] {
            let b = view(Axis::Vertical, w, h, rows(d));
            assert!(matches!(register(Axis::Vertical, w, h, &a, &b), Err(Error::Ambiguous) | Ok(Progress::NoMotionUnknown)), "d={d}");
        }
    }

    #[test]
    fn jump_across_the_edge_of_a_repeated_pattern_is_not_an_alias() {
        // Blocs identiques de 40 lignes jusqu'à y=500, contenu unique ensuite. Un saut de 0 à 450
        // (ou 440) laisse un seul décalage « exact » (130, resp. 120) : pur alias du motif.
        // Avant la garde anti-répétition, il était accepté et dupliquait des blocs.
        let w = 48;
        let doc: Vec<u8> = (0..900).flat_map(|y| (0..w).flat_map(move |x| {
            if y < 500 { let v = ((y % 40) * 5 + x) as u8; [v, v ^ 0x33, v.wrapping_mul(3)] }
            else { let p = page(1, 1, x, y); [p[0], p[1], p[2]] }
        })).collect();
        let at = |p: usize| view(Axis::Vertical, w, 160, doc[p * w * 3..(p + 160) * w * 3].to_vec());
        for jump in [440, 450, 455] {
            let r = register(Axis::Vertical, w, 160, &at(0), &at(jump));
            assert!(!matches!(r, Ok(Progress::Moved(_))), "saut {jump} : {r:?}");
        }
        // Dans le contenu unique, le raccord reste accepté.
        assert_eq!(register(Axis::Vertical, w, 160, &at(520), &at(650)), Ok(Progress::Moved(130)));
    }

    #[test]
    fn commit_rechecks_the_offset_and_appends_in_constant_time_per_band() {
        for axis in [Axis::Vertical, Axis::Horizontal] {
            let (w, h) = match axis { Axis::Vertical => (40, 120), Axis::Horizontal => (120, 40) };
            let mut s = Stitcher::new(axis, w, h, &frame(axis, w, h, 0)).unwrap();
            let next = view(axis, w, h, frame(axis, w, h, 70));
            assert_eq!(s.commit(view(axis, w, h, frame(axis, w, h, 70)), 69), Err(Error::NoOverlap));
            s.commit(next, 70).unwrap();
            let mut last = 70;
            for p in (167..=1500).step_by(97) {
                assert_eq!(s.push(w, h, &frame(axis, w, h, p)), Ok(Progress::Moved(97)));
                last = p;
            }
            assert_eq!(s.size(), match axis { Axis::Vertical => (w, h + last), Axis::Horizontal => (w + last, h) });
            let r = s.finish().unwrap();
            let (ew, eh) = match axis { Axis::Vertical => (w, h + last), Axis::Horizontal => (w + last, h) };
            assert_eq!((r.width, r.height), (ew, eh));
            assert_eq!(r.rgb, page(ew, eh, 0, 0));
        }
    }
}
