# V3 — spike acquisition automatique pendant le scroll utilisateur

## Verdict : PARTIEL, faisabilité hors bureau démontrée

Le prototype échantillonne automatiquement une source synthétique, conserve les vues pendant le mouvement continu et assemble avec **le fichier produit réel `src-tauri/src/scroll_stitch.rs`**, inclus directement sans copie modifiée. Aucun bouton Acquérir, aucune injection de molette, aucun moteur qui défile à la place de l'utilisateur. Vertical et horizontal passent l'oracle RGB intégral dans les scénarios retenus.

**Cela ne prouve PAS l'acquisition automatique native.** Le produit reste manuel assisté et le point 8 de RETOURS_UTILISATEUR_V3.md n'est pas livré. Le raccord natif et sa prochaine preuve sont décrits plus bas. Limite de correction démontrée : deux captures partielles identiques peuvent être acceptées ; ne pas promouvoir ce prototype en garantie universelle.

## Périmètre réellement modifié

- `tests/v3-auto-scroll-spike/auto.rs` : politique périodique/provisoire/settle/stop/cancel, Rust std seulement.
- `tests/v3-auto-scroll-spike/main.rs` : source synthétique, tests, CLI, oracle complet et mesures.
- `tests/v3-auto-scroll-spike/run.py` : compilation isolée `rustc`, exécution, reçus/hashes et sorties neuves.
- `tests/out/v3-auto-scroll-spike/run01/` : premier résultat conservé (22 tests, quatre scénarios), antérieur aux ajouts de fraîcheur/limite connue/horloge réelle ; pas une preuve du code final.
- `tests/out/v3-auto-scroll-spike/run02/` : exécution finale, sources exécutées conservées, reçus, logs, métriques et quatre PPM synthétiques.
- Le présent rapport uniquement hors de ces deux arbres. Aucun fichier produit partagé, ancienne preuve ou candidat modifié. Aucun bureau, capture utilisateur, processus utilisateur, installation, registre, build produit ou commit.

## Chaîne réelle lue, pas supposée

- `ScrollCapture.tsx:11,29,43–47` demande aujourd'hui une première acquisition puis des clics « Acquérir la vue », avec recouvrement et immobilité manuels. Défaut de conformité au besoin utilisateur, pas limitation Windows démontrée.
- `scroll_capture.rs::start` valide génération/caller/moniteur/rectangle, place le HUD hors contenu, consomme le gel, crée `Live` puis affiche/focalise le HUD. Il ne lance pas de cadence automatique.
- `step` fait **une** acquisition fraîche `scroll_gdi::grab` sur le thread GUI enregistré ; BGRA→RGB et assemblage se font sur worker ; le retour GUI est filtré par génération/caller et annulation. Un seul worker global est admis.
- `scroll_gdi.rs::grab` impose ce thread GUI et fait BitBlt/GdiFlush du rectangle physique. Il ne reçoit ni événements scroll, ni offsets, ni preuve de frame atomique.
- `scroll_session::Manual` empoisonne la session à la première erreur, compte chaque push (doublons compris) dans ses 128 vues et exige un mouvement pour publier. L'utiliser tel quel toutes les 100 ms épuiserait inutilement le quota au repos.
- `scroll_stitch::Stitcher` exige un chevauchement RGB **exact et unique**, au moins un quart de l'étendue ; sens bas/droite seulement. Refuse ambiguïté, absence de recouvrement et dépassement 8192 px/côté ou 16 Mpx. Ses erreurs de registration ne mutent pas les pixels ; c'est le niveau approprié réutilisé pour l'essai provisoire.
- Pas de politique de settle/acquisition périodique trouvée dans cette chaîne. `stop` existant finit puis encode avec `scroll_codec`, publie une seule entrée Quick, puis les parcours existants. `cancel` retire la génération et bloque les résultats tardifs.

## Stratégie exercée

1. Cadence nominale 100 ms (10 Hz), un travail à la fois, pas de rattrapage en rafale. Le fournisseur ne reçoit aucune consigne de mouvement.
2. Première vue amorcée par deux échantillons identiques. Cela suppose une courte stabilité initiale ; si elle n'arrive pas dans la grâce de 400 ms, refus plutôt qu'invention d'un début.
3. Une nouvelle vue ayant un chevauchement exact reste **provisoire**. Elle n'est engagée dans l'assemblage qu'après confirmation par l'échantillon suivant : mouvement exact/unique ou duplication stable. Les vues intermédiaires du scroll continu ne sont donc pas jetées en attendant une longue immobilité.
4. Frame invalide/animée mise en quarantaine ; tentative automatique de retrouver un recouvrement depuis la dernière vue engagée. Grâce 400 ms, puis abandon sans publication de préfixe. Ambiguïté : refus immédiat.
5. Arrêter est explicite : conserver la cadence jusqu'à une queue stable, au plus 500 ms. Un arrêt plus tardif qu'une ancienne observation stable exige un nouvel échantillon. Les doublons ne signifient jamais « fin de page ».
6. Annuler supprime les buffers possédés et refuse les frames tardives. Aucun résultat après erreur/annulation. Limites : 127 mouvements engagés, 300 s, bornes pixels du moteur conservées. Les doublons ne consomment pas le quota des mouvements.

La comparaison exécutée `settle_only_loses_continuous_fast_path` donne une décision concrète : garder seulement les positions stables 0 puis 400 avec viewport 160 échoue sans recouvrement ; conserver 100,200,300 pendant le mouvement réussit exactement. Un debounce qui attend seulement la fin du scroll n'est pas une réponse suffisante.

## Preuves exécutées

Depuis la racine du projet :

```bash
python app/tests/v3-auto-scroll-spike/run.py run02
```

Pour rejouer, choisir **un nouveau nom**, le runner refuse un dossier déjà existant. Rust local, aucune dépendance ajoutée ni téléchargement. `receipt.json` contient les commandes/versions/codes/hashes ; les cinq commandes compilations/exécutions ont toutes retourné 0 et les sources avant/après sont identiques.

**25 tests passent, dont un test qui expose volontairement une limite et non une réussite de correction.**

- Exact RGB intégral : scroll lent continu, rapide continu, horizontal, recouvrement à la borne 25 %, doublons entre mouvements ; aucun offset cible fourni au prototype.
- Frame animée transitoire récupérée ; frame dont **la nouvelle queue seulement est corrompue** rejetée avant engagement puis récupération exacte.
- Animation persistante, grand saut sans recouvrement, scroll arrière, motifs périodiques ambigus : refus, aucun préfixe publiable.
- Stop en mouvement attend la queue ; stop sans settle expire ; aucun stop explicite = aucun résultat ; stop périmé exige frame fraîche.
- Annulation avant engagement et après stop/avant publication ; refus de frame tardive, buffers auxiliaires relâchés.
- Forme invalide, horloge non monotone, fréquence, capacité mouvements et taille sortie : bornes exercées.

### Mesures finales réelles, hors acquisition Windows

`run02/metrics.json` et les logs conservent les valeurs brutes. Build `rustc -O`. Les coûts ci-dessous mesurent **politique + registration + copies/assemblage mémoire**, hors génération synthétique, GDI, BGRA→RGB, IPC, encodage, rendu et Quick. P95 empirique par rang sur cette petite série, pas une distribution de production.

| Scénario / viewport | Échantillons / mouvements | Sortie exacte | Moyenne | P95 | Max |
|---|---:|---:|---:|---:|---:|
| Lent vertical 640×480, +4 px/échantillon | 43 / 40 | 640×640 | 2,666 ms | 4,437 ms | 5,574 ms |
| Rapide vertical 640×480, +300 px | 19 / 16 | 640×5280 | 6,388 ms | 17,056 ms | 23,590 ms |
| Vertical 1920×1080, +200 px | 19 / 16 | 1920×4280 | 27,742 ms | 47,548 ms | 64,551 ms |
| Horizontal 1280×720, +300 px | 19 / 16 | 6080×720 | 14,473 ms | 21,436 ms | 29,955 ms |

Une boucle supplémentaire utilise vraiment `Instant` + attente périodique, source synthétique pilotée par le temps réel : **14 acquisitions en 1307 ms**, intervalles observés **100–102 ms**, génération synthétique + politique au maximum **26,196 ms**, sortie exacte 640×680. Ce n'est pas une simple simulation d'horloge, mais ce n'est toujours **pas GDI**. Les quatre grandes séquences utilisent une horloge virtuelle à 100 ms pour la politique, avec chronométrage réel des calculs.

Latence logique vérifiée : une vue déplacée reste provisoire jusqu'au prochain échantillon (100 ms dans le test). À cadence régulière, une modification survenue juste après un poll peut attendre près de deux périodes avant engagement ; **borne théorique conditionnelle**, pas mesure input-to-Quick. Le test stop à t=200 devient prêt à t=300, soit 100 ms virtuelles ; stop jamais stabilisé refusé à sa borne de 500 ms.

10 Hz est un point de départ, pas une fréquence garantie en natif. Le moteur autorise théoriquement 810 px par acquisition pour une hauteur 1080 (25 % conservés), soit 8100 px/s si les polls restent exactement à 100 ms ; ce chiffre n'est **pas** une vitesse utilisateur qualifiée. Un saut entre deux polls, ou une frame perdue, peut rendre tout raccord impossible. Pas d'interpolation ni remplissage inventé.

Mémoire : pas de mesure RSS/processus. Un RGB Full HD = 5,933 MiB ; deux buffers auxiliaires max = 11,865 MiB, **hors** core/last/result et copies temporaires des sondes. Le raster final est plafonné à 48 MiB de RGB par 16 Mpx. Ce ne sont pas des bornes de mémoire totale ; les sondes recréent temporairement un Stitcher et copient des images, optimisation possible seulement après mesure native.

## Limites démontrées et décision

- **BUG PRODUIT / écart au besoin** : mode actuel demande des acquisitions manuelles. Pas réparé par ce spike.
- **LIMITE DU PROTOTYPE démontrée** : deux frames avec la même queue partiellement rendue peuvent se confirmer. Le test `known_limit_identical_corrupt_tail_is_indistinguishable` publie effectivement un raster différent de l'oracle et l'assertion vérifie ce défaut. Un allongement arbitraire du settle n'établit pas l'atomicité des pixels ; la prochaine preuve native doit examiner ce risque sur source connue.
- **LIMITE CIBLE À QUALIFIER**, pas diagnostic Windows : sticky headers, curseur inclus dans le contenu, vidéo, animations, changements de zoom, sous-pixels ou compositing peuvent empêcher le recouvrement exact. Le test bruité montre le refus, pas le support de ces applications. Le fournisseur GDI peut aussi capturer une occlusion ; aucune identité de fenêtre cible n'est prouvée par des pixels rectangulaires.
- Descente/droite uniquement. Pas de reprise arrière, de saut supérieur au recouvrement ni de support universel. Les images entièrement répétées peuvent rendre le mouvement indétectable ; jamais inférer fin de contenu depuis une duplication.
- Les expirations sont vérifiées lors des samples ; si une future ordonnance native cesse d'appeler le module, un watchdog doit faire expirer le bail même sans nouvelle frame. Pas de preuve de spawn/panic/concurrence/Tauri dans cet essai séquentiel.
- Aucune panne bloquante du banc : compilations et exécutions finales passent. Avertissements dead_code du binaire demo conservés. Les variations run01/run02 de performance ne permettent pas de conclusion causale sur la charge du poste.

**Décision recommandée :** raccorder une petite ordonnance native à 100 ms avec conservation des vues pendant le mouvement, plutôt que remplacer le moteur ou ajouter un framework. Garder confirmation provisoire et refus honnêtes ; ne pas présenter deux images identiques comme une garantie de rendu complet. Ne pas investir dans registration tolérante avant une preuve native ciblée qui montre le besoin.

## Raccord minimum précis, NON effectué

1. Dans `scroll_capture.rs::Live`, remplacer `Option<Manual>` par une politique auto revue, conserver id/owner/rect/axis/monitor/gui/cancelled. Extraire le corps de `step` en tick interne **natif**, sans synthétiser d'input ni demander une commande frontend par acquisition. Le chrono démarre après la consommation du gel/affichage HUD hors zone ; statut « prêt, faites défiler » après amorçage, pas un bouton de première vue.
2. Un timer std détenu par la génération poste un tick `run_on_main_thread` seulement lorsqu'aucun tick/worker n'est en vol. Revalider génération, annulation, moniteur et deadline **avant** `scroll_gdi::grab`. Aucun backlog illimité : au plus un tick en attente et une frame en traitement. Ne jamais appeler `grab` directement depuis le timer/worker (contrat GUI existant).
3. Le worker existant convertit BGRA→RGB et exécute la politique ; le retour GUI remet le core et publie progression avant d'armer le prochain tick. Après retard, acquérir une seule vue fraîche, pas des « frames de rattrapage ». Les deadlines effectives doivent inclure les retards GUI et être contrôlées hors du seul chemin sample.
4. `stop` passe en état finishing, termine la queue automatiquement puis réutilise `scroll_codec::encode_delivery` et **l'unique** insertion Quick existante. Pas de publication en quarantaine/erreur. `cancel` retire d'abord la génération et désarme le timer ; les ticks/retours déjà postés doivent vérifier cette génération, y compris après retrigger. Garder le worker busy jusqu'à sa vraie sortie, ne pas libérer un permis sur une simple demande d'annulation.
5. `ScrollCapture.tsx` supprime « Acquérir la vue » et la consigne de recouvrement manuel ; affiche écoute/assemblage/refus et garde Arrêter/Annuler. Ne pas focaliser le HUD à chaque tick : l'utilisateur doit pouvoir scroller sa cible. Escape global hors HUD n'est pas prouvé par son écouteur DOM actuel ; prévoir un contrôle natif scoping session, pas une capture globale des flèches/molette.
6. Aucun changement Quick/history/settings/pinned/tray nécessaire au prototype de ce raccord. Ajouter tests d'ordonnancement native-boundary doublé : timer retardé, worker occupé, stop/cancel pendant grab et registration, callbacks périmés, retrigger et absence de publications multiples.

## Prochaine preuve native courte, à autoriser séparément

Après raccord/revue/build candidat privé, une seule session SYNTH propriétaire, sans session utilisateur à perturber : sélectionner une zone ; faire défiler réellement la cible lentement puis rapidement **sans aucun clic d'acquisition** ; vérifier les pixels de chaque position connue et l'unique image Quick finale contre l'oracle. Mesurer input→première acquisition, intervalles GDI effectifs/polls sautés, capture/conversion/registration/stop→Quick séparément. Démontrer visuellement que le scroll atteint la cible pendant le HUD, puis stop, annulation pendant traitement et retrigger sans résultat tardif. Provoquer une frame partielle/animation et un saut sans recouvrement ; conserver tout résultat incorrect ou refus, aucune qualification implicite. Tester horizontal ensuite dans la même fenêtre synthétique si le vertical passe. Pas de campagne bureau lancée ici.
