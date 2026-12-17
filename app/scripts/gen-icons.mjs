// Générateur reproductible des icônes et images d'installeur (S4, S11 de l'audit premium).
// Usage (depuis app/) : node scripts/gen-icons.mjs [dossier-de-revue]
// Sorties : src-tauri/icons/{icon.ico, pshot.ico, tray/*, menu/*, installer/*}.
// Tout est dessiné en vectoriel (glyphe de marque du prototype : équerres « M8 13V8h5 M20 15v5h-5 »
// + point r 2.4 sur une grille 28) puis calé au pixel pour les petites tailles.
import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const APP = fileURLToPath(new URL('..', import.meta.url));
const ICONS = `${APP}src-tauri/icons/`;
const CSS = fileURLToPath(new URL('../../design/promptshot-ui/src/styles/promptshot.css', import.meta.url));
const REVIEW = process.argv[2];

const INK = '#1D1D22', LIME = '#C8FF4D', TILE = '#FAFAFA';

// ------------------------------------------------------------------ encodeurs
function png(canvas) { return canvas.toBuffer('image/png'); }
function rgba(canvas) { const g = canvas.getContext('2d'); return g.getImageData(0, 0, canvas.width, canvas.height).data; }

/** ICO : DIB 32 bits (+ masque ET) jusqu'à 64 px pour la compatibilité, PNG pour 256. */
function ico(canvases) {
  const blobs = canvases.map(c => {
    const s = c.width;
    if (s >= 256) return png(c);
    const px = rgba(c), maskRow = Math.ceil(s / 32) * 4;
    const out = Buffer.alloc(40 + s * s * 4 + maskRow * s);
    out.writeUInt32LE(40, 0); out.writeInt32LE(s, 4); out.writeInt32LE(s * 2, 8);
    out.writeUInt16LE(1, 12); out.writeUInt16LE(32, 14); out.writeUInt32LE(s * s * 4 + maskRow * s, 20);
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const i = ((s - 1 - y) * s + x) * 4, o = 40 + (y * s + x) * 4; // DIB : lignes de bas en haut, BGRA
      out[o] = px[i + 2]; out[o + 1] = px[i + 1]; out[o + 2] = px[i]; out[o + 3] = px[i + 3];
    }
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      if (px[((s - 1 - y) * s + x) * 4 + 3] === 0) { const o = 40 + s * s * 4 + y * maskRow + (x >> 3); out[o] |= 0x80 >> (x & 7); }
    }
    return out;
  });
  const head = Buffer.alloc(6 + 16 * canvases.length);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(canvases.length, 4);
  let offset = head.length;
  canvases.forEach((c, i) => {
    const e = 6 + 16 * i, s = c.width;
    head[e] = s >= 256 ? 0 : s; head[e + 1] = s >= 256 ? 0 : s;
    head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(blobs[i].length, e + 8); head.writeUInt32LE(offset, e + 12);
    offset += blobs[i].length;
  });
  return Buffer.concat([head, ...blobs]);
}

/** BMP 24 bits non compressé (format attendu par NSIS / MUI2). Fond opaque obligatoire. */
function bmp24(canvas) {
  const w = canvas.width, h = canvas.height, px = rgba(canvas), row = Math.ceil(w * 3 / 4) * 4;
  const out = Buffer.alloc(54 + row * h);
  out.write('BM', 0); out.writeUInt32LE(out.length, 2); out.writeUInt32LE(54, 10);
  out.writeUInt32LE(40, 14); out.writeInt32LE(w, 18); out.writeInt32LE(h, 22);
  out.writeUInt16LE(1, 26); out.writeUInt16LE(24, 28); out.writeUInt32LE(row * h, 34);
  out.writeInt32LE(2835, 38); out.writeInt32LE(2835, 42);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = ((h - 1 - y) * w + x) * 4, o = 54 + y * row + x * 3;
    out[o] = px[i + 2]; out[o + 1] = px[i + 1]; out[o + 2] = px[i];
  }
  return out;
}

// ------------------------------------------------------------------ glyphe de marque
/**
 * Équerres + point. (x, y) = coin haut-gauche de l'axe du trait, span = distance entre les deux coins,
 * w = épaisseur. Proportions du logo : bras = 5/12 du span, point à (0.875, 0.125) du span, r = 0.2 span.
 */
function brand(g, { x, y, span, w, arm = span * 5 / 12, dot, color = INK, dotColor = LIME }) {
  g.save();
  g.strokeStyle = color; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(x, y + arm); g.lineTo(x, y); g.lineTo(x + arm, y);
  g.moveTo(x + span, y + span - arm); g.lineTo(x + span, y + span); g.lineTo(x + span - arm, y + span);
  g.stroke();
  const [dx, dy, r] = dot ?? [x + span * 0.875, y + span * 0.125, span * 0.2];
  g.fillStyle = dotColor; g.beginPath(); g.arc(dx, dy, r, 0, Math.PI * 2); g.fill();
  g.restore();
}
function roundRect(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

// ------------------------------------------------------------------ 1. zone de notification
// Glyphe seul, calé au pixel (traits pairs sur coordonnées entières, impairs sur demi-pixels).
const TRAY = {
  16: { x: 2, y: 2, span: 12, w: 2, arm: 5, dot: [12.5, 3.5, 2.5] },
  20: { x: 2.5, y: 2.5, span: 15, w: 3, arm: 6, dot: [15.5, 4.5, 3] },
  24: { x: 2.5, y: 2.5, span: 19, w: 3, arm: 8, dot: [19, 5, 3.5] },
  32: { x: 3, y: 3, span: 26, w: 4, arm: 11, dot: [26, 6, 5] },
};
function tray(size, color) {
  const c = createCanvas(size, size), g = c.getContext('2d');
  brand(g, { ...TRAY[size], color, dotColor: color });
  return c;
}

// ------------------------------------------------------------------ 2. icônes du menu
const MENU = ['apps', 'area', 'window', 'screen', 'timer', 'scroll', 'ocr', 'history', 'pin', 'settings', 'restore', 'close'];
/**
 * S3 : glyphes propres au menu de notification quand celui du design system induit en erreur.
 * « Rouvrir la dernière capture fermée » : flèche de retour circulaire autour d'une capture
 * (et non la flèche d'export de `restore`) ; distincte de l'horloge de « Historique ».
 */
const MENU_OVERRIDES = {
  restore: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'><path d='M3.5 12a8.5 8.5 0 1 0 2.6-6.1M3.5 4v4h4'/><rect x='8.5' y='9' width='7' height='6' rx='1'/></svg>",
};
function menuSvg(name) {
  if (MENU_OVERRIDES[name]) return MENU_OVERRIDES[name];
  const css = readFileSync(CSS, 'utf8');
  const m = css.match(new RegExp(`\\.i-${name}\\{--i:url\\("data:image/svg\\+xml;utf8,(<svg[^"]*</svg>)"\\)`));
  if (!m) throw new Error(`icône ${name} absente du design system`);
  return m[1];
}
async function menuIcon(name, size, color) {
  // Trait 1.6 sur grille 24 = 1.07 px à 16 px : épaissi pour rester net dans un menu Win32.
  const stroke = size <= 16 ? 1.9 : 1.7;
  const svg = menuSvg(name).replace("stroke='black'", `stroke='${color}'`).replace(/stroke-width='[\d.]+'/, `stroke-width='${stroke}'`)
    .replace('<svg ', `<svg width='${size}' height='${size}' `);
  const img = await loadImage(Buffer.from(svg));
  const c = createCanvas(size, size); c.getContext('2d').drawImage(img, 0, 0, size, size);
  return c;
}

// ------------------------------------------------------------------ 3. icône de l'application
// Tuile claire + liseré (visible sur fond clair) ; glyphe plus gras aux petites tailles.
const APP_SMALL = {
  16: { x: 4, y: 4, span: 8, w: 2, arm: 3, dot: [11.5, 4.5, 2] },
  20: { x: 5, y: 5, span: 10, w: 2, arm: 4, dot: [14, 6, 2.25] },
  24: { x: 6, y: 6, span: 12, w: 2, arm: 5, dot: [16.5, 7.5, 2.5] },
  32: { x: 8, y: 8, span: 16, w: 3, arm: 6.5, dot: [22, 10, 3.2] },
};
function appIcon(size) {
  const c = createCanvas(size, size), g = c.getContext('2d');
  const r = size * 7 / 28;
  roundRect(g, 0, 0, size, size, r); g.fillStyle = TILE; g.fill();
  roundRect(g, 0.5, 0.5, size - 1, size - 1, r - 0.5); g.strokeStyle = 'rgba(12,12,15,.14)'; g.lineWidth = 1; g.stroke();
  const s = size / 28;
  brand(g, APP_SMALL[size] ?? { x: 8 * s, y: 8 * s, span: 12 * s, w: 2.4 * s, dot: [18.5 * s, 9.5 * s, 2.4 * s] });
  return c;
}

// ------------------------------------------------------------------ 4. document .pshot
function pshotIcon(size) {
  const c = createCanvas(size, size), g = c.getContext('2d');
  const k = size / 32;
  // Feuille : 32 → x 5..27, y 2..30, coin replié 7. Calée au demi-pixel pour un liseré net.
  const L = Math.round(5 * k) + 0.5, R = Math.round(27 * k) - 0.5, T = Math.round(2 * k) + 0.5, B = Math.round(30 * k) - 0.5;
  const f = Math.max(3, Math.round(7 * k));
  const rr = Math.max(1, 1.5 * k);
  g.beginPath();
  g.moveTo(L + rr, T); g.lineTo(R - f, T); g.lineTo(R, T + f); g.lineTo(R, B - rr);
  g.arcTo(R, B, R - rr, B, rr); g.lineTo(L + rr, B); g.arcTo(L, B, L, B - rr, rr); g.lineTo(L, T + rr); g.arcTo(L, T, L + rr, T, rr);
  g.closePath();
  g.fillStyle = '#FFFFFF'; g.fill(); g.strokeStyle = '#9A9AA3'; g.lineWidth = 1; g.stroke();
  g.beginPath(); g.moveTo(R - f, T); g.lineTo(R - f, T + f); g.lineTo(R, T + f); g.closePath();
  g.fillStyle = '#E4E4E8'; g.fill(); g.stroke();
  // Glyphe de marque centré dans la partie basse de la feuille.
  const glyph = {
    // Calé au pixel : traits de 2 px sur coordonnées entières, 3 px sur demi-pixels.
    16: { x: 6, y: 7, span: 5, w: 2, arm: 1.5, dot: [11, 6.5, 1.5] },
    20: { x: 7, y: 9, span: 7, w: 2, arm: 2.5, dot: [13, 9.5, 1.75] },
    24: { x: 8, y: 12, span: 8, w: 2, arm: 3, dot: [14.5, 12.5, 2] },
    32: { x: 10.5, y: 14.5, span: 11, w: 3, arm: 4.5, dot: [20.5, 15.5, 2.5] },
  }[size] ?? (() => { const s = size / 32; return { x: 10 * s, y: 15 * s, span: 12 * s, w: 2.4 * s, arm: 5 * s, dot: [20.5 * s, 16.5 * s, 2.5 * s] }; })();
  brand(g, glyph);
  return c;
}

// ------------------------------------------------------------------ 5. images NSIS
let FONT = 'Segoe UI';
for (const [file, family] of [[`${APP}node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2`, 'Geist Variable'], ['C:/Windows/Fonts/SegUIVar.ttf', 'Segoe UI Variable']]) {
  try { if (existsSync(file) && GlobalFonts.registerFromPath(file, family)) { FONT = family; break; } } catch { /* police suivante */ }
}
/** S12 : la même tuile claire liserée que l'icône de l'application, dans l'en-tête comme dans la colonne. */
function tile(g, x, y, size) {
  roundRect(g, x, y, size, size, size * 7 / 28); g.fillStyle = TILE; g.fill();
  roundRect(g, x + 0.5, y + 0.5, size - 1, size - 1, size * 7 / 28 - 0.5); g.strokeStyle = 'rgba(12,12,15,.14)'; g.lineWidth = 1; g.stroke();
  const s = size / 28; brand(g, { x: x + 8 * s, y: y + 8 * s, span: 12 * s, w: 2.4 * s, dot: [x + 18.5 * s, y + 9.5 * s, 2.4 * s] });
}
function header() {
  // MUI2 : image à gauche de l'en-tête blanc ; le titre de la page s'affiche à sa droite.
  const c = createCanvas(150, 57), g = c.getContext('2d');
  g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, 150, 57);
  tile(g, 14, 14, 29);
  g.fillStyle = '#111114'; g.font = `600 15px "${FONT}"`; g.textBaseline = 'middle'; g.fillText('PromptShot', 51, 29);
  return c;
}
function sidebar() {
  const c = createCanvas(164, 314), g = c.getContext('2d');
  g.fillStyle = '#111114'; g.fillRect(0, 0, 164, 314);
  const glow = g.createRadialGradient(10, -10, 0, 10, -10, 220);
  glow.addColorStop(0, 'rgba(200,255,77,.16)'); glow.addColorStop(1, 'rgba(200,255,77,0)');
  g.fillStyle = glow; g.fillRect(0, 0, 164, 314);
  tile(g, 24, 32, 48);
  g.fillStyle = '#FAFAFA'; g.font = `600 19px "${FONT}"`; g.textBaseline = 'alphabetic'; g.fillText('PromptShot', 24, 112);
  g.fillStyle = '#A9A9B2'; g.font = `400 12px "${FONT}"`;
  g.fillText('Capture et annotation', 24, 132); g.fillText('pour Windows 11', 24, 148);
  g.fillStyle = '#85858F'; g.font = `400 11px "${FONT}"`; g.fillText('100 % local', 24, 290);
  g.fillStyle = LIME; g.beginPath(); g.arc(17, 286.5, 2.5, 0, Math.PI * 2); g.fill();
  return c;
}

// ------------------------------------------------------------------ écriture
const write = (path, data) => { mkdirSync(path.slice(0, path.lastIndexOf('/')), { recursive: true }); writeFileSync(path, data); };
for (const size of [16, 20, 24, 32]) {
  write(`${ICONS}tray/tray-dark-${size}.png`, png(tray(size, '#FFFFFF')));
  write(`${ICONS}tray/tray-light-${size}.png`, png(tray(size, '#1A1A1E')));
}
for (const name of MENU) for (const size of [16, 32]) {
  write(`${ICONS}menu/${name}-dark-${size}.png`, png(await menuIcon(name, size, '#E6E6EA')));
  write(`${ICONS}menu/${name}-light-${size}.png`, png(await menuIcon(name, size, '#2A2A30')));
}
const ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 256];
write(`${ICONS}icon.ico`, ico(ICO_SIZES.map(appIcon)));
write(`${ICONS}pshot.ico`, ico(ICO_SIZES.map(pshotIcon)));
write(`${ICONS}installer/header.bmp`, bmp24(header()));
write(`${ICONS}installer/sidebar.bmp`, bmp24(sidebar()));
console.log(`icônes générées (police : ${FONT})`);

// ------------------------------------------------------------------ planches de revue (×8)
if (REVIEW) {
  const board = (title, items, zoom, bgs) => {
    const cell = Math.max(...items.map(([, c]) => c.width)) * zoom + 16;
    const c = createCanvas(cell * items.length, (cell + 18) * bgs.length), g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    bgs.forEach((bg, row) => {
      g.fillStyle = bg; g.fillRect(0, row * (cell + 18), c.width, cell + 18);
      items.forEach(([label, img], i) => {
        g.drawImage(img, i * cell + 8, row * (cell + 18) + 8, img.width * zoom, img.height * zoom);
        g.fillStyle = bg === '#FFFFFF' || bg === '#F3F3F3' ? '#333' : '#CCC'; g.font = '11px Segoe UI'; g.fillText(label, i * cell + 8, row * (cell + 18) + cell + 10);
      });
    });
    write(`${REVIEW}/${title}.png`, png(c));
  };
  // Barre des tâches Windows 11 : sombre ≈ #1C1C1C, claire ≈ #F3F3F3.
  board('tray_x8', [16, 20, 24, 32].flatMap(s => [[`dark ${s}`, tray(s, '#FFFFFF')]]), 8, ['#1C1C1C']);
  board('tray_light_x8', [16, 20, 24, 32].map(s => [`light ${s}`, tray(s, '#1A1A1E')]), 8, ['#F3F3F3']);
  board('tray_x1', [16, 20, 24, 32].flatMap(s => [[`${s}`, tray(s, '#FFFFFF')]]), 1, ['#1C1C1C']);
  board('menu16_x8_dark', await Promise.all(MENU.map(async n => [n, await menuIcon(n, 16, '#E6E6EA')])), 6, ['#2B2B2B']);
  board('menu16_x8_light', await Promise.all(MENU.map(async n => [n, await menuIcon(n, 16, '#2A2A30')])), 6, ['#F9F9F9']);
  board('app_x8', [16, 20, 24, 32].map(s => [`${s}`, appIcon(s)]), 8, ['#1C1C1C', '#F3F3F3']);
  board('app_big', [48, 64, 256].map(s => [`${s}`, appIcon(s)]), 1, ['#1C1C1C', '#F3F3F3']);
  board('pshot_x8', [16, 20, 24, 32].map(s => [`${s}`, pshotIcon(s)]), 8, ['#FFFFFF', '#202020']);
  board('pshot_big', [48, 64, 256].map(s => [`${s}`, pshotIcon(s)]), 1, ['#FFFFFF', '#202020']);
  const inst = createCanvas(164 * 2 + 150 * 2 + 40, 314 * 2 + 20), g = inst.getContext('2d');
  g.fillStyle = '#DDD'; g.fillRect(0, 0, inst.width, inst.height); g.imageSmoothingEnabled = false;
  g.drawImage(sidebar(), 10, 10, 328, 628); g.drawImage(header(), 348, 10, 300, 114);
  write(`${REVIEW}/installer_x2.png`, png(inst));
  console.log(`planches : ${REVIEW}`);
}
