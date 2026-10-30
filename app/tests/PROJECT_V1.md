# Étape 10 — projets `.pshot` éditables

## Livré, sans installation

- Actions **existantes du DS** dans TitleBar : ouvrir (`Ctrl+O`), enregistrer (`Ctrl+S`), enregistrer sous (`Ctrl+Alt+S`). `Ctrl+Maj+S` reste réservé à la capture globale, d'où le choix de `Ctrl+Alt+S`. Pas de nouvelle couleur, CSS ou composant DS.
- Dialogues Windows natifs via `rfd` (dépendance Rust téléchargée/compilée), pas de plugin JS filesystem/dialog ni d'accès arbitraire exposé aux chemins. Les commandes d'écriture sont liées à la fenêtre et au chemin choisi par le dialogue ou à son projet accepté.
- Ouverture dans **un nouvel éditeur**, sans remplacement du document courant, ni Quick Access/capture fraîche. La fenêtre cachée reçoit le JSON complet (document, PNG original, sources originales) ; l'abonnement est effectif avant lecture du snapshot `editor_pending`, même contrat que la capture. L'attribution est indépendante de l'historique Quick Access.
- Codec v1 existant, champs préservés sans aplatissement : annotations, matrices, crop, référence source globale et data URLs des sources combinées. À l'ouverture, décodage des originaux et reconstruction du cache Canvas de toutes les sources, puis initialisation d'un nouvel historique. L'historique annuler/rétablir de la session précédente n'est pas sérialisé.
- Une capture est enregistrée à partir des **octets PNG du snapshot Rust détenu par cette fenêtre**, pas d'un réencodage Canvas ni d'une vignette. Les projets déjà ouverts réemploient leur PNG original embarqué. JPEG/WebP restent leurs octets initiaux ; orientation EXIF prise en compte pour la validation des dimensions affichées.
- Versions futures et fichiers corrompus refusés, erreurs et annulations visibles. Un fichier futur existant n'est pas écrasé, y compris via Enregistrer sous. Un projet rejeté par le codec frontend n'est pas accepté comme cible d'enregistrement ; sa cible est mémorisée comme rejetée pour la session. Un projet accepté modifié sur disque depuis son ouverture/dernier enregistrement provoque une erreur plutôt qu'un écrasement silencieux.
- Écriture dans un temporaire du **même dossier**, `sync_all`, remplacement atomique `tempfile::persist`, puis relecture exacte avant succès. Un nom portant une autre extension est refusé, pas renommé silencieusement après la confirmation du dialogue.
- État « modifié » visible. Fermeture TitleBar et fermeture système (Alt+F4/WM_CLOSE) passent par Oui=enregistrer, Non=abandonner, Annuler=rester. Annulation/échec d'enregistrement conserve la fenêtre. Une modification pendant une écriture reste modifiée ; enregistrer un snapshot plus ancien n'autorise pas la fermeture du document plus récent. Fermeture refusée pendant import/écriture.
- Arbitrage prudent : **Quitter depuis le tray refuse tant qu'un éditeur est ouvert**, et demande de fermer les éditeurs puis de recommencer. Cela évite que `app.exit` contourne la protection. Pas d'orchestrateur général d'arrêt. Arrêt forcé du processus/OS/crash : pas de récupération automatique des modifications non enregistrées.

## Ressources et confidentialité

Projet : **96 Mio UTF-8 maximum** (lecture native plafonnée même si le fichier grandit). Chaque source et le canevas : 16384 px par côté / 64 Mpx. Ensemble des originaux : **128 Mpx** ; 256 sources additionnelles ; 10000 annotations ; 1000000 caractères par champ texte. Les dimensions réelles des entêtes PNG/JPEG/WebP sont contrôlées côté Rust **avant le décodage navigateur**, et les dimensions décodées sont recontrôlées. Conteneurs animés APNG/WebP refusés pour ne pas multiplier la mémoire au-delà du budget. Les CRC PNG et le modèle strict sont contrôlés par le codec existant avant affichage. `radius` entier >=1, `blockSize` entier >=2, alignés sur les noyaux.

Le `.pshot` **n'est pas anonymisé** : il conserve volontairement les originaux et permet d'enlever flous/pixelisations. Aucun export image, presse-papiers éditeur, OCR ou autre V2 ajouté. Aucun réseau, autostart, registre, installation ou application native lancé par le sous-agent.

## Vérifications sans bureau

Depuis `app/` :

```sh
npm ci
node scripts/sync-ds.mjs
npm test
npm run build
CARGO_TARGET_DIR='C:/Users/<utilisateur>/Documents/PromptShot/.worktrees/project-v1/app/src-tauri/target' cargo test --manifest-path src-tauri/Cargo.toml
CARGO_TARGET_DIR='C:/Users/<utilisateur>/Documents/PromptShot/.worktrees/project-v1/app/src-tauri/target' cargo build --manifest-path src-tauri/Cargo.toml
python -m py_compile tests/project_harness.py
git diff --check
```

TDD : RED observés sur radius/blockSize et dimensions du canevas, actions UI/projet indépendant absentes, garde de raccordement premier/deuxième lancement et association manquante, limites des sources/textes, sortie tray non protégée, APNG accepté et JPEG EXIF orienté refusé. GREEN ensuite. Tests frontend avec **vrai codec/modèle/historique**, frontières Tauri/Konva/Canvas mockées ; tests Rust réels d'IO sur fichiers synthétiques sous `src-tauri/target/project-tests` (aucun registre/application). Les gardes `nativeProject.test.ts` sont **statiques**, pas une preuve d'intégration Windows.

Résultats réellement obtenus : **403 tests Vitest / 34 fichiers + 13 cas appFlow**, `npm run build` réussi ; **24 tests Rust**, `cargo build` réussi ; compilation Python et `git diff --check` réussis. Le premier build TypeScript a signalé l'import `node:fs` sans types Node dans une garde statique ; remplacement par les imports Vite `?raw` déjà utilisés par le dépôt, sans nouvelle dépendance JS, puis nouvelle passe complète verte. Avertissements préexistants : six vulnérabilités npm (3 modérées, 1 haute, 2 critiques), fonctions Rust `frozen::handles` et `settings::initialize` inutilisées.

## Banc natif parent — prêt, NON exécuté

Dans un créneau bureau exclusif, sur une release reconstruite :

```sh
python tests/project_harness.py --armed --exe 'C:/chemin/vers/promptshot.exe'
```

Contrat : **arrête les instances PromptShot**, utilise seulement des projets et réglages synthétiques sous `tests/out/project-v1`, lance par argv un chemin avec espaces/accents au premier lancement puis dans l'instance existante, déplace réellement une annotation transformée, utilise le dialogue natif Enregistrer sous, relit le fichier sauvegardé et compare originaux/crop/sources/objet, arrête puis rouvre le projet, ouvre un second projet indépendant et vérifie le refus visible d'une version future sans nouvelle capture. Données JPEG/WebP/PNG synthétiques générées par Pillow. Dépendances : celles des bancs capture/quick/editor existants (Pillow, NumPy et Win32 ctypes). Aucun changement des moniteurs, aucun registre ni installation dans ce banc.

Le script n'est **pas qualifié** : seule sa compilation Python a été exécutée ici. Il ne mesure ni pixels exacts ni performances. Il ne simule pas un redémarrage Windows. Les annulations natives, focus des dialogues, annulation Alt+F4, lecture seule/disque plein, rendu WebView2 et réédition de chaque outil restent à qualifier par le parent. Les anciennes fonctions `editor_harness.close_editors` supposent une fermeture sans confirmation : **ne pas les lancer sans adapter le traitement du dialogue Non**, sinon elles peuvent boucler ; le nouveau banc n'appelle pas cette fonction.

## Association Windows — configuration prête, NON active sur l'hôte

`tauri.conf.json` déclare `bundle.fileAssociations` pour `pshot` avec rôle `Editor`, cible NSIS, installation **currentUser**. Pas de manifeste administrateur. `bundle.active` reste `false` pour que les builds courants ne fabriquent pas d'installateur implicitement. Pour préparer explicitement le bundle (commande **non exécutée** ici) :

```sh
npm run tauri -- build --config src-tauri/tauri.bundle.conf.json --bundles nsis
```

Procédure de qualification **réservée au parent après autorisation d'installer/écrire les registres**, de préférence dans une VM Windows jetable / Windows Sandbox déjà disponible :

1. Copier le bundle NSIS et les fichiers SYNTH produits par le banc dans la VM ; ne pas lancer l'installateur sur l'hôte. Installer en utilisateur standard ; aucun choix « runas/admin » ajouté par l'application.
2. Inspecter **dans cette VM seulement** les entrées de classes `.pshot` et la commande `shell\\open\\command` générées par NSIS. Vérifier le quoting séparé de l'exécutable et de `%1`. Le test Rust d'argv ne remplace pas cette vérification de livraison.
3. Double-cliquer dans Explorer `été capture combinée.pshot`, app arrêtée ; vérifier sources/crop/annotations et réédition. Refaire app déjà lancée, puis fichier futur. Vérifier qu'aucun overlay de capture n'apparaît, que le fichier futur est inchangé et que l'erreur est visible.
4. Enregistrer une modification, fermer/redémarrer la VM ou Windows si souhaité, double-cliquer le projet sauvegardé et rééditer. Un redémarrage de processus n'est pas une preuve de redémarrage Windows.
5. Désinstaller dans la VM ; vérifier retrait des associations appartenant à PromptShot et conservation des projets utilisateur. Jeter la VM. Si l'association par défaut est détenue par une autre app, utiliser le sélecteur Windows « Ouvrir avec » ; ne pas contourner `UserChoice`.

Sans ces portes natives, revendiquer seulement **chemins de lancement raccordés + configuration d'association**, jamais « double-clic Windows qualifié ».
