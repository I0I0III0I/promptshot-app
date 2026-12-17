# I03 — projet .pshot : sauvegarde, réouverture fidèle, sortie naturelle

## Verdict

**PASS sur I03 figé : vrai Save projet → fichier .pshot réel → vraie réouverture → égalité intégrale du document et de l’original → fermeture des deux éditeurs sauvegardés → Quitter PromptShot, exit naturel 0 et Job vide avant cleanup.**

Aucun rebuild ni changement produit. Aucun export PNG rejoué, aucune campagne globale. La préparation reprend les helpers existants dans une feuille neuve ; les anciennes preuves et recettes restent intactes. Ce rapport complète `V3_I03_EDITOR.md` sans réécrire son échec historique et ne clôt pas V3.

## Identité et périmètre

- Candidat : `app/tests/out/v3-integrated-03/cargo-target/release/promptshot.exe`.
- SHA256 avant/après et analyse finale : `293a0caa0406309f533adb714387ae89669cc221a8171480d9bff4e2ec3ddfd1`.
- Namespace privé vérifié absent avant lancement : `dev.promptshot.qa.v3.integrated03.624456baa4284255a435cb3361a69b16`.
- Un lancement primaire : PID **36156**, FILETIME **134382230524190486**, Job assigné avant resume ; `campaign/checkpoint-01-custody-primary.json`.
- Preuves nouvelles : `app/tests/out/v3-i03-project/` ; recette exécutée : `campaign/`.
- **241/241 fichiers du manifeste produit figé identiques**, **15/15 pins de recette identiques** à la vérification finale.
- Configuration, historique, traces, temporaire et profils WebView privés. Pas d’installation, réseau distant demandé par le banc, registre, association, commit/reset/push ni arrêt de processus personnel. Activité réseau propre WebView non auditée.

## Source et interaction réelle

Source fraîche par le **parcours court SYNTH horizontal à deux vues**, et non réutilisation d’un PNG historique : rectangle physique 640×480, déplacement Tk contrôlé de 240 px, Arrêter, une carte Quick 880×480, Annoter. Les fenêtres SYNTH opaques couvrent les moniteurs avant capture ; comparaison indépendante GDI/oracle avant chaque acquisition. Elles sont masquées après vérification durable de l’original et du canvas chargé ; aucune capture ensuite. Aucun parcours flottantes ou autre campagne lancé.

Édition par le vrai bouton **Retournement horizontal** : document attendu avec transformation `[-1,0,0,1,880,0]`. Les boutons produit sont activés par leurs vrais handlers DOM/React via CDP opt-in puis le backend réel ; ce n’est pas une manipulation directe du modèle. Les dialogues Windows sont exclusivement ceux du primaire possédé, inventoriés Win32/UIA avec identité/Job, contrôles uniques visibles/actifs et gardes WindowFromPoint/DPI. Saisie par clic exact, Ctrl+A, SendInput Unicode et Tab ; pas WM_SETTEXT. Validation unique au bouton natif, aucune confirmation de remplacement autorisée.

## Résultats vérifiés

| Critère | Résultat et preuve |
|---|---|
| Sauvegarde effective | **PASS** : vrai bouton `Enregistrer le projet sous (Ctrl+Alt+S)` → dialogue natif possédé → fichier présent relu ; observer armé avant action confirmant le statut `Projet enregistré : <chemin exact>`. `campaign/PASS-project-save.json` et checkpoints `exact-output-path-project`. |
| Document sur disque | **PASS** : égalité structurelle intégrale avec le document effectivement modifié avant Save, pas seulement dimensions ou nom. Image/page 880×480, transformation horizontale exacte, crop null, annotations vides. `campaign/edited-document.json`. |
| Original encodé | **PASS** : base64 du .pshot décodé strictement, octets identiques à `campaign/editor-original.png`. SHA256 `552aa72073f6b0adc1b63b19183224891538dc50d254d21a6881bc5bd8495bcc`. Original non retourné ; transformation conservée dans le document. |
| Réouverture réelle | **PASS** : vrai bouton `Ouvrir un projet (Ctrl+O)` → dialogue Open possédé → nouveau vrai renderer `editor-2` et statut `Projet ouvert : <chemin exact>`. `campaign/reopen-endpoint.json`, `campaign/reopened-editor.json`, `campaign/PASS-project-reopen.json`. |
| Fidélité document / original réouvert | **PASS** : document actif `editor-2` égal au document avant Save ; assignment JSON intégral égal au fichier relu ; original encodé réouvert strictement identique. Canvas source réellement décodé de l’éditeur comparé sur **1 689 600 octets RGBA**, zéro différence. Probe React en lecture seule, distinct d’un export. |
| Sortie naturelle | **PASS** : vrais boutons Fermer de `editor-2` puis `editor-1`, après sauvegarde ; menu natif réel **Quitter PromptShot** activé depuis le callback tray possédé. HANDLE primaire observé terminé, **exit 0 et Job actif 0 avant cleanup**. `campaign/PASS-natural-quit.json`. |
| Cleanup final | **PASS** : aucune terminaison forcée exécutée, handles processus/Job fermés, fixtures détruites ; vérification indépendante finale : aucun processus du chemin exact du candidat. `campaign/native-result.json`, `final-analysis.json`. |

### Fichier projet réel

- Chemin relatif au dépôt : `app/tests/out/v3-i03-project/campaign/outputs/fresh-files/SYNTH-project-roundtrip.pshot`.
- Chemin absolu : `C:/Users/<utilisateur>/Documents/PromptShot/app/tests/out/v3-i03-project/campaign/outputs/fresh-files/SYNTH-project-roundtrip.pshot`.
- Taille relue : **494 544 octets**.
- SHA256 : **`b8a8f723c01407197ad71444e6a18c990cc9db09a74fe6fd56b6466af8a861f1`**.

## Panne de banc antérieure : prévention ciblée

L’ancienne collision de reçu PNG/.pshot de même stem est conservée dans l’ancien rapport. Ici, noms distincts par opération : `SYNTH-png-not-exported` et `SYNTH-project-roundtrip`. **Avant lancement**, le vrai `dialog_oracle.save` a été exécuté deux fois avec doubles des seules frontières natives et publication exclusive réelle de quatre reçus sur disque (`after-input` / `before-save` pour chaque opération). `double-publication.json` et `double-publication/` prouvent cette composition ; ce preflight n’est pas présenté comme un dialogue natif. Le PNG nommé dans ce preflight n’est ni créé ni exporté. Aucun nouvel outil/framework ni garde générique ajouté.

Aucun échec de la campagne native ni deuxième diagnostic nécessaire.

## Commandes et exits réels

Cwd `C:/Users/<utilisateur>/Documents/PromptShot` ; `<PY>` = `C:/Users/<utilisateur>/AppData/Local/Programs/Python/Python312/python.exe`.

| Commande | Exit |
|---|---|
| `<PY> -B app/tests/out/v3-i03-project/prepare.py` | 0 |
| `<PY> -B app/tests/out/v3-i03-project/campaign/run.py --offline` | 0 |
| `<PY> -B app/tests/out/v3-i03-project/preflight.py` | 0 |
| `<PY> -B app/tests/out/v3-i03-project/campaign/run.py --native` | 0 |
| `<PY> -B app/tests/out/v3-i03-project/analyze.py` | 0 |

Fichiers créés uniquement dans la feuille de preuves ci-dessus et ce rapport. Sources produit, ETAT et DECISIONS non modifiés.

## Réserves

- Réouverture effectuée dans le même primaire, **pas un redémarrage de l’application**, aucune association Windows qualifiée.
- Fidélité démontrée par document/transform intégral, original encodé et canvas source réellement décodé ; **aucun nouvel export PNG ni comparaison raster finale après réouverture**. La preuve PNG antérieure sur le même I03 reste distincte.
- Instrumentation CDP/COM opt-in ; aucune revendication de performance de production, autre DPI/multi-écrans ou qualification globale V3.
- Stderr primaire **115 octets**, non vide : `Failed to unregister class Chrome_WidgetWin_0. Error = 1412` à la fermeture WebView. Exit naturel 0 et Job vide néanmoins observés ; ne pas présenter ce diagnostic comme stderr vide ni comme panic démontrée.
- Mouvement concurrent du curseur observé : curseur non restauré conformément à la garde de non-interférence. Aucune restauration de focus revendiquée.
