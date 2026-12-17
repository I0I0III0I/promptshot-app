# I03 — campagne courte indépendante de finition

## Résultat

**PASS : capture acquise annulée → nouvelle capture horizontale à deux vues réellement déplacées → Arrêter → une seule carte Quick et export PNG exact. PASS également : flottante de cette même source à taille 50, image de surface positive, clic physique traversant, récupération puis fermeture par le vrai menu tray.**

**Annoter ouvre bien `editor-1`, décode 880×480 et affiche l’éditeur. Original/export éditeur/projet/réouverture restent NON VÉRIFIÉS.** Le runner s’arrête sur une mauvaise attente du banc : il cherche le texte `Enregistrer en PNG` dans `body.innerText`, alors que ce bouton est icon-only et ne porte ce libellé qu’en `aria-label`. La campagne continue sur le parcours flottante indépendant, sans nouvelle tentative Annoter ni modification produit. Exit global **1**, conservé ; pas de clôture V3.

## Identité / portée

- Candidat inchangé : `app/tests/out/v3-integrated-03/cargo-target/release/promptshot.exe`.
- SHA256 avant/après : **`293a0caa0406309f533adb714387ae89669cc221a8171480d9bff4e2ec3ddfd1`**.
- Singleton privé : `dev.promptshot.qa.v3.integrated03.624456baa4284255a435cb3361a69b16`, identité/namespace contrôlés avant lancement.
- Un seul primaire, **PID 33812**, FILETIME **`134382222779739117`**, créé suspendu puis assigné au Job possédé avant resume.
- Preuves exclusivement neuves : **`app/tests/out/v3-i03-finish/`**, campagne sous `campaign/`. Ce n’est pas une session03 rejouant les campagnes antérieures.
- Topologie observée : un écran 1920×1200, DPR 1.5 ; sélection `overlay-0`, source physique 640×480 à [80,80]. SYNTH opaque plein écran, HWND/PID/géométrie contrôlés avant raccourci ; tous les pixels de chaque vue relus par GDI indépendant avant acquisition. Aucun contenu privé persisté.
- Config, historique, profils, trace, temp et exports privés ; timeout Quick désactivé. Aucune source produit éditée, aucun build/reconstruction, installation/registre, arrêt de processus utilisateur, commit/reset/push, ETAT/DECISIONS.

## Preuves fonctionnelles

| Critère | Résultat réel / preuve |
|---|---|
| Première capture acquise puis Annuler | **PASS** : `PASS-cancel.json`, `cancel-no-card.json` : première vue physique, vrai handler Annuler, terminal corrélé, Quick vide avant/après, pas de capture-done, HUD caché. Pas d’audit indépendant du Store pour le cancel. |
| Nouvelle capture après cancel | **PASS**, même primaire, HUD de nouveau visible, horizontal. |
| Deux vues et déplacement avant Arrêter | **PASS** : vues aux offsets physiques 0 puis 240 ; déplacement du canvas Tk possédé, pas d’injection d’offset/pixels dans le produit. `stop-eligible-moved.json` retient Arrêter actif après seconde acquisition. |
| Stop, carte et terminal uniques | **PASS** : `single-terminal-card.json`, `PASS-retrigger-stop.json` : un capture-done, une carte et deux terminaux scroll-ended au total (cancel puis stop). |
| Quick → Enregistrer → PNG | **PASS** : vrai bouton React/IPC `quick_save`, fichier privé relu indépendamment : **880×480, 1 689 600 octets RGBA comparés, zéro différent**, alpha 255 inclus, sans crop/tolérance/masque. SHA256 **`552aa72073f6b0adc1b63b19183224891538dc50d254d21a6881bc5bd8495bcc`**. |
| Annoter / sélection exacte | **Ouverture prouvée**, gate global conservé UNRESOLVED. `editor-selected.json`, `editor-endpoint.json`, `probe-159.json`, phases et `diagnostic/editor_open.json` : label exact `editor-1`, capture_id 1, décodage 880×480, ready corrélé, show.returned positif, HWND éditeur visible avant cleanup. Aucune alerte dans le DOM. |
| Original éditeur | **NON VÉRIFIÉ** : l’appel `project_original` est après l’attente erronée, donc jamais exécuté. Contrat réel lu : base64 brut, pas data URL ; adaptation préparée, mais ne constitue pas une preuve native. |
| Export éditeur / projet / réouverture | **NON VÉRIFIÉS** : aucun dialogue Save/Open ni sortie éditeur créé. Le PNG exact ci-dessus est exclusivement l’export Quick. |
| Flottante de la même source | **PASS borné** : épinglée depuis l’unique Quick avant Annoter, `pinned-1`, image décodée 880×480, taille effective 50 ; rectangle image CSS positif **320×68.32292175292969**, HWND positif. `floating-positive-50.json`. Ce n’est pas une preuve screenshot/pixel de la flottante entière ni d’absence de clipping. |
| Lock / traversée physique | **PASS** : réel handler verrouillage ; deux `SendInput` physiques au centre image puis contrôle lock atteignent le HWND SYNTH possédé sous la flottante et incrémentent le compteur **0→2**. Garde WindowFromPoint/PID et style conservés. `physical-through.json`. |
| Récupération / interception | **PASS** : vraie entrée native « Déverrouiller toutes les flottantes », checked=false, WindowFromPoint revient sur la flottante ; clic physique image intercepté, compteur reste 2. `recovery-intercepts.json`. |
| Fermeture tray | **PASS** : vraie entrée native « Fermer toutes les flottantes », destruction HWND relue. `PASS-floating-independent.json`. |

### Méthodes et limites d’interaction

Raccourci et glisser de sélection : SendInput physique, gardes foreground/HWND. Acquérir, Arrêter, Annuler, Enregistrer, Épingler, Annoter, taille et lock : vrais handlers React via CDP puis IPC/backend réels. Déplacement cible par canvas Tk sur thread GUI ; ni molette ni trackpad qualifiés.

Menu tray ouvert par **PostMessage au callback 6002/WM_RBUTTONUP du HWND `tray_icon_app` possédé**, comme N01 ; **pas un clic réel sur l’icône Shell**. Choix ensuite par **clic physique SendInput au centre du vrai GetMenuItemRect**, après identité PID/FILETIME/HMENU, libellé exact, enabled et WindowFromPoint. Les deux méthodes sont séparées dans les reçus.

Collecteur corrigé copié byte-for-byte ; labels éditeur sélectionnés exactement, gardes HANDLE/Job/UDF COM/socket loopback/fraîcheur maintenues. Le négatif produit `pinned-1` est conservé **UNSUPPORTED_NOT_ATTESTED**, jamais rendu positif. **Isolation COM flottante non attestée** ; ne pas annoncer tous les profils isolés. Pas de couverture siblings multi-écrans.

## Obstacle Annoter : classification, pas régression produit

`STOP-annotate-original.json` conserve le timeout original. L’analyse hors UI des dernières observations authentiques prouve que le contrôle PNG était présent et actif sous `aria-label`, absent de `body.innerText`. `final-analysis.json` recoupe label exact, capture, dimensions décodées et phases show/ready avec le HWND visible. **PANNE BANC**, pas un timeout de création d’éditeur démontré. Aucun runner exécuté réécrit, aucun second lancement pour masquer cet échec ; passage au parcours flottante prévu. L’analyse ne transforme pas les appels original/export non atteints en PASS.

## Mesures / cleanup

Working set total de l’arbre possédé, compte vérifié égal au Job : **481.6015625 MiB / 8 processus au début**, **891.22265625 MiB / 14 processus en fin**. Private commit conservé séparément dans les JSON. La fin inclut un éditeur modifié encore ouvert : **pas de preuve de récupération mémoire**, aucun seuil production/FPS revendiqué. CDP et polling actifs.

**Quit naturel non tenté** : l’éditeur restait modifié et la résolution de son garde de sauvegarde n’était pas qualifiée dans ce banc court. Repli déclaré : TerminateJobObject sur le seul Job possédé, attente du HANDLE original, exit primaire forcé **1**, **job_zero=true**, fermeture handles processus/Job et destruction fixtures. Vérification indépendante : **aucun processus de cet EXE exact restant**. Stderr primaire **0 octet**. Curseur restauré seulement après égalité avec le dernier point possédé et sans mouvement concurrent observé ; les choix menu ont leur propre vérification/restauration conditionnelle. Focus initial non qualifié.

## Commandes / vérification finale

Cwd `C:/Users/<utilisateur>/Documents/PromptShot`, `<PY>` = `C:/Users/<utilisateur>/AppData/Local/Programs/Python/Python312/python.exe`.

| Commande | Exit |
|---|---|
| `"<PY>" -B app/tests/out/v3-i03-finish/prepare.py` | **0** |
| `"<PY>" -B app/tests/out/v3-i03-finish/preflight.py` | **0** : exacte fonction truth appelée deux fois, publications uniques ; exacte fonction retrigger exécutée avec frontières UI/OS doublées, stop refusé avant deux vues déplacées. |
| `"<PY>" -B app/tests/out/v3-i03-finish/campaign/run.py --offline` | **0**, imports Python312/Pillow/NumPy/Tk/psutil et syntaxe Node, pins finaux. Premier offline également 0, ses reçus conservés `initial-*` avant ajustement prélaunch du lift SYNTH. |
| `"<PY>" -B app/tests/out/v3-i03-finish/campaign/run.py --native` | **1**, `campaign/command-output.txt`, résultats partiels et cleanup durables. |
| `"<PY>" -B app/tests/out/v3-i03-finish/analyze.py` | **0**, `analysis-command.txt`, `final-analysis.json`. |

Analyse indépendante : **241/241 fichiers produit figés identiques**, pins exécutés stables, SHA256 EXE stable, PNG strictement exact, absence processus candidat. Anciens bancs/preuves non réécrits. Pas de réseau distant sollicité par le banc ; trafic interne éventuel WebView non audité. Restent : original et export éditeur/projet/réouverture, Quit naturel, capture pendant worker, autres topologies/DPI, validation finale utilisateur. Aucune clôture globale V3 induite.
