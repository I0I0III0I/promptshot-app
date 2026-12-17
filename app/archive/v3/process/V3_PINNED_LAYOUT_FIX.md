# V3 — correction du layout des flottantes à 50 %

## Résultat
**Défaut de hauteur zéro reproduit puis corrigé dans le vrai moteur de layout Edge headless.** À 320×240 CSS (taille 50 %), l’image passe de `{x:0,y:240,w:320,h:0}` à `{x:0,y:171.6875,w:320,h:68.3125}`. Avec une erreur de redimensionnement affichée : hauteur 56.140625 px. À 100 % et 150 %, les rectangles prêts restent respectivement 640×279.203125 et 960×519.203125, y=200.796875 : pas d’agrandissement de la barre.

Pas de lancement PromptShot ni d’UI bureau, de capture physique ou d’installation. La validation Windows physique à 50 % appartient au prochain candidat I02, décrit dans `V3_INTEGRATION_02.md`.

## Cause établie
La section est un flex vertical de hauteur 100vh. TitleBar est non réductible (40 px). Le panneau de commandes avait une base flex `auto`, `flex-shrink:1`, `min-height:0`, `overflow:auto`; l’image avait `flex:1`, soit **`1 1 0%`**, et `min-height:0`.

Quand commandes et titre dépassent la hauteur disponible, la base nulle de l’image ne participe pas à la répartition du déficit. Le panneau rétrécit seulement jusqu’à occuper tout le reste et l’image demeure à zéro. L’overflow auto du panneau ne réserve pas à lui seul une place à l’image. À 640×480, la place disponible est positive, ce qui explique le comportement différent observé sur I01. Le banc headless retrouve exactement les coordonnées I01 à 50 % et 100 %, sans OS graphique ni instrumentation du candidat : cause CSS, pas limite Windows/GDI.

## Delta limité
- `src/pinned/Pinned.tsx` : base flex de l’image **`1 1 50%`**. Ce n’est ni une hauteur minimale fixe ni une taille finale forcée : les deux parties participent au shrink pondéré; l’image reçoit l’espace libre en grand format. Le panneau garde son défilement, son contenu et les contrôles DS.
- Même fichier : `ps-pinned__controls` et révélation du contrôle focalisé par `scrollIntoView({block:'nearest',inline:'nearest'})`, afin que Tab n’abandonne pas une commande partiellement coupée.
- `src/pinned/Pinned.test.tsx` : test DOM ciblé du contrat de révélation au focus. **jsdom n’est pas utilisé pour prétendre mesurer des rectangles.**

Aucun changement Rust/tray/Quick/scroll, ni du DS généré ou du PNG original. Taille, opacité, flèches, verrouillage, révisions et récupération conservent leurs handlers. Aucune réduction du contenu d’aide, masquage arbitraire ou refonte du design.

## Tests et preuves
Preuves de cette mission : **`../tests/out/v3-pinned-layout-fix/` depuis app/**, donc `C:/Users/<utilisateur>/Documents/PromptShot/tests/out/v3-pinned-layout-fix/`. Les preuves natives historiques sont, elles, sous `app/tests/out/v3-integrated-native-01/` et n’ont pas été modifiées. Le chemin sans `app/` indiqué initialement pour final-analysis.json n’existait pas : lecture effectuée à son emplacement réel.

Commandes depuis `C:/Users/<utilisateur>/Documents/PromptShot/app` :

| Commande | Exit / résultat |
|---|---|
| `node ../tests/out/v3-pinned-layout-fix/layout.mjs` puis `node ../tests/out/v3-pinned-layout-fix/run.mjs red` avant correction | 0 puis **1 attendu** : vrai rectangle image nul à 320×240, 320×180 et 240×180, les deux thèmes; 640×480 et 960×720 positifs |
| Pour chaque `shape` dans `landscape small portrait` : `node ../tests/out/v3-pinned-layout-fix/layout.mjs "$shape"` puis `node ../tests/out/v3-pinned-layout-fix/run.mjs "qualified-$shape"` | **0 pour les six invocations**; 30 cas, 120 états, zéro échec géométrique; **150/150** contrôles parcourus par vraie navigation Tab du moteur Chromium via CDP |
| `node node_modules/typescript/bin/tsc --noEmit` | **0** |
| `node node_modules/vitest/vitest.mjs run src/pinned/Pinned.test.tsx` | **0**, 19 tests PASS |

Le banc bundle **le composant Pinned réel**, PsRoot, les composants DS, CSS global/reset et polices réellement chargées. Esbuild déjà installé, aucune dépendance ajoutée. Les viewports internes des iframes sont vérifiés exactement : 320×240, 640×480, 960×720 (50/100/150 % de la fenêtre prévue), plus 240×180 et 320×180. Deux thèmes; PNG synthétiques 3840×2160, 32×24, 90×160. Les quatre états sont prêt, verrouillé, récupéré, erreur de resize. Assertions : image décodée/positive/contenue, aucune scrollbar document, intégralité des contrôles après focus contre **tous les ancêtres clippants**, centre réellement hit-testable, original src inchangé et opacité image seulement. Le passage Tab CDP contrôle les cinq commandes actives après récupération et erreur. Ce sont des événements navigateur, **pas un clavier physique Windows**.

`summary.json` agrège les résultats par programme. `qualified-*-results.json` conserve les vrais rectangles et styles flex; `qualified-*-tab-results.json` conserve chaque contrôle parcouru. Les traces `red-results.json` et les incidents ne sont pas repeints en vert.

## Incidents du banc conservés
1. Premier essai dump-dom avec budget virtuel : aucun résultat iframe publié avant extraction (`run.py`, `red-dom.html`, erreur JSON); aucune conclusion produit de cet essai. La route CDP avec attente réelle a ensuite reproduit le défaut avant correction.
2. L’ajout du gate Tab a exposé un double natif incohérent : modules core/event avaient chacun leur état mock. Recentrer un iframe rafraîchissait un snapshot mock ancien « locked » et désactivait les sliders. Traces `final-*-tab-results.json` conservées, exit 1. Seul le **banc** est corrigé vers un état partagé par fenêtre (`pinnedMockState`), comme le backend réel; zéro deuxième retouche produit. Rejeu `qualified-*` : 150/150 PASS.

## Limites
Preuve réelle de géométrie et navigation clavier Chromium, native/IPC doublés. Ce n’est pas une preuve de clic traversant Windows, de récupération par icône tray, de rendu/opacité du compositeur Windows, de DPI ou de déplacement physique. La conservation testée ici est le src du PNG synthétique, pas une nouvelle extraction binaire Quick. La recette I01 reste historique : elle ne qualifie pas ces sources corrigées. Les tests frontend globaux finaux et le candidat privé I02 sont consignés séparément; aucune clôture V3 globale.
