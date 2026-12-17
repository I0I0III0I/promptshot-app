import { snap, parse, format, commitText } from '../src/lib/numberUtils';
import { createBar, fracture, geometry, release, step, thumbPos, scrollFromCursor } from '../src/lib/liquidPhysics';
let fail = 0;
const eq = (a: unknown, b: unknown, m: string) => { const ok = JSON.stringify(a) === JSON.stringify(b); console.log(ok ? 'ok  ' : 'FAIL', m, ok ? '' : `→ ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`); if (!ok) fail++; };
const spec = { min: 0, max: 256, step: 4, decimals: 0 };
eq(snap(65, spec), 64, 'snap au pas');
eq(snap(999, spec), 256, 'snap borne max');
eq(snap(NaN, spec), 0, 'snap NaN → min');
eq(snap(2.74, { min: 1, max: 30, step: 0.5, decimals: 1 }), 2.5, 'snap décimal');
eq(parse('1 280'), 1280, 'parse espace');
eq(parse('1 280'), 1280, 'parse espace fine insécable');
eq(parse('2,5 s', 's'), 2.5, 'parse virgule + unité');
eq(parse('64px'), 64, 'parse unité collée');
eq(parse('6a4'), null, 'parse invalide');
eq(parse(''), null, 'parse vide');
eq(parse('-3'), -3, 'parse négatif');
eq(format(1280, 0).replace(/\s/g, ' '), '1 280', 'format fr');
eq(format(2.5, 1), '2,5', 'format décimal fr');
eq(commitText('300', spec, 'px').ok, true, 'commit hors borne accepté');
eq((commitText('300', spec, 'px') as { value: number }).value, 256, 'commit ramené au max');
eq(commitText('abc', spec, 'px').ok, false, 'commit invalide refusé');

const g = geometry(480, 480, 1760);
eq(Math.round(g.len), 131, 'longueur du pouce');
eq(geometry(480, 480, 300).max, 0, 'contenu plus court : pas de défilement');
eq(Math.round(thumbPos(g, g.max)), Math.round(480 - g.len), 'pouce en butée');
const s = createBar(); s.q = 200; s.ql = 0;
fracture(s, g, 100);
eq(s.held, true, 'saisie → bulle');
eq(s.frags.length >= 5, true, 'fragments créés');
let t = 0; while (s.frags.length && t < 6) { step(s, g, 100, 1 / 60); t += 1 / 60; }
eq(s.frags.length, 0, `immobile : fusion en ${t.toFixed(2)} s`);
eq(t < 3, true, 'fusion < 3 s');
release(s); eq(s.reform, 0, 'relâché → reformation');
let alive = true, n = 0; while (alive && n < 600) { alive = step(s, g, thumbPos(g, scrollFromCursor(g, s)), 1 / 60); n++; }
eq(alive, false, 'la boucle s’arrête (aucune animation résiduelle)');
if (fail) process.exit(1);
