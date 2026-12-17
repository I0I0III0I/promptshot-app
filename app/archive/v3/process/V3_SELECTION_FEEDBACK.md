# Retours 6 / 9 — sélection et barre principale

Statut : correction source All-In-One + tests hors bureau ; **pas de clôture native ni de validation utilisateur**. Branche `v3`, base dirty/staging conservée. Aucun lancement d'application, capture d'écran, input système, installation, release, arrêt de processus ou commit.

## Diagnostic

- **BUG PRODUIT reproduit** : le chemin de raccourci configurable monte AllInOne sur chaque overlay. Chaque instance initialisait son propre rectangle et rendait toute la barre, sans propriétaire de sélection partagé. Le test RED observe deux groupes « Mode de capture » au lieu d'un.
- **BUG PRODUIT reproduit** : Maj/Espace existaient dans l'ancien AreaSelect, mais pas dans les handlers de tracé AllInOne réellement montés par ce chemin. Le test RED observe un rectangle non carré malgré Maj. Ce constat n'infère pas les événements réellement envoyés pendant l'essai historique.
- Contrat existant : Maj = carré pendant un nouveau tracé ; Espace = déplacement de ce tracé en cours, puis reprise après relâchement ; flèches = 1 pixel physique, Maj+flèches = 10 ; glisser dans la zone = déplacement. Le ratio persistant reste indépendant du carré temporaire.
- Clavier initial : `overlay_painted` attend les rendus, puis active l'overlay `session.active`. Cette activation différée est conservée. Le clic dans une autre fenêtre reste soumis à l'activation Windows ordinaire ; aucune tentative de voler le clavier depuis la barre principale n'a été ajoutée.

## Delta produit

- `src/capture/AllInOneHud.tsx` : Maj temporaire bornée aux limites physiques, Espace pendant le tracé, reprise de l'ancre sans saut, annulation de geste existante conservée ; aide visible en français courant. Les champs de texte et boutons ne deviennent pas des raccourcis de tracé.
- Un seul HUD de choix sur le moniteur `primary`, un seul rectangle/jeu de poignées sur le propriétaire courant. Un clic de tracé sur un autre écran transfère le propriétaire ; le geste précédent est abandonné et son pointerup tardif est ignoré. Les overlays/fragments natifs de gel ne sont ni supprimés ni recapturés lors de ce transfert.
- `src/capture/Overlay.tsx` : transmet le propriétaire initial de la génération.
- `src/capture/api.ts`, `src-tauri/src/capture.rs`, une ligne d'enregistrement dans `src-tauri/src/lib.rs` : relais **UI seulement**, lié à l'identité chaîne exacte de sélection, au label réel du caller et à l'écran cible attendu. Le principal transmet une intention à l'overlay propriétaire ; il n'appelle pas scroll/OCR au nom d'un autre écran. Les snapshots proviennent uniquement du propriétaire ; les révisions rejettent les publications UI anciennes. Écoute installée avant lecture du snapshot, cleanup des subscriptions tardives.
- Les protections natives existantes `scroll_start` et OCR restent inchangées, notamment `window.label() == overlay-index`. Aucune modification de `scroll_auto`, `scroll_clock`, `scroll_capture` ni du gel/DPI/conversion absolue. La barre de défilement après admission reste celle de l'initiateur, conformément au contrat actuel ; « barre sur principal » vise le choix avant acquisition.

## Preuves exécutées

Dossier neuf : `tests/out/v3-selection-feedback/` à la racine du dépôt.

- `keyboard-red.log` : échec Maj avant correction. `multimon-red.log` : deux barres avant correction.
- `capture-suite-final.log` : `node node_modules/vitest/vitest.mjs run src/capture` — **20 fichiers, 158 tests PASS**.
- `tsc-final.log` : `node node_modules/typescript/bin/tsc --noEmit` — exit 0.
- `cargo-check-final.log` : `cargo check --offline --locked` — exit 0 (check seulement, aucune release).
- `relay-guard.log` : `python tests/selection_relay_guard.py` — **2 tests Rust PASS**, exécutant le prédicat d'autorisation extrait de la source actuelle, sans App/HWND. Vérifie caller/index exact, génération, mode AIO, principal distinct du propriétaire, interdiction de publier son état depuis le principal et refus des opérations arbitraires. Ce n'est pas un test natif du transport Tauri.
- Nouveaux tests permanents : `SelectionFeedback.test.tsx`, `SelectionMultiMonitor.test.tsx`, `tests/selection_relay_guard.py`.
- Le test à deux véritables composants Overlay vérifie HUD unique, rectangle unique, transfert pendant un geste, ancien pointerup ignoré, snapshot d'une autre génération ignoré, coordonnées absolues négatives et passage au HUD auto-scroll du bon initiateur. Topologie synthétique 1920×1080/100 % + 2400×1200/150 %. jsdom partage un objet window : DPR injecté au rendu/interaction, **pas une qualification de deux WebView/DPI Windows réels**.
- Régression existante : champs invalides, tous les handles, pointercancel/lostpointercapture, clavier, Escape/retrigger, OCR/texte et réponses tardives passent dans la suite capture.

## Incidents du banc conservés

- Première redirection de log avant création du dossier racine : commande non exécutée ; dossier créé puis véritable RED conservé.
- Premier GREEN clavier échouait seulement sur la casse de l'aide attendue (« Maintenez »/« maintenez »), après réussite des assertions géométriques.
- Premier banc multi-écrans changeait le DPR après installation du handler, mélangeant deux échelles dans un seul geste : corrigé dans le banc, sans modifier l'oracle physique.
- Les anciens tests monofenêtre AllInOne/OCR/scroll déclaraient leur seul écran non principal, tout en exigeant sa barre. Fixtures explicitement passées à `primary:true` dans AllInOne.integration, AllInOne.ocr, ScrollCapture et ScrollHorizontal ; assertions fonctionnelles conservées. Les logs intermédiaires rouges ne sont pas présentés comme verts.
- Le lint automatique isolé Rust emploie l'édition 2015 et signale les async existants ; le vrai Cargo check du projet passe.

## Limites / suites à coordonner

- **NON VÉRIFIÉ** : visibilité HWND, vrais clics inter-écrans, gel et pixels réels, activation clavier sans clic, Maj/Espace avec AZERTY, fluidité du relais pendant le tracé, véritable mélange de DPI/négatifs et restauration après capture. La preuve finale exige une campagne synthétique native autorisée sur un candidat reconstruit et identifié.
- Le relais publie les changements React du propriétaire ; sa latence native n'est pas mesurée ici. Les snapshots UI ne remplacent pas l'autorité native sur les pixels.
- Le chemin historique direct `AreaSelect` (capture zone sans All-In-One) et les barres de `WindowSelect` ne sont pas remaniés dans ce lot. Ils ne doivent pas être annoncés conformes à l'unicité globale des contrôles : si le retour 9 inclut ces entrées, reste un complément explicite à traiter.
- Le refus de transfert pendant un état busy/OCR utilise le dernier snapshot publié ; il ne constitue pas une nouvelle garantie d'annulation atomique d'un IPC déjà transmis. L'ancien contrat d'envoi irréversible reste affiché.
- Pas de modification ETAT/DECISIONS, pas de clôture V3.
