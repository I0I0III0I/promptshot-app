# PromptShot UI — design system pour le code

Kit prêt à intégrer dans le projet Tauri 2 + React + TypeScript. Source unique : le canvas « PromptShot — Design System ».

## Contenu

| Chemin | Rôle |
|---|---|
| `src/styles/promptshot.css` | **Source de vérité** : tokens (variables CSS), thèmes sombre/clair, 70 icônes (masques SVG), composants, animations, `prefers-reduced-motion`. |
| `src/styles/tailwind-theme.css` | Optionnel. Expose les tokens à Tailwind v4 (`bg-s1`, `text-tx-2`, `rounded-md`…). |
| `tokens/tokens.json` | Mêmes tokens au format W3C Design Tokens, pour Style Dictionary, Tokens Studio (Figma) ou un export TS/JSON. |
| `src/components/` | Composants React typés, sans dépendance externe. |
| `src/components/GooeyScroll.tsx`, `NumberField.tsx` | Scrollbar liquide « fluide aimanté » et champ numérique à flèches (planches 06 et 07). Physique et utilitaires purs dans `src/lib/`. |
| `src/flow/appFlow.ts` | Navigation de l'app (reducer pur), reprise du prototype cliquable. |
| `tests/appFlow.test.ts` | 13 cas de navigation, dont les cas limites. |
| `tests/liquid-number.test.ts` | 25 cas : arrondi, saisie libre fr-FR, bornes, fusion et arrêt de la physique. |
| `demo/liquid-number.html` | Démo autonome hors ligne de la scrollbar et du champ numérique. |
| `examples/Showcase.tsx` | Page de démo qui utilise tous les composants dans les deux thèmes. |

## Intégration (5 min)

1. Copier `src/styles`, `src/components` et `src/flow` dans le projet.
2. Polices : `npm i @fontsource-variable/geist @fontsource-variable/geist-mono`, puis les importer dans `main.tsx`. L'app est 100 % locale : aucun appel à Google Fonts.
3. Dans `main.tsx` :

```tsx
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import './styles/promptshot.css';
import { PsRoot, ToastProvider } from './components';

createRoot(document.getElementById('root')!).render(
  <PsRoot initial="system">
    <ToastProvider><App /></ToastProvider>
  </PsRoot>,
);
```

4. Avec `@fontsource-variable`, le nom de famille devient `'Geist Variable'` : remplace `'Geist'` par `'Geist Variable'` dans `--ps-font` et `'Geist Mono'` par `'Geist Mono Variable'` dans `--ps-mono`.

`PsRoot` applique `.ps` / `.ps-light` et monte une seule fois les filtres SVG `#ps-goo` (bouton gooey) et `#ps-noise` (grain du verre). Sans lui, ces deux effets disparaissent, mais rien ne casse.

## Tauri

Dans `tauri.conf.json`, pour chaque fenêtre de l'app :

```json
{ "decorations": false, "transparent": true, "shadow": true }
```

- `TitleBar` porte `data-tauri-drag-region` : la barre est déplaçable et ses boutons restent cliquables.
- Overlay de capture et Quick Access : fenêtres `alwaysOnTop: true`, `skipTaskbar: true`, sans décorations.
- Capture épinglée verrouillée (clics traversants) : `window.setIgnoreCursorEvents(true)`.
- Le flou d'arrière-plan du verre est rendu par WebView2 à l'intérieur de la fenêtre. Pour un vrai effet Mica derrière la fenêtre, voir le plugin `window-vibrancy` (`apply_mica`).

## Navigation

```tsx
const [flow, dispatch] = useReducer(appFlow, initialFlow);
// raccourci global Ctrl+Maj+S (plugin global-shortcut) :
dispatch({ type: 'HOTKEY_ALL_IN_ONE' });
// minuteur : setInterval(() => dispatch({ type: 'TICK' }), 1000) tant que flow.scene === 'timer'
```

Cas limites déjà gérés : raccourci ignoré pendant une capture en cours, éditeur/OCR/épinglage refusés sans capture, plein écran sans minuteur capturé immédiatement, overlay fermé restaurable, Échap qui revient à l'éditeur depuis l'arrière-plan.

Tests : `npx tsx tests/appFlow.test.ts`

## Règles à respecter (rappel du canvas)

- 4 variantes de bouton seulement (`primary`, `secondary`, `ghost`, `danger`) + `IconButton`. Une seule action `primary` par vue. `GooeyButton` = la variante primary avec une action liée.
- Accent : lime en sombre, bleu `#2F5BFF` en clair. Il sert uniquement à la sélection, au focus et à l'outil actif. Le Spectrum (8 teintes) est réservé aux annotations et aux fonds.
- Verre (`Glass`, `FloatingBar`) : une surface par écran.
- Animations ≤ 240 ms, `opacity` et `transform` uniquement. `Skeleton` seulement pendant un vrai chargement.
- Texte : libellé à gauche, valeur à droite, ellipse plutôt que coupure. Le centrage est réservé aux `EmptyState`.
- Contrôles 28/32 px, rayon max 14 px hors pastilles.

## Ce qui reste à brancher

- Positionnement des infobulles et des menus contextuels : `@floating-ui/react` (`Tip` et `Menu` fournissent le visuel et le clavier).
- Canevas d'annotation : Konva. Les couleurs viennent du Spectrum, la sélection de `--sel`.

## Évolutions (passe « premium », lot B)

- **Infobulles** : `IconButton` n'utilise plus l'infobulle native `title`. Il porte `data-tip` (et `data-tip-keys` via la prop `shortcut`, ex. `shortcut={['Ctrl','Z']}`). `PsRoot` monte `TipLayer`, qui affiche la bulle `.ps-tip` (avec `Kbd`) sous l'élément, au-dessus s'il manque de place, jamais coupée par un conteneur défilant. Tout élément peut porter `data-tip`.
- **Scrollbar liquide** : barre fine (4 px, 8 px au survol), neutre (`--tx-3`), superposée au contenu (plus de colonne de 32 px), visible seulement au survol, pendant le défilement ou la saisie. `PARAMS.thickness` passe à 12.
- **Toast** : `useOptionalToast()` renvoie `null` hors d'un `ToastProvider` (composants montés seuls, tests).
- **Icônes** : `eye`, `eye-off`, `unlock`, `sidebar`.
- **Thème clair** : les pastilles (`.ps-swatch`) ont un liseré, la blanche reste visible.
