# Lanceur utilisateur local — candidat V3 I03

## Livré

**Lancement isolé et sortie naturelle vérifiés sans capture.** Validation finale utilisateur toujours en attente ; aucune clôture V3, installation ou modification de l'application personnelle.

Double-clic : `C:/Users/<utilisateur>/Documents/PromptShot/app/livraison-v3/Lancer-I03.cmd`.

Fichiers : `livraison-v3/Lancer-I03.cmd`, `livraison-v3/Lancer-I03.ps1`, `livraison-v3/README.md` (instructions françaises). Le CMD appelle Windows PowerShell avec une politique d'exécution limitée à cette invocation ; aucune politique persistante n'est modifiée. Le test réel a exécuté ce même PS1 via PowerShell, pas le double-clic Explorer lui-même.

Candidat inchangé : `tests/out/v3-integrated-03/cargo-target/release/promptshot.exe`, SHA256 **`293a0caa0406309f533adb714387ae89669cc221a8171480d9bff4e2ec3ddfd1`**, contrôlé avant lancement et après sortie. Namespace privé compilé déjà attesté par I03 : `dev.promptshot.qa.v3.integrated03.624456baa4284255a435cb3361a69b16`. Pas de reconstruction ni modification du produit.

## Contrat et faisabilité source

Lecture de GOAL_V3, RAPPORT_V3, V3_INTEGRATION_03, du runner/launch réel de `tests/out/v3-i03-project/campaign`, des gardes de `test_webview_profile.rs` et de `lib.rs`.

- Reprise des seules variables existantes `PROMPTSHOT_TEST_OUT` et `PROMPTSHOT_CONFIG_DIR`. Racine de trace obligatoirement sous l'ancre compilée `app/tests/out`, répertoires réels sans reparse, réservation exclusive des sous-dossiers WebView/diagnostic/historique par le produit. Toutes ces gardes restent intactes.
- Nouvelle feuille datée + GUID à chaque lancement admis : `tests/out/v3-user-launch/sessions/<date-GUID>/`. Sous-dossiers `trace`, `config`, `exports`, `private-temp`. Aucun historique/réglage/profil précédent réutilisé. `TEMP`/`TMP` privés dans le processus enfant.
- Configuration initiale : thème sombre, Quick sans expiration, raccourci QA `Ctrl+Alt+Shift+F24`, lancement au démarrage faux, destination d'export privée explicite. Pas de reconfiguration du raccourci de l'application personnelle.
- Contrôle préalable du mutex `identifier-sim` et de la fenêtre événement `identifier-sic` / `identifier-siw`, conforme au garde existant ; refus si déjà occupé ou indéterminé. Ce précontrôle n'est pas une réservation atomique entre deux lanceurs concurrents : ne pas lancer simultanément deux copies.
- Environnement enfant nettoyé des variables `PROMPTSHOT_*` et `WEBVIEW2_*` héritées, puis seuls les deux overrides privés nécessaires sont ajoutés. Aucun argument de capture, fixture, sender secondaire ou CDP ; aucun runner ancien exécuté.
- Au premier lancement `lib.rs` prépare les vues et le tray, sans capture. L'application démarre donc dans le tray, pas dans une fenêtre forcée. Réglages/Historique se demandent depuis le vrai menu. Ne pas confondre son tooltip « PromptShot » avec l'icône personnelle.

### Limite confidentialité importante

`PROMPTSHOT_TEST_OUT` est nécessaire à l'isolation complète de ce candidat et active inséparablement les diagnostics. `capture.rs:438` publie notamment `diagnostic/capture.png` après une capture volontaire ; `test_diagnostic.rs` publie dans la trace privée. **Pas de capture automatique au démarrage**, mais pas de promesse « aucune copie diagnostique des captures » pendant l'usage. Aucun flag existant inspecté ne sépare ces deux effets. Essai autorisé uniquement sur contenu SYNTH non confidentiel ; usage sur données privées sans copie diagnostique impossible avec cette recette immuable. Garde non contournée, pas de variable inventée. Aucun audit réseau supplémentaire ni garantie zéro réseau.

## Vérification réelle

Preuve décisive : `tests/out/v3-user-launch/completion.json`, commande Python de finalisation exit **0**, même session que le lancement initial. Entrée réelle : `powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File <app>/livraison-v3/Lancer-I03.ps1`.

Session : `tests/out/v3-user-launch/sessions/20261104-005019-fb9daf52508740638218a0108038c8b7/` ; PID candidat **30928**, identité FILETIME **134382234200291252**. `launch.json` et `exit.json` appartiennent au lanceur, les témoins natifs au produit.

| Contrôle | Observation |
|---|---|
| Profil WebView effectif | Témoins COM natifs hub, overlay-0 et quick `ok:true`, UDF réel égal au `trace/webview-data` privé, navigateur PID11416. Pas seulement présence d'un dossier. |
| Historique effectif | `actor-witness/history-root.json`, source `retained_store_root_handle`, racine exacte `trace/history-data/history-v1`, PID30928. |
| Réglages | Fichier privé lu ; démarrage automatique faux et export dans la feuille. Aucune modification de réglage par l'UI pendant le test. |
| Fenêtre accessible | Vrai menu tray → Réglages… ; HWND4394722 visible, titre « PromptShot — Réglages », rectangle [38,17,1620,1200]. Pas de capture d'écran. |
| Relancement occupé | Deuxième invocation du lanceur : exit1, « Une session I03 est deja ouverte… », aucune nouvelle feuille, aucun sender/capture. |
| Quit naturel | Vrai choix « Quitter PromptShot » ; code produit0 écrit dans `exit.json`. Aucun kill. Tous les handles de l'arbre observé avant Quit signalent leur sortie naturelle. |
| Absence résiduelle | `post-exit.json` : aucun PID retenu restant et aucun processus au chemin exact du candidat. Ce n'est pas une preuve Job kernel de descendants tardifs, non utilisé ici. |
| Absence de capture | Aucune commande de capture, pas de CDP ; aucun PNG dans trace, exports vide. Pas d'accès presse-papiers ni lecture de contenu utilisateur. |
| Identité finale | Hash EXE inchangé après sortie. |

Ouverture du menu pendant la vérification : callback `PostMessage` vers le HWND tray possédé, puis choix par vrai clic physique `SendInput`, rectangle courant du menu attesté, hit-test et identité PID/FILETIME vérifiés. Réutilisation du collecteur de menu existant, sans lancement du vieux runner. **Le clic physique sur l'icône Shell elle-même n'est pas requalifié**. Le lanceur humain n'intègre aucun de ces callbacks ni automatisme.

`launcher.log` conserve le warning historique `Failed to unregister class Chrome_WidgetWin_0. Error = 1412` ; sortie0 constatée, pas décrit comme stderr vide.

## Deux incidents de diagnostic conservés

1. `diagnostic1.json` / `verify-diagnostic1.py` : assertion du banc comparant un chemin Win32 étendu `\\?\C:\…` à un chemin ordinaire. Profil natif déjà bon ; aucune panne produit établie.
2. `diagnostic2.json` / `resume.py` : l'inventaire réutilisé ne listait que les fenêtres visibles et manquait le HWND tray caché. Pas de relancement du produit. Finalisation de la même session avec l'énumération complète déjà employée par la campagne : `complete_same_session.py` → `completion.json` PASS, Réglages et Quit réels.

Les essais d'édition atomique de fichiers dans un ancêtre épinglé par le Store ont également été refusés par Windows ; aucun garde produit affaibli. Les diagnostics STOP restent conservés. Pas de nouvelle campagne pixels ni troisième lancement produit.

## Portée et préservation

Seuls le dossier de livraison, les preuves sous `tests/out/v3-user-launch/` et ce rapport sont ajoutés. Sources/EXE, RAPPORT/ETAT/DECISIONS inchangés ; aucun commit/reset/push, installation, registre, association, remplacement ou arrêt d'un processus personnel. Ne pas activer le démarrage automatique dans les Réglages pendant cet essai QA. Aucun runner de preuve ne doit être relancé comme lanceur utilisateur ; seul `Lancer-I03.cmd` est destiné à cet usage. La fenêtre du lanceur attend la sortie, elle ne remplace pas « Quitter PromptShot ».
