# I06 — candidat à validation manuelle, jamais livraison validée

## Décision courante — STOP automatismes natifs, essai utilisateur ciblé

Après les deux arrêts de banc sans défaut produit démontré, arrêter la boucle automatique. Publication de `livraison-v3/Lancer-I06.cmd` et `.ps1` uniquement pour essai manuel utilisateur **SYNTH**, adapté de la recette I05 au hash/namespace exacts I06. Aucun build, source/test/banc modifié, aucune exécution applicative dans cette préparation. README : recette Restaurer la dernière capture → Annoter puis Quitter, avertissement de conservation diagnostique des captures et limites explicites. **Annoter après restauration et Quit naturel restent NON vérifiés**. Les mentions de non-publication ci-dessous décrivent la décision historique avant cette autorisation ; elles ne sont pas un verdict actuel de livraison validée.

Vérifications de préparation (sans lancement) : parseur Windows PowerShell **PASS**, SHA256 relu exact `fc150df5dbf5f3b7dc446513306c521e0d5220c2b098e5c89798242765983ff7`, taille **14 133 760 octets**, identifier du lanceur comparé à `tests/out/v3-integrated-06/tauri-private.json` **identique** ; aucun jeton I05 résiduel dans le nouveau `.ps1`. Lecture des gardes réelles : `PROMPTSHOT_CONFIG_DIR` pour les réglages ; `PROMPTSHOT_TEST_OUT` absolu sous `app/tests/out` pour profils/historique privés neufs. Aucun contournement de garde, aucune preuve de premier lancement du lanceur.

---

# État historique — livraison bloquée après reprise ciblée

## Dernière décision — reprise ciblée autorisée, puis STOP

La décision précédente reste historique ci-dessous. L'orchestrateur a autorisé **une reprise ciblée**, sans rebuild ni correction produit, pour lever les deux pannes de banc identifiées. Nouveau dossier immuable : `tests/out/v3-i06-targeted/` ; anciennes preuves non modifiées.

- `SelectionFeedback.test.tsx` : attente de prose retirée remplacée par des assertions utiles sur l'association label/contrôle, rôle `spinbutton`, dimensions physiques après Maj/Espace et état actif. Gestes et géométrie précédents conservés. Une première mise au point du test a refusé un sélecteur `aria-label` absent ; corrigé vers le vrai `label htmlFor`, sans toucher au produit. Test ciblé **1/1 PASS**, global frontend **1091/1091 PASS, 143 suites, exit 0**, sans lifecycle DS ni build.
- Sélecteurs natifs préflightés sur inventaire authentique exact : `Historique…`, `Restaurer la dernière capture`, `Quitter PromptShot`. La route réellement demandée utilise **Restaurer la dernière capture**, non le bouton Restaurer de l'Historique.
- Une seule reprise native consommée : capture SYNTH 640×480 uniquement pour préparer une entrée privée (tous pixels exacts), fermeture Quick observée vide, puis vrai menu natif **Restaurer la dernière capture** actionné sous garde. Quick relu avec la même carte, dimensions 640×480, `id=1`, métadonnées identiques.
- **STOP nouvelle assertion de banc** : `steps.py:33` exigeait encore un identifiant différent, attente héritée de l'autre route Historique/Restaurer. Les reçus `probe-009.json`, `probe-011.json`, `probe-012.json` prouvent carte présente → vide → même carte restaurée. Cette assertion ne prouve pas un bug produit. Le runner exécuté est conservé tel quel ; aucune nouvelle correction ni campagne après cet arrêt.
- **Annoter après restauration et Quit naturel non atteints**. Les PASS antérieurs Épingler/Fermer/Annoter/Agrandir sur le même hash restent valables dans leur périmètre ; ils ne remplissent pas ces deux gates.
- Cleanup du seul Job possédé : primaire terminé code **1 après arrêt forcé**, Job zéro, fixtures détruites, curseur restauré sous garde, stderr vide. Relecture indépendante : aucun PromptShot restant.
- SHA256 EXE toujours `fc150df5dbf5f3b7dc446513306c521e0d5220c2b098e5c89798242765983ff7`. Relecture des **276 entrées** du manifeste : unique drift **test** `src/capture/SelectionFeedback.test.tsx`, aucune source produit/config/ressource modifiée ; pins du runner intacts. Synthèse : `tests/out/v3-i06-targeted/final-verification.json`.

**Pas de lanceur I06 publié, pas de verdict ESSAYABLE, pas de validation finale.** La condition PASS n'est pas satisfaite. Ordre images fixe et dialogue DS en attente d'une référence utilisateur restent des réserves explicites ; les usages non observés ci-dessous ne sont pas promus.

---

# État historique avant reprise ciblée

## Décision

**BLOQUÉ pour la livraison avec lanceur « PASS ».** Le binaire privé I06 est construit et plusieurs usages corrigés sont effectivement observés sous Windows, mais le lot n'est pas vert : un test global frontend échoue sur une ancienne attente de prose supprimée, et l'unique campagne native s'arrête sur un sélecteur de menu du harnais avant Restaurer → Annoter. Aucun chantier produit ouvert, aucune seconde campagne, aucun correctif produit dans ce lot. Les dix demandes ne sont pas déclarées terminées.

**Pas de `Lancer-I06.cmd/.ps1` publié**, conformément à « préparer lanceur isolé si PASS ». Ne pas lancer directement l'EXE : ses gardes exigent des profils/traces privés neufs. Les lanceurs et EXE antérieurs sont conservés, pas promus comme preuve I06.

## Identité exacte et build

- EXE : `C:/Users/<utilisateur>/Documents/PromptShot/app/tests/out/v3-integrated-06/cargo-target/release/promptshot.exe`.
- SHA256 : **`fc150df5dbf5f3b7dc446513306c521e0d5220c2b098e5c89798242765983ff7`**.
- Taille : **14 133 760 octets**.
- Identifier embarqué : `dev.promptshot.qa.v3.integrated06.169536fe3578497db0cb59ad6501abc8`.
- ProductName : `PromptShot SYNTH V3 Integrated 06`.
- Manifeste : `tests/out/v3-integrated-06/source-before.json`, SHA256 `5abdd0b8835b5790b958fdf9d5f318016f2c505191c8ffc5c5ffeec3123ba35b` ; **276 fichiers** compilés/configuration/ressources recensés, relus sans drift après build et campagne.
- Build normal CLI Tauri release/custom-protocol : **exit 0**, compilation annoncée **3m16s**. Cache I05 copié ordinairement vers target privé, sans hardlinks ; aucun ancien EXE écrasé. Dist frontend et temporaires neufs. Pas de lifecycle `sync-ds`, pas d'installation/registre.

Commande effective depuis `app/` :

```text
node.exe node_modules/@tauri-apps/cli/tauri.js build --no-bundle --ci --verbose --config C:/Users/<utilisateur>/Documents/PromptShot/app/tests/out/v3-integrated-06/tauri-private.json -- --offline --locked
```

Config, commande, logs, manifeste après build et fingerprints Tauri/custom-protocol : `tests/out/v3-integrated-06/`. Le reçu `candidate.json` décrit historiquement la sortie du build (`application_launched=false`), non le lancement suivant ; la campagne possède son propre reçu.

## Vérifications réellement exécutées

Interpréteur natif : `C:/Users/<utilisateur>/AppData/Local/Programs/Python/Python312/python.exe`.

| Contrôle | Résultat réel |
|---|---|
| Vitest global, sans cache, 1–2 workers, timeout 20 s | **1090 PASS / 1 FAIL / 1091 tests**, exit **1**, 143 suites dont 1 en échec |
| Retry ciblé SelectionFeedback, un worker | **0 PASS / 1 FAIL**, exit **1**, même assertion |
| `tsc --noEmit --incremental false` | exit **0** |
| `cargo check --offline --locked` | exit **0** |
| Build Tauri normal offline/locked | exit **0** |
| Préflight exact runner natif `--offline` | exit **0**, imports/interpréteur/hash/syntaxe/oracle/pins |
| Unique runner `--native` | exit **1**, arrêt harnais sur menu, succès partiels ci-dessous |
| Relecture finale sources/EXE/anciens EXE/pins/processus | exit **0**, sans drift ni PromptShot restant |

Les codes des sous-commandes sont conservés séparément dans `tests/out/v3-i06-handoff/*-command.json` ; le wrapper ne transforme pas leur échec en succès. Pas de suite Cargo globale ajoutée : son historique rouge n'est pas un nouveau critère de livraison. Warnings release existants conservés, pas de cargo fix.

### Cause circonscrite de l'échec frontend

`src/capture/SelectionFeedback.test.tsx`, test `Maj constrains a new drag; Espace moves it and release resumes drawing without a jump`, ligne 25 : attend encore `maintenez Maj` et `Espace` dans le texte. La première attente échoue ; les assertions précédentes sur géométrie Maj et déplacement Espace sont franchies. La suppression de prose d'aide AIO est précisément documentée dans `V3_WINDOWS_DS_UNIFORMIZATION.md` ; ce résidu de test n'est donc pas présenté comme une panne native de ces gestes. Retry strict reproduit le même échec. Aucun test supprimé/assoupli, aucune prose réintroduite, aucun fichier produit/test propriétaire corrigé dans ce lot. Rapports JSON global et ciblé + logs bruts conservés.

## Unique campagne native SYNTH — atteint / non atteint

Admission : aucun processus PromptShot trouvé, namespace I06 libre. Primaire possédé PID **8812**, FILETIME **134382846645164818**, démarré suspendu puis assigné au Job avant resume. Réglages, historique et profils WebView neufs, CDP loopback opt-in pour les vrais handlers React. Fixtures Tk SYNTH opaques sur les écrans ; aucune capture de contenu privé. Pas de mesure de performance ni promesse zéro réseau.

**Observé PASS sur ce binaire :**

1. Vrai raccourci privé Windows, tracé physique 640×480, vrai Capturer par handler React/IPC ; PNG diagnostic natif décodé, **tous pixels égaux** à l'oracle SYNTH indépendant.
2. Vrai **Épingler**, image chargée, barre horizontale ; DOM natif : hauteur **40 CSS px**, rayon barre **12 px**, rayon image **8 px**. Aucun contrôle de clic traversant ; style HWND sans `WS_EX_TRANSPARENT`. Vrai **Fermer** par handler React/IPC, HWND effectivement détruit. L'absence du style ne prétend pas prouver un clic physique traversant/non traversant.
3. Vrai **Annoter**, profil/endpoint propriétaire, contrôle PNG actif et **HWND 5901544 visible** ; Quick relu vide après ouverture visible : carte consommée. Budget partagé de 25 s pour l'ouverture initiale.
4. Vrai **Agrandir** par handler React/IPC : `IsZoomed=true`, `IsWindowVisible=true`, DOM éditeur et contrôle PNG encore utilisables. Capture du seul renderer SYNTH conservée et inspectée : contenu, barre d'outils et panneau présents, pas de disparition visible.
5. Retrait des seules fixtures possédées, aucune acquisition supplémentaire ensuite. Croix éditeur, dialogue Windows inventorié, **Non/IDNO=7** strictement identifié pour abandonner le document SYNTH ; fenêtre et dialogue détruits.

**STOP conservé :** ouverture du menu tray possédé réussie, puis demande de libellé exact `Historique` refusée (`ambiguous or absent exact label`). L'inventaire réel conservé annonce **`Historique…`**, ainsi que **`Restaurer la dernière capture`**. C'est une erreur de recette/sélecteur du harnais, pas une preuve de panne du produit. L'objectif Restaurer → Annoter n'a pas été atteint. Aucun clic de remplacement, aucune correction du runner exécuté, aucun relancement pour le masquer.

**Non exécutés :** restauration puis Annoter/carte consommée sur ce chemin, Quit naturel, gestes flèches/crop/images, save/reopen `.pshot`, export PNG utilisateur, essais multi-DPI et comparaison pixel à la maquette. Les résultats source/Canvas/codec des rapports lus restent leurs propres preuves, pas une recette native I06.

### Rendu et bornes de preuve

Captures `campaign/pinned-renderer.png` et `editor-maximized-renderer.png`, via `Page.captureScreenshot` sur renderer possédé : uniquement l'UI et le SYNTH. Inspection visuelle effectuée : barre épinglée horizontale visible, chiffres lisibles, icônes discrètes ; éditeur agrandi rendu sans disparition. La transparence photographiée par CDP n'est pas le bureau derrière la fenêtre. Les dimensions DOM ne prouvent ni pixel-perfect/verre conforme à la maquette, ni gestes physiques. Les divisions/coutures colorées sont le contenu oracle volontaire, pas un défaut de mosaïque produit.

### Nettoyage observé

Après STOP : arrêt du **seul Job possédé**, handle primaire observé terminé, **Job zéro**, code processus **1 après cleanup forcé**. Ce n'est pas une sortie naturelle. Fixtures détruites, curseur restauré sous garde. Relecture indépendante finale : **aucun PromptShot restant**. Stderr primaire vide sur ce run. Pins exécutés et EXE inchangés. Le cleanup n'a touché aucun processus utilisateur.

## Réserves produit à ne pas masquer

- Images manipulables, mais **ordre des images fixe sous toutes les annotations** ; réordonnancement images/annotations demandé **non résolu et réserve non acceptée**. Ne pas annoncer les calques complets.
- Dialogue DS exact **non livré**, référence précise non identifiée. La confirmation native protectrice Oui/Non/Annuler subsiste ; ce n'est pas le dialogue Enregistrer/Ne pas enregistrer/Annuler demandé. Référence de design à fournir/identifier avant changement.
- Flèches à deux types + double courbe, crop aperçu et images manipulables font partie des sources intégrées et des suites unitaires actuelles ; leur qualification native détaillée n'a pas été atteinte ici.
- Isolation SYNTH : les gardes privées peuvent conserver les pixels des captures volontaires dans les diagnostics, en plus de l'historique. Pas de contenu personnel/confidentiel.

## Fichiers du lot et préservation

Créés : `V3_I06_HANDOFF.md`, `tests/out/v3-integrated-06/`, `tests/out/v3-i06-handoff/` (build/checks/scripts/receipts/campagne/captures). Modifié : README livraison, note de non-publication I06. **Aucune source produit, source DS ni test propriétaire modifié**, aucun index Git/commit/push/reset, installation ou registre. Les preuves sous `tests/out/` sont Git-ignorées.

Anciennes identités relues intactes : I03 `293a0caa0406309f533adb714387ae89669cc221a8171480d9bff4e2ec3ddfd1`, I04 `3cbfc8a656a2b954fba29348c66138112697ef4e01a79f1337c6deea443a0da2`, I05 `6698f1ac33e995aaabad38594bb292e0f546c5c9a3aaa4cececfb092ed83b32e`.

Synthèse machine finale : `tests/out/v3-i06-handoff/final-verification.json`. **Lot clos sur preuve partielle ; aucun nouveau cycle automatique.**
