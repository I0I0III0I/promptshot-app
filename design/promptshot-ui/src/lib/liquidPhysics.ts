/**
 * Physique de la scrollbar liquide (« fluide aimanté »). Module pur, sans DOM :
 * testable, et réutilisable dans n'importe quel rendu (React, canvas, Svelte…).
 *
 * Unités : px le long du rail (axe) et px en travers (latéral, 0 = centre du rail).
 */

export interface Frag {
  id: number;
  p: number; v: number;        // position / vitesse le long du rail
  lat: number; vl: number;     // position / vitesse latérales
  r: number; rx: number; ry: number;
  br: string;                  // border-radius (forme organique)
  rot: number;                 // rotation en degrés
  slot: number;                // -1..1 : place relative dans la dispersion / le pouce
  side: number;                // -1 | 1 : côté de projection
  rank: number;                // 0 = fragment le plus proche de la bulle
}

export interface BarState {
  held: boolean;               // bouton maintenu : la bulle remplace le pouce
  b: number; bl: number;       // centre de la bulle (axe / latéral)
  vb: number;                  // vitesse lissée de la bulle
  rb: number;                  // rayon de la bulle
  spread: number;              // dispersion des fragments autour de la bulle
  trail: number;               // 0..1 : intensité de la traînée
  dir: number;                 // -1 | 0 | 1 : sens du dernier mouvement
  frags: Frag[];
  reform: number;              // 0..1 : bulle → pouce après relâché (1 = terminé)
  rfB: number; rfD: number;    // centre et diamètre de la bulle au relâché
  grab: number;                // décalage curseur / centre du pouce à la saisie
  q: number; ql: number;       // curseur (axe / latéral)
  pulse: number;               // gonflement du pouce quand un fragment fusionne
  hover: boolean;
}

export interface Geo { L: number; len: number; max: number; }

/** Paramètres réglables. Toute la « sensation » tient ici. */
export const PARAMS = {
  thickness: 12,              // zone cliquable (superposée au contenu)
  thumb: 4, thumbHover: 8,    // épaisseur du pouce : fin au repos, épaissi au survol
  minThumb: 40,
  bubbleR: 9, bubbleMaxR: 14, // bulle saisie : Ø 18 → 28
  fragsMin: 5, fragsMax: 10, fragPerPx: 1 / 16,
  maxFrags: 12,
  pull: 16, pullDamp: 4.5,    // ressort vers la bulle (retard aimanté)
  latPull: 30, latDamp: 6,
  baseGap: 40, gapPerRank: 19, tether: 160, // écart max avant rappel fort
  trailPerRank: 17, trailSpeed: 350,
  spreadStill: 45, spreadMoving: 4,         // décroissance de la dispersion (px/s)
  idlePull: 26, idleDamp: 5,  // retour des fragments dans le pouce relâché
  reformMs: 320,
  maxDt: 0.033,
};

const SIZES = [7.5, 3, 5.5, 2.5, 6.8, 4, 3.4, 6.2, 2.8, 5];
const SHAPES = ['50%', '42% 58% 63% 37% / 55% 43% 57% 45%', '50% 50% 50% 50% / 64% 64% 36% 36%', '62% 38% 46% 54% / 48% 62% 38% 52%', '35% 65% 50% 50% / 50% 50% 50% 50%'];

export type Rnd = () => number;
let uid = 0;

export function createBar(): BarState {
  return { held: false, b: 0, bl: 0, vb: 0, rb: PARAMS.bubbleR, spread: 0, trail: 0, dir: 0, frags: [], reform: 1, rfB: 0, rfD: PARAMS.bubbleR * 2, grab: 0, q: 0, ql: 0, pulse: 0, hover: false };
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

export function geometry(L: number, view: number, content: number, minThumb = PARAMS.minThumb): Geo {
  const max = Math.max(0, content - view);
  const len = content > 0 && L > 0 ? Math.min(L, Math.max(Math.min(minThumb, L), (L * view) / content)) : L;
  return { L, len, max };
}
export function thumbPos(g: Geo, s: number): number {
  return g.max > 0 ? (clamp(s, 0, g.max) / g.max) * (g.L - g.len) : 0;
}
/** Défilement correspondant à la position du curseur (en gardant le point de saisie). */
export function scrollFromCursor(g: Geo, st: BarState): number {
  if (g.L <= g.len) return 0;
  const c = clamp(st.q - st.grab, g.len / 2, g.L - g.len / 2);
  return ((c - g.len / 2) / (g.L - g.len)) * g.max;
}

export function fragShape(r: number, rnd: Rnd = Math.random) {
  const aspect = 0.6 + rnd();
  return { r, rx: r * Math.sqrt(aspect), ry: r / Math.sqrt(aspect), br: SHAPES[Math.floor(rnd() * SHAPES.length)], rot: Math.round(rnd() * 70 - 35) };
}

/** Saisie : la partie sous le curseur devient une bulle, le reste du pouce éclate. */
export function fracture(st: BarState, g: Geo, pos: number, rnd: Rnd = Math.random): void {
  const n = clamp(Math.round(g.len * PARAMS.fragPerPx), PARAMS.fragsMin, PARAMS.fragsMax);
  const frags: Frag[] = [];
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const p0 = pos + t * g.len;
    const away = Math.sign(p0 - st.q) || (i % 2 ? 1 : -1);
    const side = i % 2 ? 1 : -1;
    const r = SIZES[i % SIZES.length] * (0.85 + rnd() * 0.3);
    frags.push({ id: ++uid, p: p0, v: away * (160 + rnd() * 260), lat: 0, vl: side * (110 + rnd() * 170), slot: t * 2 - 1, side, rank: i, ...fragShape(r, rnd) });
  }
  st.frags = st.frags.concat(frags).slice(-PARAMS.maxFrags);
  st.held = true;
  st.b = clamp(st.q, PARAMS.bubbleR, g.L - PARAMS.bubbleR);
  st.bl = st.ql; st.vb = 0; st.rb = PARAMS.bubbleR;
  st.spread = Math.min(110, g.len * 0.55 + 30);
  st.trail = 0; st.dir = 0; st.reform = 1;
}

/** Relâché : la bulle redevient pouce. */
export function release(st: BarState): void {
  if (!st.held) return;
  st.held = false; st.reform = 0; st.rfB = st.b; st.rfD = st.rb * 2;
}

/** Molette rapide : une goutte se détache à l'arrière du pouce. */
export function shed(st: BarState, g: Geo, oldPos: number, newPos: number, rnd: Rnd = Math.random): boolean {
  if (st.held || Math.abs(newPos - oldPos) <= 5 || st.frags.length >= 4) return false;
  const fwd = newPos > oldPos;
  const r = 4.5 + rnd() * 2;
  st.frags.push({ id: ++uid, p: fwd ? oldPos + r : oldPos + g.len - r, v: 0, lat: 0, vl: (rnd() < 0.5 ? -1 : 1) * 60, slot: fwd ? -1 : 1, side: 1, rank: 0, ...fragShape(r, rnd) });
  return true;
}

/** Avance la simulation de dt secondes. Renvoie true tant qu'il reste quelque chose à animer. */
export function step(st: BarState, g: Geo, pos: number, dtRaw: number): boolean {
  const P = PARAMS;
  const dt = Math.min(P.maxDt, Math.max(0, dtRaw));
  if (dt === 0) return st.held || st.frags.length > 0 || st.reform < 1 || st.pulse > 0.01;
  let alive = false;
  const out: Frag[] = [];

  if (st.held) {
    const target = clamp(st.q, st.rb, g.L - st.rb);
    const nb = st.b + (target - st.b) * Math.min(1, dt * 28);
    st.vb = ((nb - st.b) / dt) * 0.5 + st.vb * 0.5;
    st.b = nb;
    st.bl += (st.ql - st.bl) * Math.min(1, dt * 20);
    const still = Math.abs(st.vb) < 40;
    st.spread = Math.max(0, st.spread - dt * (still ? P.spreadStill : P.spreadMoving));
    st.trail += (Math.min(1, Math.abs(st.vb) / P.trailSpeed) - st.trail) * Math.min(1, dt * (still ? 1.6 : 6));
    if (Math.abs(st.vb) > 20) st.dir = Math.sign(st.vb);
    st.frags.slice().sort((x, y) => Math.abs(x.p - st.b) - Math.abs(y.p - st.b)).forEach((d, i) => { d.rank = i; });

    for (const d of st.frags) {
      const tp = st.b + d.slot * st.spread - st.dir * (d.rank + 1) * P.trailPerRank * st.trail;
      const tl = st.bl + d.side * st.spread * 0.22;
      let f = P.pull * (tp - d.p) - P.pullDamp * d.v;
      const gap = d.p - st.b;
      const maxGap = P.baseGap + st.spread + (d.rank + 1) * P.gapPerRank * st.trail;
      if (Math.abs(gap) > maxGap) f -= P.tether * (Math.abs(gap) - maxGap) * Math.sign(gap);
      d.v += f * dt;
      d.vl += (P.latPull * (tl - d.lat) - P.latDamp * d.vl) * dt;
      d.p += d.v * dt;
      d.lat += d.vl * dt;
      if (st.spread < 4 && st.trail < 0.15 && Math.abs(d.p - st.b) < st.rb && Math.abs(d.lat - st.bl) < st.rb * 0.7 && Math.abs(d.v) < 160) {
        st.rb = Math.min(P.bubbleMaxR, st.rb + 0.7);
        continue;
      }
      out.push(d);
    }
    alive = out.length > 0 || st.trail > 0.01 || Math.abs(target - st.b) > 0.3 || Math.abs(st.ql - st.bl) > 0.3 || Math.abs(st.vb) > 1;
  } else {
    if (st.reform < 1) { st.reform = Math.min(1, st.reform + dt / (P.reformMs / 1000)); alive = true; }
    let absorbed = 0;
    for (const d of st.frags) {
      const tp = pos + d.r + ((d.slot + 1) / 2) * Math.max(0, g.len - 2 * d.r);
      d.v += (P.idlePull * (tp - d.p) - P.idleDamp * d.v) * dt;
      d.vl += (-30 * d.lat - 5.5 * d.vl) * dt;
      d.p += d.v * dt;
      d.lat += d.vl * dt;
      if (Math.abs(d.p - tp) < 3 && Math.abs(d.lat) < 1.5 && Math.abs(d.v) < 80) { absorbed++; continue; }
      out.push(d);
    }
    st.pulse = Math.max(0, Math.min(1, st.pulse + absorbed * 0.35) - dt * 2.2);
    if (out.length || st.pulse > 0.01) alive = true;
  }

  // Chocs entre fragments voisins (échange d'élan amorti).
  out.sort((x, y) => x.p - y.p);
  for (let i = 0; i + 1 < out.length; i++) {
    const A = out[i], B = out[i + 1];
    if (B.p - A.p < A.r + B.r && Math.abs(A.lat - B.lat) < A.r + B.r && A.v > B.v) { const va = A.v; A.v = B.v * 0.7; B.v = va * 0.7; }
  }
  st.frags = out;
  return alive;
}
