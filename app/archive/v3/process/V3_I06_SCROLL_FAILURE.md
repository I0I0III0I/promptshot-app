# I06 — abandon scroll « Contenu instable ou raccord perdu »

## Verdict borné

**Défaut backend reproduit et corrigé en source : une vue provisoire non confirmée pouvait faire abandonner une séquence disposant encore d'un raccord exact depuis la dernière vue engagée.** RED → GREEN observé avec le vrai Auto/Stitcher/process_sample, puis avec les vrais tick, worker, callback et publication extraits. Aucun seuil de registration modifié ; les rasters de succès sont comparés octet par octet à un oracle SYNTH indépendant.

**L'incident historique utilisateur n'est pas attribué avec certitude à ce défaut.** Son message seul ne distingue pas cette fausse quarantaine d'une vraie absence de raccord. Aucune capture privée ni trace contenant ses captures lue ; aucun essai bureau, lancement, fermeture ou interruption de son application. Pas de nouveau candidat : l'EXE I06 reste inchangé et ne contient pas cette correction.

## Deux hypothèses, décision

1. **Fausse quarantaine après rejet d'une vue provisoire partielle : CONFIRMÉ et corrigé.** Une vue partielle non engagée est rejetée par sa confirmation, mais la vue courante raccorde exactement à la dernière vue sûre. Le statut d'incertitude était néanmoins conservé, et la frontière native détruisait le core.
2. **Vraie absence de raccord : CONFIRMÉ comme refus nécessaire dans les témoins SYNTH, NON attribué à l'utilisateur.** Grand saut sans recouvrement, ou changement de pixels empêchant tout raccord à la dernière vue engagée : même message, annulation immédiate et aucune sortie. Ces témoins ne prouvent ni une vitesse fautive de l'utilisateur, ni un contenu réellement dynamique chez lui.

Pas de troisième piste ni campagne native. Ni remplacement du moteur ni tolérance RGB ajoutée.

## Chemin moteur et cause exacte

### Admission / cadence / files

- `scroll_capture::arm_timer` dort nominalement 100 ms ; Clock admet au plus un travail posté/en cours. Ce n'est pas une cadence garantie des pixels.
- `tick` revalide owner/génération, thread GUI, bail et écran ; `core.due(elapsed)` est déjà contrôlé avant le grab. WORKER est unique, aucun rattrapage de frames accumulées.
- Le GUI acquiert BGRA, puis le worker convertit RGB et appelle réellement `process_sample`. Le timestamp est pris après acquisition. Au retour GUI, le worker est joint avant restitution du core/libération des permis ; identité/bail sont recontrôlés.
- Stop pendant registration exige toujours une acquisition fraîche. Queue stable : 500 ms du premier Stop ; encodage/livraison : budget distinct existant 15 s, plafond global 300 s. Aucun changement ici.

Les anciens défauts admission jitter et budget encode, documentés dans `V3_AUTO_SCROLL_REVUE.md` et corrigés dans `V3_AUTO_SCROLL_P1_FIX.md`, ne sont pas réintroduits. Les tests de ces gardes ont été rejoués, pas seulement relus.

### Reproduction minimale du message exact

Viewport SYNTH 64×160, horloge virtuelle en ms, sens vertical :

| t | Position oracle | État |
|---|---:|---|
| 0, 100 | 0 | Deux vues identiques : amorçage |
| 200 | 20 | Dix dernières lignes blanches : vue provisoire, **zéro mouvement engagé** |
| 300 | 40 | Vue entièrement correcte |
| 350 | — | Stop dans le test corrigé |
| 400 | 40 | Confirmation fraîche correcte |

À t=300, appels au **vrai Stitcher** :

```text
pending->current = Err(NoOverlap)
last_committed->current = Ok(Moved(40))
```

Avant correction, `Auto::sample` prend `pending`, constate son échec de confirmation et appelle `uncertain(now)`. Il vérifie ensuite le raccord indépendant depuis `last`, trouve `Moved(40)` et remplace `pending` par la vue saine, **sans effacer l'incertitude introduite par la vue jetée**. `process_sample` voit `quarantined_now()`, appelle `cancel()` et retourne exactement :

> Contenu instable ou raccord perdu : session abandonnée, aucun résultat publié.

Le callback réel passe ensuite par `fail`, retire le core et interdit toute publication. Ce n'est donc ni un diagnostic déduit du texte UI, ni un test du message seulement : l'échec du vrai callback à t=300 est observé dans `boundary-red/tests.log`.

### Correction minimale

**Seul fichier produit modifié : `src-tauri/src/scroll_auto.rs`.** Dans la branche d'échec non ambigu de confirmation d'un `pending`, ne pas déclarer l'incertitude avant l'évaluation indépendante `last_committed -> current`, déjà exécutée juste après.

- Les pixels de la vue provisoire rejetée ne sont jamais ajoutés au raster.
- Raccord actuel exact/unique disponible : la nouvelle vue reste provisoire ; confirmation suivante encore obligatoire. À t=300, `moves == 0` et `ready == false` dans le témoin minimal ; à t=400, sortie complète exacte.
- Pas de raccord actuel : `uncertain(now)` reste déclenché par le raccord depuis `last`, et la frontière native annule immédiatement comme avant.
- Ambiguïté : refus immédiat inchangé, y compris pour la confirmation provisoire.
- RGB exact, unicité, minimum 25 % de recouvrement, limites raster/mouvements, fraîcheur Stop, watchdog, annulation, génération et publication unique inchangés. `process_sample`, Stitcher, Clock, GDI et Codec sont byte-identiques à la baseline.

Il ne s'agit pas d'autoriser une récupération **après** une quarantaine native : une tentative provisoire jetable ne doit pas devenir une quarantaine si une couverture exacte de tous les pixels engagés est encore prouvée. Aucune interpolation ni sortie de préfixe après perte de raccord.

## Preuves exécutées

Depuis `app/`, preuves neuves seulement : `tests/out/v3-i06-scroll-failure/`. Les runners refusent un dossier déjà existant. Sources baseline gelées avant modification, hashes et commandes conservés dans les reçus.

| Commande | Résultat |
|---|---|
| `python tests/v3-auto-scroll-integration/i06_verify.py red` | compile 0 ; tests **101**, 3 PASS / 4 FAIL sur message exact |
| `python tests/v3-auto-scroll-integration/i06_verify.py red-explained` | compile 0 ; tests **101**, mêmes échecs ; preuve directe `NoOverlap` provisoire / `Moved(40)` depuis engagé |
| `python tests/v3-auto-scroll-integration/i06_verify.py green` | compile 0 ; **7 PASS**, exit 0 |
| `python tests/v3-auto-scroll-integration/i06_boundary.py red` | baseline gelée ; compile 0 ; **20 PASS / 1 FAIL**, exit 101 : callback réel abandonne à 300 |
| `python tests/v3-auto-scroll-integration/i06_boundary.py green` | source corrigée ; compile 0 ; **21 PASS**, exit 0 : 3 grabs, exactement un appel Quick, raster 64×200 exact, tick périmé sans seconde publication |
| `rustc --edition=2021 --test tests/v3-auto-scroll-integration/main.rs -o tests/out/v3-i06-scroll-failure/regression/policy.exe`, puis exe `--nocapture` | **26 PASS**, exit 0 / 0 ; 2 warnings de banc existants |
| `cargo check --offline --locked --manifest-path src-tauri/Cargo.toml` | **exit 0**, vrai check produit ; 12 warnings unused/dead-code conservés, aucune correction hors scope |

Complément final : `python tests/v3-auto-scroll-integration/i06_boundary.py acceptance`, compile 0 et **22 PASS**, exit 0. Assertion supplémentaire sur le vrai callback : perte de raccord après un préfixe déjà correctement engagé → core supprimé, zéro encode et zéro appel Quick.

Ne pas additionner ces suites comme des preuves indépendantes. Les 7/21/22/26 comprennent des témoins de limite, pas uniquement des assertions de fidélité.

Incident d'écriture du rapport : le remplacement atomique initial a retourné « Device or resource busy » alors que le fichier cible était absent. Publication des mêmes octets du temporaire par création Python exclusive, fsync puis relecture exacte réussie ; aucun fichier existant écrasé.

### Scénarios prouvés

- Progression propre variable avec pauses et reprise : positions 0,0,7,19,19,43,76,76, exact RGB final.
- Provisoire partielle → progression propre : témoin minimal ci-dessus ; aucun pixel blanc provisoire engagé.
- Réparation au même offset : provisoire partielle à 20, vue correcte à 20, confirmation à 20 ; exact RGB.
- Séquence verticale SYNTH 320×480 : positions **0,0,17,61,98,98,145,217,241,241,280,280**, queue blanche de 8 lignes aux positions 61 et 217 ; pauses/reprises et variations d'incrément, **tous les pixels finaux exacts**. Baseline abandonne au sample 4 / position 98 ; corrigé va jusqu'au Stop.
- Horizontal avec queue provisoire droite partielle : même exclusion puis raccord exact/confirmation, tous pixels finaux exacts.
- Vrai tick acquis BGRA doublé → vraie conversion RGB → vrai thread de registration → vrai callback → vrai Stop → encode/Quick doublés : RED/GREEN causal, raster exact avant encodage.
- Absence réelle de raccord depuis la vue engagée : message et poison immédiats conservés ; buffers auxiliaires libérés, aucune sortie possible.
- Gardes existantes rejouées : jitter 108/201/208, Stop frais, tail tardive, registration tardive, expiration encode/retour GUI, cancel pendant encode/join/retrigger, nonmonotonicité, capacité, ambiguïté, arrière et unicité.

### Ce qui n'est PAS prouvé / limite maintenue

- **Le contenu et le mécanisme de l'incident utilisateur restent inconnus.** Pas de conclusion sur sa vitesse, sa sélection ou son application.
- Aucun timer Windows/GDI/Tauri/Quick physique exécuté. Le banc boundary extrait les fonctions produit et fait réellement tourner les threads, mais double horloge, acquisition, screen, dispatch, événements, codec et Quick. Aucun résultat de performance native revendiqué.
- Pas de reconstruction ni essai de l'EXE corrigé ; pas de validation de défilement dans l'application réelle, de focus, d'occlusion, de sticky headers, de curseur, de sous-pixels ou multi-DPI.
- **Limite déjà connue conservée : deux queues partielles identiques peuvent se confirmer et donner un raster différent de l'oracle logique.** Les témoins `identical_partial_tail_known_limit_not_claimed_fixed`, celui du boundary et celui du corpus original restent verts parce qu'ils affirment une divergence, non une fidélité. Cette correction n'aggrave ni ne résout cette limite ; elle n'autorise aucune promesse de fidélité universelle.
- Une frame courante sans raccord reste refusée même si une frame ultérieure pourrait devenir saine. Pas de relâchement de l'abandon natif global ni de nouvelle fenêtre de grâce.

## Préservation / fichiers

`preservation.json` compare les **six sources backend baseline aux hashes du manifeste de build I06** : toutes correspondent. Après correction, cinq restent identiques ; seul Auto diffère. L'EXE relu conserve le SHA256 attendu :

`fc150df5dbf5f3b7dc446513306c521e0d5220c2b098e5c89798242765983ff7`.

Modifié : `src-tauri/src/scroll_auto.rs` uniquement en produit.

Créés :
- `tests/v3-auto-scroll-integration/i06_failure.rs.in`
- `tests/v3-auto-scroll-integration/i06_verify.py`
- `tests/v3-auto-scroll-integration/i06_boundary.py`
- `V3_I06_SCROLL_FAILURE.md`
- preuves neuves `tests/out/v3-i06-scroll-failure/` (Git-ignorées).

Aucun frontend, `lib.rs` partagé, HUD, pinned, staging/index Git, ancien candidat ou anciennes preuves modifiés. Pas d'installation, build release, reset, commit, capture privée ou processus utilisateur touché. Leçon de distinction « provisoire rejetée / couverture engagée perdue » ajoutée à la skill locale d'acquisition, hors dépôt.

## Décision de sortie

**Correction source vérifiée pour un mécanisme réel de faux abandon compatible avec le symptôme, pas réparation utilisateur native déclarée.** Garder les vrais refus d'intégrité. Si un nouvel essai est autorisé par l'orchestrateur, il doit porter sur un nouveau candidat identifié avec cette correction et une cible SYNTH isolée ; aucun essai natif n'a été lancé ici.
