# Revue indépendante — sélection, relais principal/propriétaire, Maj/Espace

## Verdict

**Feu vert borné sur le relais All-In-One et les gestes testés hors bureau ; correctif encore nécessaire pour satisfaire globalement la demande 9.** La duplication n'est pas entièrement supprimée : `WindowSelect` reste accessible depuis le nouveau HUD lui-même, pas seulement par une entrée historique. Les chemins directs de zone conservent également une barre par écran et des sélections indépendantes. Il ne faut donc pas clôturer 9 sur le seul résultat All-In-One.

Revue lecture seule du produit. Aucun changement des sources produit, de lib/tray/pinned, ETAT ou DECISIONS ; aucune application lancée, input système, capture bureau, installation, release, arrêt de processus ou opération git d'écriture. Les mentions de routes tray/CLI ci-dessous établissent uniquement leur raccordement à la sélection, sans revue du chantier concurrent. Base dirty/staging conservée.

## Défaut concret restant — demande 9 (priorité produit P1)

### A. Le choix Fenêtre quitte le domaine corrigé

Chemin utilisateur : raccourci configurable → All-In-One → **Fenêtre** → **Capturer** → `all_in_one_choose("window", index)`.

- `AllInOneHud.tsx:107` appelle le choix depuis le propriétaire.
- `capture.rs:598–607` retire `all_in_one`, garde les frames, puis diffuse une nouvelle génération `capture-start` en mode fenêtre. Ce n'est pas un overlay mort ou un mode de test.
- `Overlay.tsx:26–30,54–58` monte `WindowSelect` sur chaque écran (seul le minuteur est filtré par écran actif).
- `WindowSelect.tsx:13–18,60–75` rend inconditionnellement sa barre et conserve localement `source`, `shadow`, `hot`.

**Reproduction hors bureau ajoutée et PASS : deux Overlay + événement fenêtre ⇒ deux barres « Capture de fenêtre » et deux groupes « Source de fenêtre ».** Les contrôles Opaque/WGC/Ombre sont donc dupliqués et indépendants ; modifier la source sur un écran ne la modifie pas sur l'autre. Ce sont des contrôles interactifs, pas les fenêtres natives nécessaires au gel. Le gel conservé ne justifie pas cette duplication.

### B. La zone directe reste une vraie entrée distincte

Le raccordement du menu de zone appelle `capture::trigger(Mode::Area, …)` ; le point d'entrée `--capture` passe également par `trigger`, avec Area par défaut. `capture.rs:216–218` réserve le nouveau domaine au raccourci configurable. `begin:278–302` affiche tous les overlays ; sans `allInOne`, `Overlay:57` monte `AreaSelect` partout.

`AreaSelect.tsx:25–29,147–160` garde une sélection locale et rend sa barre sans filtre de propriétaire/principal. **Reproduction hors bureau ajoutée et PASS : événement zone directe ⇒ deux barres « Sélection de zone ».** On peut garder un rectangle sur un écran, puis commencer un autre rectangle sur l'autre : aucun relais ne retire l'ancien. Les handlers Maj/Espace historiques existent (`44–87`), mais ne résolvent pas l'unicité inter-écrans.

### Correction minimale recommandée (non effectuée)

1. Raccorder l'entrée utilisateur Zone directe au domaine de sélection partagé déjà corrigé, ou adapter AreaSelect à ce domaine si préserver son UX est obligatoire. Ne pas simplement masquer sa barre : cela ne retire pas les rectangles concurrents et ne relaie pas les actions.
2. Pour Fenêtre, garder les overlays/fragments de gel et le hit-test local nécessaires, mais partager propriétaire + état source/ombre et ne rendre qu'une barre sur le principal. Relayer les intentions au propriétaire ; garder l'admission WGC/opaque sur son chemin existant. Le relais actuel est volontairement `all_in_one`-only : ne pas enlever ce garde pour rendre artificiellement le chemin fenêtre admissible.
3. Ajouter une preuve à deux Overlay couvrant la vraie transition All-In-One → Fenêtre, source/ombre commandées depuis le principal, changement d'écran, puis terminal/retrigger. Pour zone directe, couvrir deux tracés successifs sur des écrans différents avec un seul rectangle final.

## Relais revu : ce qui est effectivement couvert

- `capture.rs:356–394` lie chaque IPC relais à **la chaîne exacte** de génération, au label réel `overlay-{index}`, au mode All-In-One et à un index ayant une frame. Les intentions sont limitées au propriétaire ou au principal ; un troisième écran non propriétaire ne peut pas confirmer. Les snapshots ne sont acceptés que du propriétaire.
- `capture.rs:363–365` exige `target == session.active` pour les intentions, après le contrôle de génération/caller. L'événement est envoyé uniquement au label propriétaire (`377–381`). Les opérations arbitraires de pixels/OCR/scroll ne figurent pas dans la liste autorisée.
- `AllInOneHud.tsx:31–32,197–232` relaie l'intention depuis le principal au lieu de lui faire acquérir les pixels d'un autre index. Écoute avant snapshot initial, rejet des générations étrangères/révisions anciennes, nettoyage des abonnements tardifs et vérification de l'index actif à réception des actions.
- `169–187,216–220` : transfert sur clic de tracé, abandon de l'ancien geste et pointerup ancien inerte. Le test à deux Overlay existant couvre le transfert pendant geste, la génération étrangère et l'initiateur réel du scroll ; réexécuté PASS.
- OCR garde `aio_ocr::authorize` (`aio_ocr.rs:2–6`, appel `capture.rs:556`) : génération exacte, All-In-One, caller égal à l'index demandé. Le crop reste borné à la frame de cet index. `scroll_capture.rs:96–102` conserve génération exacte et caller/index exact. **Pas d'élargissement d'accès aux pixels constaté dans ce relais.** Ces gardes lient caller/index ; ils ne constituent pas à eux seuls un nouveau verrou natif sur `session.active`.

Aucune défaillance du relais démontrée dans ce périmètre. Cela n'est pas une preuve universelle d'absence de commandes intersession : `finish_area` et `all_in_one_choose` restent des IPC historiques sans token de génération/caller (`capture.rs:523,581`). Les nouvelles intentions sont bornées en amont par le relais, mais ces IPC directs ne doivent pas être présentés comme devenus eux-mêmes session-bound. La revue ne transforme pas cette limite existante en régression nouvellement reproduite.

## Maj/Espace, texte, fin et retrigger

- Nouveau tracé : Maj choisit temporairement le ratio 1:1, borné physiquement ; le ratio persistant de l'état n'est pas remplacé (`AllInOneHud:162–167`). Espace mémorise le rectangle et le point courant, déplace en conservant sa taille, puis translate l'ancre à la relâche (`136–149,163`). Test existant à DPR synthétique 1,5 réexécuté PASS.
- Champs : les inputs gardent Espace/flèches ; textarea/contenteditable sont exclus avant le traitement Entrée ; boutons/radiogroups gardent leur clavier (`131–142`). **Test indépendant ajouté PASS** : Espace/flèche ne sont pas prévenus dans Largeur et ne déplacent pas le rectangle ; textarea Espace/flèche/Entrée ne déclenchent pas la capture. Entrée dans un input numérique reste volontairement une confirmation ; Échap annule avant les exclusions de cible, sauf panneau OCR qui gère son propre retour.
- Les tests existants réexécutés couvrent les poignées, l'annulation pointercancel/lostpointercapture, les drafts invalides, les réponses tardives de confirmation/annulation après retrigger, le remplacement WindowSelect avant retour IPC et l'OCR tardif.
- Après envoi irréversible, `submitting` empêche l'annulation non scellée d'une autre session ; l'interface ne promet pas l'inverse (`112–125`). `Overlay:53` borne le nettoyage local à la clé de session ; événements d'annulation/scroll terminaux filtrés par sessionId. Pas de qualification native de focus ou d'ordonnancement Tauri effectuée.

## Reçus de cette revue

Dossier **racine du dépôt** : `tests/out/v3-selection-review/`.

- `capture-suite.log` : `node app/node_modules/vitest/vitest.mjs run --root app src/capture` → **20 fichiers, 158 tests PASS**, exit 0.
- `independent.test.tsx`, `review.config.mjs`, `independent-final.log` : **2 tests indépendants PASS**, exit 0. Le test de duplication vérifie le défaut observé (deux barres), pas une conformité attendue à une barre.
- `relay_review.py`, `relay_guard.rs`, `relay-guard.log` : **1 test Rust de matrice PASS**, prédicat exact extrait de la source actuelle ; génération étrangère et représentations non exactes, caller/index étrangers, mode non-AIO, publication du principal et opérations arbitraires refusés. La condition `target` est revue en source, pas exécutée par ce petit harness. Ce n'est pas un transport Tauri ni un test HWND.
- `source-sha256.json` : empreintes des sources ciblées (hors lib/tray/pinned concurrents) et du rapport de correction lu, pour identifier le périmètre revu.
- Incident de banc conservé : `independent.log` échoue avant collecte sur la résolution `react/jsx-dev-runtime`, car les tests sont hors racine app. Alias de dépendance ajouté seulement à la configuration du banc ; nouvelle exécution réussie dans `independent-final.log`. Aucun échec produit maquillé.

## Limites et décision

Les reçus historiques du lot annoncent tsc/Cargo check ; ils n'ont pas été réexécutés ici et ne sont pas revendiqués comme preuve propre à cette revue. Pas de campagne générale ni de build.

**NON VÉRIFIÉ** : deux WebView réelles, visibilité HWND, gel/pixels réels, focus Windows, clavier sans clic, AZERTY, latence du relais et véritable DPI mixte. jsdom partage son window : les deux composants et leur IPC doublé ne qualifient pas l'activation inter-écrans du bureau.

**Décision : conserver le correctif All-In-One comme progrès source testé, sans clôture native ni acceptation utilisateur. Demande 6 étayée sur All-In-One hors bureau ; demande 9 encore ouverte à cause des chemins AreaSelect/WindowSelect accessibles ci-dessus.**
