# V3 — feedback A : Réglages / flottante (7, 10, 11)

## Résultat et portée

Patch source minimal, **pas de qualification native ni validation I0I0III0I**. Aucun lancement PromptShot, aucune UI de bureau, aucun arrêt de processus utilisateur, installation, compilation de candidat, commit ou changement de staging. Les anciens EXE et la base dirty sont conservés. Écritures produit limitées à `src/windows/Settings.tsx`, son test, et `src/pinned/{Pinned.tsx,Pinned.test.tsx,pinned.css}`. Aucun changement à Rust, lib, tray, capture, scroll, éditeur ou DS partagé.

## Bugs / contrats établis

### 7 — fermeture Réglages : BUG PRODUIT source établi

Chaîne réelle : croix DS → `getCurrentWindow().close()` → listener `onCloseRequested` → SDK installé `node_modules/@tauri-apps/api/window.js:2028–2035` → `destroy()` si non empêché. Or `default.json` autorise close/hide, **pas destroy** ; le manifeste ACL généré confirme que `core:default` / `core:window:default` ne l'accordent pas implicitement. Le mock historique de `close()` résolu cachait ce second appel.

Correction : croix propre → `hide()`. Demande native Alt+F4 → `preventDefault()` puis même hide si brouillon propre et opération terminée. Le backend `settings::show()` réutilise déjà la fenêtre, la réaffiche et lui rend le clavier. Aucun réglage enregistré n'est effacé, l'application reste active. Brouillon non enregistré et opération en cours continuent de bloquer avec message explicite : pas d'abandon silencieux.

Preuves : RED 2 assertions de fermeture ; GREEN sur conservation du brouillon, enregistrement/relire puis fermeture, Alt+F4. Un test supplémentaire exécute **la méthode réelle du SDK installé** avec frontière destroy doublée refusant la permission ; il confirme le défaut atteignable, sans prétendre avoir observé l'erreur de l'ancien EXE. ACL extraite : `tests/out/v3-feedback-a/window-default-permissions.json`.

### 10 — taille : BUG PRODUIT source reproduit, géométrie du nouveau rendu vérifiée

Deux problèmes distincts :
- Le range contrôlé conserve la valeur précédente pendant l'IPC ; une réponse ancienne peut réafficher une valeur dépassée. Le banc retarde volontairement le premier IPC : RED `100` au lieu de `110`.
- Chaque input redimensionne la fenêtre, donc la piste sur laquelle le pointeur est encore engagé change de géométrie. RED : deux appels resize pendant un drag au lieu d'aucun.

Correction : valeur de brouillon immédiate ; les succès anciens ne rembobinent plus le curseur. Pendant un drag, aucune nouvelle commande native n'est soumise ; la dernière valeur est appliquée au relâchement, avec aide visible. Pointercancel/perte d'activation annulent le brouillon. Le clavier du slider continue d'appliquer immédiatement ; la file existante reste série et coalescée. En cas de refus, retour à la dernière taille appliquée et message visible. Un appel déjà soumis avant un nouveau geste n'est pas magiquement annulé. La promesse `pinned_resize` reste un accusé d'appel Tauri, **pas une mesure de la géométrie HWND appliquée**.

Banc Edge headless : vrais composant React, DS, CSS globales et polices ; image synthétique, IPC doublés. Viewports réels du frame : 320×240 sombre/clair, 640×480 sombre, 960×720 sombre. Hauteurs image respectives : 61.890625 / 61.890625, 262.40625, 502.40625 CSS px ; aucune erreur de clipping après révélation des cinq contrôles, d'occlusion de leur centre, de débordement document ou d'image effondrée. Pas de géométrie jsdom. Ces mesures valident le layout statique aux tailles supportées, **pas la fluidité physique d'un slider Windows ni les HWND/DPI multiples**.

### 11 — clavier : amélioration explicite testée, cause historique native NON VÉRIFIÉE

Le code précédent activait le parent section lors d'un clic image et n'acceptait que les événements dont cette section était la cible exacte. Une panne native complète « après clic image » n'est pas démontrée sans l'ancien candidat ; ne pas l'attribuer à Windows ou prétendre l'avoir reproduite.

Patch : image elle-même tabulable, activée explicitement au pointerdown/clic, cible locale autorisée pour les flèches. Contour visible dans le token DS `--focus` même après clic, consigne « Cliquez sur l’image, puis utilisez les flèches ». Section et image seulement : pas de listener global, pas d'interception des flèches des sliders/boutons/texte ni de Ctrl/Alt/Meta. Déplacement 1 px / Maj 10 px conservé.

RED : image non tabulable ; puis RED headless : activation sans contour visible. GREEN DOM et navigateur réel : clic → image active → ArrowRight → commande locale ; contour solid vérifié en thèmes sombre/clair. Cela reste une frontière IPC doublée, pas la preuve d'un déplacement natif de la flottante utilisateur.

## 10 — récupération traversante : diagnostic et handoff, NON RÉSOLU UX

Le verrou change le style Windows de **toute** la fenêtre (`native_cursor_events`, `WS_EX_LAYERED | WS_EX_TRANSPARENT`), commandes et croix incluses. Tout bouton de récupération dans la même surface devient donc inopérant. `recoveryReady` signifie « menu installé + tray existant », pas « utilisateur sait où aller ». Les deux commandes existent dans `tray.rs` et `recover_all` restaure les propriétaires enregistrés ; ce n'est pas une garantie de découvrabilité. Le texte actuel emploie « Tray » / « focus » et peut être coupé dans le panneau défilant. Une aide dans cette surface seule ne suffit pas.

**Delta UX précis proposé à coordonner, non appliqué hors périmètre :**
1. Avant la première activation, confirmation explicite : « Les clics passeront à travers cette fenêtre. Pour la rendre interactive : près de l’heure Windows, ouvrez ^ si nécessaire, cliquez l’icône PromptShot, puis Déverrouiller toutes les flottantes. » Boutons « Annuler » / « Activer le clic traversant ». Pas d'activation silencieuse avant lecture.
2. Pour une récupération directement visible sans connaître le tray : petite fenêtre séparée `pinned-recovery`, interactive, toujours au premier plan, hors HWND traversant, avec bouton « Rendre les flottantes interactives ». Lier sa durée de vie au nombre réel de fenêtres verrouillées et ne jamais y appliquer le style traversant. Refuser le verrouillage si sa création/affichage échoue. Ce contrat nécessite orchestration lib/route/tray et politique de placement/DPI, donc handoff obligatoire ; pas un bouton fictif ajouté dans la fenêtre verrouillée.
3. Garder le tray existant comme secours indépendant ; rendre le libellé principal « Rendre les flottantes interactives ». Tester clic physique sur la cible sous-jacente puis récupération **sans toucher l'overlay** dans une future session synthétique autorisée. La simple lecture du style natif ne suffit pas.

**Verre dépoli dynamique non implémenté.** `backdrop-filter` dans une WebView ne prouve pas le floutage du bureau derrière son HWND transparent ; afficher un CSS arbitraire comme verre dynamique serait trompeur. Il faut choisir/qualifier un backdrop Windows compatible avec transparence, contraste DS et hit-testing, puis tester le candidat. Pas de refonte partagée ni de fausse clôture de ce critère.

## Exécution / preuves

Répertoire : `app/tests/out/v3-feedback-a/` (relatif à la racine projet). Commandes depuis `app/`, pas de lifecycle `npm pretest` régénérant le DS :

| Commande / étape | Sortie |
|---|---|
| `node node_modules/vitest/vitest.mjs run src/windows/Settings.integration.test.tsx` avant fix | exit 1, 2 échecs / 16 ; `settings-red.log` |
| `node node_modules/vitest/vitest.mjs run src/pinned/Pinned.test.tsx` avant fix | exit 1, 3 échecs / 22 ; `pinned-red.log` |
| deux suites ciblées après premiers fixes | exit 0, 38 tests ; `targeted-green.log` |
| `node tests/out/v3-feedback-a/headless.mjs` avec assertion contour avant CSS | exit 1 ; `focus-red.log` |
| `node node_modules/vitest/vitest.mjs run src/pinned src/windows/Settings.integration.test.tsx src/settings` final | exit 0, 64 tests / 5 fichiers ; `final-tests.log` |
| `node node_modules/typescript/bin/tsc --noEmit` final | exit 0 ; `final-typecheck.log` |
| `node tests/out/v3-feedback-a/headless.mjs` final | exit 0, quatre viewports/thèmes exacts ; `headless.log`, `geometry.json` |
| `git diff --check -- src/windows/Settings.tsx src/windows/Settings.integration.test.tsx` | exit 0 |

PANNE BANC conservée : Edge impose un minimum top-level observé de 492 px malgré 320 demandés ; premier test refuse ce faux viewport (`headless-initial-window-minimum.log`, JSON associé). Correction du banc uniquement : rendu inchangé dans iframe CSS exacte ; on exige le `innerWidth/innerHeight` du frame, pas la largeur demandée au navigateur. Incident TypeScript du test supplémentaire (`typeof import('node:fs')` sans typings Node) conservé dans `typecheck-test-import-error.log`, corrigé par type structural local ; nouveau typecheck exit 0. Aucune installation.

`source-receipt.json` lie les SHA256 des cinq fichiers modifiés aux résultats. Le diff Réglages inclut aussi la base déjà dirty : ne pas le traiter comme patch isolé à appliquer aveuglément. Les sources pinned étaient déjà non suivies avant cette mission.

## Restant avant acceptation

Recette native sur candidat neuf **uniquement après autorisation et hors session utilisateur** : croix/Alt+F4 propres, réouverture Réglages et sauvegarde ; drag aller-retour à 50–150 %, annulation et réponse lente ; clic image puis flèches/Maj sans clic intermédiaire, retour à un input sans détourner ses touches ; hit-test traversant et récupération hors fenêtre ; géométrie/DPI/moniteurs. Récupération compréhensible et verre dynamique restent ouverts. Ni les tests I03 ni ce rapport ne valent validation I0I0III0I.
