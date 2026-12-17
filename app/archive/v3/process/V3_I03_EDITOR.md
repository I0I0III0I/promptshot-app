# I03 — handoff capture défilante → éditeur / original / PNG / projet

## Verdict borné

**PASS : capture horizontale SYNTH à deux vues déplacées → une carte Quick → Annoter → original natif exact → modification réelle par retournement horizontal → export PNG réel de l’éditeur exact.**

**Projet .pshot / réouverture : NON VÉRIFIÉS.** Le dialogue d’enregistrement projet a été ouvert et son chemin privé saisi, mais le banc a échoué avant le clic Enregistrer sur une collision de nom de reçu diagnostic. Aucun .pshot créé. Pas de rejeu des critères acquis ; aucune clôture V3.

## Candidat et isolation

- EXE figé : `app/tests/out/v3-integrated-03/cargo-target/release/promptshot.exe`.
- SHA256 avant/après : `293a0caa0406309f533adb714387ae89669cc221a8171480d9bff4e2ec3ddfd1`.
- Singleton privé contrôlé : `dev.promptshot.qa.v3.integrated03.624456baa4284255a435cb3361a69b16` ; namespace absent avant lancement.
- Un seul lancement produit effectif : primaire PID **31816**, FILETIME **134382227388147679** ; création suspendue, Job assigné avant resume. La première invocation `campaign/` s’est arrêtée avant lancement ; ne pas la compter comme une campagne UI.
- Preuves nouvelles uniquement dans `app/tests/out/v3-i03-editor/`, recette effective `campaign02/`. Sources produit / anciens runners et preuves / ETAT / DECISIONS inchangés. Aucun rebuild, installation, registre, commit, reset, push ni arrêt d’un processus personnel.
- Vérification finale : **241/241 fichiers du manifeste produit figé identiques**, **15/15 pins de la recette effective identiques** ; aucun processus de cet EXE exact restant.
- Config, historique, profils WebView, trace, temporaire et destinations privés. Témoin history-root exact, témoins COM et endpoint CDP loopback/HANDLE/Job conservés. Pas de flottante créée ni parcours flottantes rejoué. Pas de réseau distant sollicité par le banc ; activité propre WebView non auditée.

## Résultats réels

| Critère | Verdict / preuve |
|---|---|
| Source physique synthétique | **PASS** : écran observé 1920×1200, DPR 1.5 ; fenêtres Tk opaques plein écran, PID/géométrie contrôlés avant capture. Rectangle physique 640×480 à [80,80], chaque vue comparée au GDI indépendant avant acquisition, zéro pixel différent. |
| Horizontal, deux vues puis Arrêter | **PASS** : offsets 0 puis 240 par déplacement réel du canvas Tk, seconde acquisition et Arrêter actif ; `stop-eligible.json`, `PASS-scroll-quick.json`. Déplacement contrôlé de la cible, pas qualification molette/trackpad. |
| Quick → Annoter | **PASS** : une carte capture_id 1, sélection de l’unique témoin éditeur préchauffé exact `editor-1`, bouton Annoter réel ; `editor-selected.json`, `editor-endpoint.json`, `editor-ready.json`. |
| Attente éditeur corrigée | **PASS** : prédicat sur label exact + bouton actif `aria-label="Enregistrer en PNG"`, pas `body.innerText`. Test hors UI sur DOM authentique conservé de la précédente campagne, plus refus du bouton disabled. |
| Original immuable | **PASS** : `project_original` appelé dans le vrai renderer, base64 brut validé, décodage PNG **880×480**, oracle strict **1 689 600 octets RGBA**, zéro différent. `PASS-original.json`, `editor-original.png`. |
| Image effectivement décodée dans l’éditeur | **PASS diagnostic** : son canvas source actif lu via probe React en lecture seule, même oracle RGBA complet ; identité `editor-1` et assignment 1. `editor-decoded.json`. Ce probe n’est pas un export. |
| Édition simple | **PASS** : vrai bouton `Retournement horizontal`, transformation réelle `[-1,0,0,1,880,0]` ; `edited-document.json`. Aucun appel direct de mutation du modèle. |
| PNG réel éditeur | **PASS** : vrai bouton icon-only `Enregistrer en PNG` → compositor React `exportRaster` → IPC `editor_export` → dialogue Windows réel → fichier relu. **880×480, 1 689 600 octets RGBA comparés à l’oracle horizontal inversé, zéro différent**. CRC de tous les chunks PNG valides ; uniquement IHDR/IDAT/IEND. `PASS-editor-png.json`, statut retourné exact `PNG enregistré : <destination privée>`, sorties/dialogues et observer conservés. Aucun export Quick utilisé. |
| Différence original / rendu | **PASS** : PNG éditeur inversé horizontalement, original non inversé et encodé distinct ; chacun comparé séparément à son oracle indépendant, aucune tolérance/masque/crop. |
| Enregistrement projet | **NON VÉRIFIÉ** : vrai bouton `Enregistrer le projet sous (Ctrl+Alt+S)`, dialogue réel et saisie privée atteints ; erreur du banc avant le clic Save. Fichier absent à la lecture finale. |
| Réouverture / égalité projet | **NON VÉRIFIÉ**, non exécuté après cet arrêt ; ni l’égalité du document projet ni sa réouverture ne sont revendiquées. |
| Quit naturel | **NON VÉRIFIÉ**, non tenté : document modifié sans sauvegarde projet démontrée, dialogue Save encore ouvert ; aucune confirmation d’abandon supposée. |

### Fichiers pixels

- Original : `campaign02/editor-original.png`, SHA256 `552aa72073f6b0adc1b63b19183224891538dc50d254d21a6881bc5bd8495bcc`.
- Export éditeur : `campaign02/outputs/fresh-files/SYNTH-editor.png`, SHA256 `33aa99e7922891e18a9c7efb719430b01f44f24c0aec97d0b8774f1aacc744ea`.
- Projet attendu, **absent** : `campaign02/outputs/fresh-files/SYNTH-editor.pshot`.

## Interaction et protections

Raccourci et glisser de sélection par SendInput physique avec gardes HWND/foreground ; Acquérir, Arrêter, Annoter, retournement et export/projet par les vrais handlers DOM/React via CDP, puis IPC/backend réels. Les appels diagnostic originaux/canvas sont explicitement distincts des actions UI.

Les fenêtres SYNTH ont été masquées uniquement après preuve durable de la capture et du canvas source exact, avec contrôle de leurs PID/incarnation ; visibilité masquée relue. Aucun nouveau raccourci/capture après cette frontière. Les dialogues sont exclusivement ceux du primaire possédé. Inventaires Win32 + UIA, unicité filename/Save, contrôles visibles/actifs et identité sont conservés. Saisie par clic physique exact dans l’Edit puis Ctrl+A, SendInput Unicode et Tab ; aucun WM_SETTEXT. WindowFromPoint exact et DPI vérifiés, reçus durables avant input/clic/typing. Save PNG envoyé une seule fois au bouton réel, aucune confirmation de remplacement autorisée. Le chemin effectivement retourné est prouvé par l’observer armé avant action, pas seulement par le texte de l’Edit.

## Erreurs conservées et attribution

1. **Prélaunch — PANNE BANC.** `campaign/` : le nouvel adaptateur avait omis `singleton-attestation.json`, prérequis de `namespace_guard`. Exit 1, `campaign_started` absent, aucune fixture/processus/Job produit créé. Cette tentative est conservée intacte. Une copie neuve `campaign02/` ajoute ce reçu ; garde namespace réellement exécutée hors UI avant lancement, exit 0.
2. **Projet — PANNE BANC, pas bug produit démontré.** `STOP-project-save.json` : `FileExistsError(17, 'File exists')` dans `dialog_oracle.save` à l’ouverture exclusive de `SYNTH-editor-after-input.json`. Le PNG et le .pshot avaient le même stem `SYNTH-editor` ; le reçu PNG existait déjà. L’exception intervient après saisie Unicode projet mais avant validation/clic Save : **aucune preuve d’appel du writer projet ni de refus d’atomic_write**. Les enfants du dialogue encore ouvert, inventaires UIA/Win32, statut renderer et premier échec sont conservés avant cleanup. Aucun runner exécuté n’a été corrigé après coup, aucun troisième lancement.

Limite du preflight : il avait bien exercé le vrai ancien DOM et les imports/syntaxes mais pas la composition des noms de reçus PNG/projet. Pour une future tranche **projet uniquement**, utiliser des stems distincts ou des reçus namespacés par type d’opération et tester cette publication double hors UI. Cela ne vaut ni correction exécutée ni réouverture acquise ici.

## Cleanup et commandes

Repli explicite : TerminateJobObject du seul Job possédé, attente du HANDLE original, exit primaire forcé **1**, **job_zero=true**, handles processus/Job fermés et fixtures détruites. Vérification indépendante finale : aucun processus du chemin EXE candidat. Stderr primaire **0 octet**. Mouvement concurrent du curseur observé : **curseur non restauré**, conformément à la garde de non-interférence ; ne pas annoncer une restauration du focus.

Cwd `C:/Users/<utilisateur>/Documents/PromptShot`, `<PY>` = `C:/Users/<utilisateur>/AppData/Local/Programs/Python/Python312/python.exe`.

| Commande | Exit réel |
|---|---|
| `<PY> -B app/tests/out/v3-i03-editor/prepare.py` | 0 |
| `<PY> -B app/tests/out/v3-i03-editor/campaign/run.py --offline` | 0 |
| `<PY> -B app/tests/out/v3-i03-editor/campaign/run.py --native` | **1 avant lancement** |
| `<PY> -B app/tests/out/v3-i03-editor/prepare02.py` | 0 |
| `<PY> -B app/tests/out/v3-i03-editor/campaign02/run.py --offline` | 0 |
| Import `campaign02/base.py`, appel réel `M.namespace_guard()` | 0, `namespace-preflight.txt` |
| `<PY> -B app/tests/out/v3-i03-editor/campaign02/run.py --native` | **1**, succès partiels ci-dessus et arrêt projet conservé |
| `<PY> -B app/tests/out/v3-i03-editor/analyze.py` | **0**, `analysis-command.txt`, `final-analysis.json` |

**Restent uniquement sur cette tranche : sauvegarde .pshot effective, réouverture avec égalité modèle/original, Quit naturel après résolution réelle du travail modifié.** Les capacités capture→éditeur/original/export PNG sont désormais démontrées sur I03 figé ; pas de qualification globale, multi-écrans ou autres DPI induite.
