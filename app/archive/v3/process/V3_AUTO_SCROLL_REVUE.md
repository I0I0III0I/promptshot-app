# V3 — revue indépendante ciblée du défilement automatique

## Verdict

**Deux défauts concrets à corriger avant de promouvoir un candidat pour la prochaine preuve native SYNTH : admission temporelle incohérente, puis échéance d'arrêt absorbant l'encodage.** La chaîne protège raisonnablement l'absence de publication après annulation/expiration/quarantaine détectée ; elle peut cependant abandonner des acquisitions parfaitement saines et des résultats correctement encodés. Aucun défaut démontré de double publication ni de mutation des pixels par l'encodeur.

La limite des queues partielles identiques reste **avérée**, y compris via `process_sample` produit avec un arrêt suivi d'une acquisition fraîche. Elle interdit une promesse de fidélité universelle, pas une preuve native bornée sur cible SYNTH connue. Ne pas confondre une image temporairement blanche réellement présente dans la cible avec des pixels perdus/inventés par l'assemblage.

Revue en lecture seule du produit. Seules écritures : ce rapport et `tests/out/v3-auto-scroll-review/`. Aucun UI, bureau, build/rebuild produit, installation, commit/reset/push ; ni ETAT/DECISIONS ni éditeur modifiés. Les compilations exécutées sont exclusivement des bancs Rust hors UI.

## Identité et preuves fraîches

- Rapports intégration/spike, sources Auto/Clock/Capture/Stitcher/Codec/HUD et reçu `final3` lus.
- Tous les fichiers du tableau SHA-256 de `final3/receipt.json` correspondent aux sources présentes. Comparaison automatisée et sources inchangées après le premier lot : `tests/out/v3-auto-scroll-review/receipt.json`. Les hashes du stitcher et du codec sont ajoutés à ce reçu.
- Le cargo check, tsc et Vitest de `final3` sont des **preuves historiques consultées**, pas de nouvelles exécutions revendiquées ici.

| Exécution nouvelle | Résultat | Preuve dans `tests/out/v3-auto-scroll-review/` |
|---|---|---|
| Corpus original Auto/Stitcher, compilé contre les sources présentes | 26 tests passent, incluant le témoin volontaire de raster faux | `policy-compile.log`, `policy.log` |
| Banc boundary original relocalisé sans modifier son fichier source ni ses anciennes preuves | 17 tests passent, dont les 6 Clock | `boundary-replay.log`, `native-boundary.json` |
| Banc final de revue : vrai Auto/Clock/Stitcher + fonction `process_sample` extraite exactement | **10 passent, 1 échoue**, exit 101 : exigence de non-abandon face au jitter | `scheduling-final-red.log` |
| Même banc, en excluant explicitement cette exigence rouge | 10 observations/contrôles passent, 1 filtré ; ce n'est PAS une réparation | `scheduling-final-observations.log` |
| Vrai `encode_delivery` produit, Rust non optimisé et PNG rlib debug déjà disponible | PNG/vignette valides, mesures ci-dessous | `codec.log` |
| Vrai codec + vrai Clock, échéance d'arrêt appliquée au résultat | résultat valide en **2641 ms**, Clock le refuse à 500 ms | `codec-deadline.log` |

Ne pas additionner ces suites comme preuves indépendantes. Le RED est attendu et conservé ; le runner Python peut finir à 0 tout en enregistrant ce sous-processus à 101. Les reçus contiennent les commandes et leurs codes. `followup-receipt.json` lie le banc final et les exécutions complémentaires. Rejeu ciblé : depuis `app/`, `python tests/out/v3-auto-scroll-review/followup.py` (réécrit seulement les sorties de revue). Le premier `review.py` constitue le lot initial ; il régénère la version initiale de `scheduling.rs`, donc ne pas l'exécuter pour conserver l'ajout final sur queue partielle.

## 1. P1 — un tick nominal sain peut tuer la session par « sample not due »

**Localisation :** `scroll_capture.rs:191–210, 308–352, 393` ; `scroll_auto.rs:96–100`.

Le timer dort 100 ms entre réveils et Clock n'admet qu'un travail en vol. C'est une cadence des **posts**, pas une borne minimale entre les fins d'acquisition. `tick` date les pixels à `elapsed(s)` après `grab`. Auto exige ensuite `now >= previous + 100`. Ni Clock ni `tick` ne consultent `core.due()` avant le grab ou avant le passage à `process_sample`.

Reproduction déterministe au seam réel, sans charge ni panne d'OS :

1. Posts timer à t=100 puis t=200.
2. Première livraison GUI/GDI à t=108 ; worker fini et permis relâché avant t=200.
3. Livraison suivante à t=201 : moins de délai GUI/GDI, mais seulement 93 ms depuis la précédente.
4. Deux buffers RGB identiques et valides. `process_sample(108)` réussit ; `process_sample(201)` renvoie exactement **`sample not due`**.
5. Le callback produit traite toute erreur comme `fail`, retire le core, annule Clock et interdit toute publication.

Le contrôle 108→208 réussit. Le défaut ne requiert ni animation ni grand saut. Le test exécute exactement `process_sample` et les fichiers produit ; il **ne prétend pas avoir exécuté le timer, GDI ou `tick` dans Tauri**. L'existence de l'ordonnancement autorisé et l'absence de garde sont établies par lecture de `tick` ; sa fréquence réelle sur Windows reste inconnue.

**Correction minimale proposée, non appliquée :** après validation génération/deadline et avant acquisition/prise de WORKER, vérifier `s.core.as_ref().is_some_and(|c| c.due(elapsed(s)))`. Si trop tôt : relâcher seulement le pending de ce Clock et retourner, sans acquisition ni erreur, en conservant le core et l'intention Stop. Ne pas avaler les autres erreurs du moteur. Variante ultérieure : exposer un prochain instant admissible au timer pour éviter de perdre une période complète ; pas nécessaire pour réparer la sûreté.

Le test de non-abandon actuellement rouge est un témoin au seam sans cette garde, pas un test d'acceptation final de la correction. Ajouter ensuite un test exécutant le vrai `tick` avec frontières doublées : à 201 aucun grab/sample/erreur, à la prochaine échéance admissible une seule acquisition fraîche ; couvrir aussi Stop pendant ce saut. Ne pas « réparer » en faisant accepter des timestamps arbitraires par Auto ou en supprimant le contrôle des horloges non monotones.

## 2. P1 — les 500 ms de stabilisation deviennent une limite d'encodage irréaliste pour des tailles admises

**Localisation :** `scroll_clock.rs:18–26` ; `scroll_capture.rs:435–437, 451, 486–506` ; `scroll_codec.rs:30–83`.

`stop(now)` réduit définitivement la même deadline à `now + 500`. Cette deadline est encore exigée **après** `finish`, PNG complet, conversion BGRA et vignette, au retour GUI. Le temps de stabilisation, les files GUI, la registration et l'encodage partagent donc les 500 ms. C'est documenté dans l'intégration, mais un refus honnête ne rend pas cette politique utilisable.

Mesures réelles bornées sur raster gradient statique synthétique, très compressible et dans les limites produit :

| Raster | `encode_delivery` seul | PNG / vignette |
|---|---:|---:|
| 640×640 | 238 ms | 2760 / 1608 octets |
| 1920×4280 | 3610 ms | 36907 / 1549 octets |
| 2048×8192 | 10381 ms | 74172 / 1285 octets |

Un second essai 1920×4280, avec **le vrai Clock** armé à stop=0, produit deux PNG valides en 2641 ms puis vérifie effectivement `!clock.valid(elapsed)`. Même en donnant zéro milliseconde à la stabilisation et au dispatch, cet encodage dépasse déjà le budget. Il ne s'agit pas de dépasser 8 Mio : le PNG complet fait 36907 octets.

**Qualification de ces chiffres :** banc rustc non optimisé, lié à une PNG rlib debug déjà présente ; chemin exact dans le reçu. Ce n'est ni le candidat Tauri release ni une mesure native stop→Quick. Les variations 3610/2641 ms interdisent une prédiction fine ; elles n'annulent pas le refus constaté. Ne pas extrapoler une limite universelle à partir de cette mesure.

**Correction proposée, non appliquée :** distinguer deux phases et leurs gardes :

- acquisition d'une queue fraîche/stable dans les 500 ms du premier Stop, non prolongeables ; aucun passage en phase encodage si déjà expirée ;
- une fois cette queue admise dans les temps, arrêter les acquisitions et utiliser un budget d'encodage/livraison explicite, borné, à calibrer sur le candidat, sans dépasser la durée globale autorisée ;
- conserver annulation/génération/quarantaine et contrôle final après encodage. Ne jamais remettre à zéro une expiration sticky déjà acquise. La transition de phase et le watchdog doivent partager une décision atomique cohérente, pas deux écritures qui « ressuscitent » un bail.

Régression nécessaire : queue à temps + encode lent admis dans son propre budget ; queue tardive refusée même si encode rapide ; cancel pendant encode ; réponse GUI tardive ; dépassement du budget encode ; Stop répété ne prolongeant ni attente de queue ni budget déjà fixé. Une simple hausse de 500 ms masque le couplage sans définir ces contrats.

## 3. Exactitude — queue partielle identique : défaut de fidélité confirmé, portée précise

Le corpus original `known_limit_identical_corrupt_tail_is_indistinguishable` reste vert parce qu'il affirme **`assert_ne!`** à l'oracle, pas parce que l'image est juste (`main.rs:285–295`).

Nouveau témoin avec la frontière native réelle `process_sample` : amorçage à 0/100, vue déplacée à 200/300 dont les dix dernières lignes sont blanches, Stop à 350, **nouvelle** acquisition identique à 400. Aucun état de quarantaine ; `ready()` vrai ; sortie 64×180, correcte sur les 170 premières lignes et blanche sur les dix dernières. L'oracle de contenu logique est différent. Preuve : `scheduling-final-observations.log`, test `native_policy_fresh_stop_still_accepts_identical_partial_tail`.

**Ce que cela établit :** deux observations, même avec une troisième fraîche après Stop, ne certifient pas que le contenu logique est complètement rendu. Le garde de quarantaine ne protège que ce qu'il détecte. Une queue temporaire peut rester durable dans le résultat assemblé.

**Ce que cela n'établit pas :** des octets inventés par l'encodeur, une perte arbitraire de lignes par Stitcher, un tearing GDI réel ou une fréquence native de ce phénomène. Ici les dix lignes blanches proviennent intégralement de l'entrée synthétique. Une application qui affiche réellement une zone blanche temporaire fournit des pixels valides de son état présent ; le résultat est infidèle à un futur rendu complet, pas nécessairement corrompu relativement aux frames acquises. Un collage peut néanmoins figer cet état transitoire alors que la cible se répare ensuite : le risque utilisateur est réel et doit être documenté.

La prochaine preuve SYNTH doit garder séparément l'oracle logique, les frames effectivement livrées et le raster final pour attribuer tout écart. Ni augmenter arbitrairement le settle, ni exiger une certification universelle de l'atomicité ne résout ce problème. Garder le témoin et la réserve de support, sans bloquer toute expérimentation bornée.

## 4. Concurrence, annulation et publication : éléments solides, limites restantes

- **Pending / busy :** pending couvre post GUI puis registration ; `WORKER` global bloque les autres captures ; le retour rejoint `THREAD` avant remise du core/libération. Pendant encodage, `s.busy` empêche un nouveau grab ; des ticks peuvent se présenter et sont sautés. Pas de backlog de frames démontré.
- **Join GUI :** pas de deadlock cyclique établi. Dans les dépendances locales, Tauri 2.12.5 `app.rs:496–500` délègue au runtime ; Wry 2.12.3 `lib.rs:2626–2627`, puis `263–279`, poste `proxy.send_event` depuis un worker sans attendre l'exécution GUI. Le worker peut donc sortir avant que le callback GUI finisse son `join`. Depuis le GUI l'API peut exécuter directement : le commentaire « dispatch-only » ne vaut pas universellement pour tous les appelants. Les deux workers concernés sont bien hors GUI. Ce constat source ne prouve pas une latence de join bornée en OS.
- **Stop pendant registration :** la commande garde le permis et inscrit l'intention sans encoder de pixels cachés. Au retour d'une sample pré-Stop, `request_stop(max(stop, at+1))` invalide aussi le cas même milliseconde. Une acquisition suivante reste nécessaire. Stop répété ne prolonge pas Clock et Auto l'accepte idempotemment.
- **Annulation / retrigger :** cancel retire le slot id+owner avant de cacher le HUD et marque annulation/Clock. Le worker reste occupé jusqu'au vrai retour/join ; `worker_busy()` vérifie aussi `JoinHandle::is_finished`. Un retrigger immédiat pendant travail est donc refusé, pas promis instantané. Les callbacks vérifient à nouveau id+owner ; un ancien Clock ne relâche pas le pending du nouveau.
- **Expiration indépendante :** le timer appelle `valid` même quand pending empêche un nouveau post. L'expiration est sticky, recontrôlée avant acquisition, au retour registration et après encode. Une GUI/GDI bloquée ne peut être interrompue par ce watchdog ; le message attend le GUI. Rien ne démontre une capture native respectant une borne de temps mur stricte.
- **Quarantaine :** après amorçage, `process_sample` annule et retourne une erreur dès `quarantined_now`; le callback retire le core. Pas de publication d'un préfixe après cette détection. Les récupérations autorisées par Auto seul ne sont pas celles de la chaîne native.
- **Publication :** `publish_ready` prend le core unique et réserve WORKER ; le callback id+owner revalide puis retire le slot avant l'unique appel Quick (`scroll_capture.rs:502–535`). Pas de chemin concurrent de double insertion identifié. La propriété établie est **au plus un appel de publication pour ce slot** ; persistance historique et présentation effective du Quick ne sont pas qualifiées par le banc. Une annulation avant ce point retire le slot ; après publication, elle ne peut rétroactivement supprimer le résultat.
- **Dispatch refusé :** registration marque le Clock annulé ; encode libère WORKER mais ne restitue pas le core. La session reste occupée jusqu'à erreur/rejeu/annulation ; avec Stop son watchdog expire. Pas de sortie tardive publiable démontrée, mais ce n'est pas une reprise transparente ni une notification immédiate garantie si l'event loop est arrêtée. Spawn/panic sont traités par refus ; aucune campagne d'injection Tauri native menée.
- **HUD :** abonnement avant replay conservé ; progress tardif ne réactive pas le bouton Stop pendant finishing. La disponibilité réelle du scroll pour la cible, le focus, la visibilité et le clavier ne sont pas démontrés hors UI.

## Décision pour la prochaine preuve native SYNTH

**GO conditionnel à une preuve native étroite, après correction et régression des points 1 et 2 ; NO-GO à la promotion actuelle comme acquisition automatique fiable.** Ne pas demander une nouvelle revue générale ni un remplacement du stitcher.

Avant de lancer : nouveau reçu source/candidat lié aux corrections ; test de vrai tick doublé pour le jitter ; test de transition queue→encodage couvrant annulation et expiration. La preuve native, à autoriser séparément, devra être courte et propriétaire :

1. cible statique connue, vertical lent puis rapide et horizontal ; acquisition automatique sans bouton, scroll reçu par la cible ; oracle RGB complet ;
2. timestamps posts/entrée GUI/fin GDI/registration/queue prête/encode/Quick pour distinguer intervalle timer, intervalle des pixels et budget final ;
3. Stop pendant registration, cancel pendant encode puis retrigger après libération réelle ; aucun résultat tardif et un seul Quick final dans le succès ;
4. une queue temporaire répétée puis réparation de la cible, et un saut sans recouvrement : conserver les frames, refus et sortie éventuelle, sans transformer un témoin faux en succès de fidélité.

La réserve de fidélité aux rendus transitoires demeure explicite, même si cette preuve passe. Elle ne doit ni être vendue comme résolue par deux images identiques, ni servir de prétexte à bloquer toute capture de contenu statique connu.
