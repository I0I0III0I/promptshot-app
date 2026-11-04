# PromptShot · Scrollbar liquide et champ numérique

Package à intégrer dans le projet PromptShot (Tauri 2 + React 18 + TypeScript). Il contient deux composants issus du design system validé sur le canvas « PromptShot — Design System » (planches 06 et 07).

Ouvrir `demo/index.html` dans un navigateur pour voir le résultat attendu. La page est autonome et fonctionne hors ligne.

## Contenu

| Chemin | Rôle |
|---|---|
| `src/components/GooeyScroll.tsx` | Conteneur défilant avec scrollbar « fluide aimanté » (vertical ou horizontal). |
| `src/components/NumberField.tsx` | Champ numérique à flèches, en deux variantes : `chevrons` (empilés) et `plusminus` (− / +). |
| `src/lib/liquidPhysics.ts` | Physique pure de la scrollbar, sans DOM. Tous les réglages sont dans `PARAMS`. |
| `src/lib/numberUtils.ts` | Arrondi au pas, format `fr-FR`, lecture de la saisie libre, validation. |
| `src/styles/promptshot.css` | Design system complet (tokens, thèmes, icônes) + sections 5.14 (champ numérique) et 9 (scrollbar). |
| `src/index.ts` | Exports publics. |
| `tests/run.test.ts` | 25 tests (`npx tsx tests/run.test.ts`). |
| `demo/` | `main.tsx` (source) et `index.html` (démo compilée). |
| `spec/*.dc.html` | Planches du canvas de design, gardées comme référence de comportement (elles ne s'ouvrent pas seules). |

Dépendances : `react` et `react-dom` 18 uniquement.

## Intégration

1. Copier `src/` dans le projet, par exemple sous `src/ui/liquid/`.
2. `promptshot.css` remplace la version précédente du projet : c'est la même base, avec les deux sections en plus.
3. Importer le CSS une fois, puis placer les composants sous un élément `.ps` (thème sombre) ou `.ps.ps-light` (thème clair). L'accent est automatique : lime en sombre, bleu `#2F5BFF` en clair.

```tsx
import './ui/liquid/styles/promptshot.css';
import { GooeyScroll, NumberField } from './ui/liquid';

<GooeyScroll ariaLabel="Historique" style={{ height: 480 }}>
  {rows}
</GooeyScroll>

<GooeyScroll orientation="horizontal" ariaLabel="Images récentes">
  <div style={{ display: 'flex', width: 'max-content' }}>{tiles}</div>
</GooeyScroll>

<NumberField label="Marge" value={marge} onChange={setMarge} min={0} max={256} step={4} unit="px" />
<NumberField variant="plusminus" label="Zoom" value={zoom} onChange={setZoom} min={25} max={800} step={25} unit="%" />
```

## GooeyScroll : comportement attendu

- **Défilement natif conservé** (molette, trackpad, clavier, lecteurs d'écran). Seule la barre est redessinée ; la barre native est masquée.
- **Clic maintenu** : le pouce disparaît. Sous le curseur apparaît une bulle Ø 18 px, et le reste du pouce éclate en 5 à 10 fragments de tailles (Ø 5–17 px) et de formes variées.
- **Immobile** : les fragments reviennent lentement et fusionnent dans la bulle (environ 2 s) ; la bulle grossit jusqu'à Ø 28 px.
- **En glissant** : les fragments suivent en traînée ordonnée, avec du retard et un écart maximal (aimant). La bulle s'étire dans le sens du mouvement.
- **Relâché** : la bulle redevient pouce en 320 ms, et les fragments restants reprennent leur place.
- **Molette rapide** : une goutte se détache à l'arrière du pouce puis le rattrape.
- **Clic sur le rail** : le pouce saute sous le curseur.
- **Clavier sur la barre** : ↑ ↓ ← →, Page ↑ ↓, Début, Fin. Le contour de focus n'apparaît qu'au clavier (`:focus-visible`), jamais au clic.
- **`prefers-reduced-motion`** : ni bulle ni fragments, barre classique.
- **Performance** : la boucle `requestAnimationFrame` ne tourne que pendant une interaction et s'arrête seule (testé).

## NumberField : comportement attendu

- Clic sur une flèche : ± 1 pas. Maintien : répétition après 400 ms, de 80 à 30 ms. **Maj** : × 10.
- Les flèches ne prennent pas le focus : on peut continuer à taper dans le champ.
- Clavier : ↑ ↓ (pas), Page ↑ ↓ (× 10), Début / Fin (min / max), Entrée valide, Échap annule.
- **Molette** : seulement sur le champ actif. Un champ simplement survolé ne change jamais (le panneau défile normalement).
- **Glisser sur le libellé** : 4 px = 1 pas (curseur ↔).
- **Saisie libre** : « 1 280 », « 2,5 s », « 64px ». Hors bornes : la valeur est ramenée au min ou au max, avec un message. Saisie invalide : bordure rouge, l'ancienne valeur est conservée.
- Une flèche se désactive à la borne. Le chiffre défile de 5 px dans le sens du changement (120 ms).
- Le ratio largeur/hauteur se gère chez le parent (voir `demo/main.tsx`).

## Critères d'acceptation

1. `npx tsx tests/run.test.ts` : 25/25.
2. `tsc --strict` sans erreur.
3. Le rendu dans l'app correspond à `demo/index.html` dans les deux thèmes.
4. Aucune animation ne tourne quand l'utilisateur n'interagit pas (vérifiable dans l'onglet Performance des DevTools).
5. Avec la préférence système « réduire les animations », la scrollbar est classique.

## Réglages

Toute la sensation de la scrollbar se règle dans `PARAMS` (`liquidPhysics.ts`) :

- longueur de traînée : `trailPerRank`, `gapPerRank`
- vitesse de fusion à l'arrêt : `spreadStill`
- force de l'aimant : `pull`, `tether`
- nombre de fragments : `fragsMin`, `fragsMax`
