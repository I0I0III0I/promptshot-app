# V3 — revue indépendante IO et deux corrections auto-scroll P1

## Verdict borné

**Feu vert de revue source pour préparer un candidat lié aux hashes du reçu ; aucun nouveau défaut bloquant avéré dans les deltas examinés. Ce n'est ni une admission release, ni une qualification native, ni une certification de fidélité des captures défilantes.**

Revue indépendante de `V3_FONTS_FILENAMES.md`, `V3_AUTO_SCROLL_P1_FIX.md`, des sources réelles et des reçus. Périmètre : noms et publications Quick/éditeur/projet/drag ; admission des ticks et séparation queue/encode. Pas de requalification V2, pas de revue des changements sélection/Overlay de l'autre agent. Aucun changement produit, UI, build release, installation, commit/reset/push, ETAT/DECISIONS. Tests de console seulement.

Identités dans `tests/out/v3-io-auto-review/review-receipt.json` : les cinq fichiers scroll correspondent **exactement** au reçu `v3-auto-scroll-p1-fix/acceptance-receipt.json` ; les neuf sources IO/scroll hachées sont inchangées en fin de vérification. Base de travail déjà largement dirty : aucun stash ni restauration de baseline concurrente.

## IO : points vérifiés

Chemins ci-dessous relatifs à `app/`.

| Zone | Constat de revue |
|---|---|
| `src-tauri/src/output_names.rs:17–44` | Conversion Windows en heure locale avec erreurs contrôlées ; extension alphanumérique, seconde entière. Les tests injectent deux fuseaux sans modifier le système. |
| `output_names.rs:47–77` | Temporaire dans le **même dossier**, `write_all` puis `sync_all`, publication `persist_noclobber`, reprise du même temporaire uniquement sur `AlreadyExists`, suffixes bornés à 10000. Pas de fenêtre `exists` puis écrasement pour les sorties automatiques. Erreurs et saturation abandonnent le temporaire par RAII. |
| `quick.rs:279–295,353–375` | Save PNG/JPG et drag utilisent réellement ce helper ; date de l'Item conservée. Encode avant publication ; champ `saved` mis à jour après succès. Drag prend les octets PNG mémoire, jamais le chemin éventuellement sauvegardé en JPG ou modifié extérieurement. |
| `export.rs:2–25,99–120,159–164` | Seul le raster final RGBA est reçu puis réencodé en PNG canonique ; RGB invisibles à alpha nul effacés. `prepare_drag` produit sa miniature **avant** de publier le fichier final unique, sans source/projet embarqué. |
| `export.rs:82–97,184–202` | Le nom horodaté est un défaut du dialogue ; le chemin choisi n'est pas normalisé/renommé. Extension PNG contrôlée. Remplacement par temporaire synchronisé puis `persist`, lecture de vérification. C'est volontairement un remplacement, pas un auto-noclobber. |
| `project.rs:313–355` | Save sur projet accepté conserve exactement `assignment.path`, sans générer un nouveau nom ; horodatage évalué seulement en absence de chemin ou Save As. Annulation retourne sans publication. Contrôle de modification externe, validation `.pshot`, rejet des projets non supportés et remplacement atomique conservés. |
| `project.rs:146–159,353–368` | Validation avant temporaire, vérification de lecture après remplacement, nouvel état de projet seulement après succès. Les données éditables et sources incluses restent réservées à `.pshot`, conformément au dialogue. |

Inventaire ciblé : les seuls `save_file()` produit sont `export.rs:191` et `project.rs:333`. Les trois raccordements d'auto-publication sont Quick Save, Quick drag et editor drag. Pas de nouveau producteur texte/PDF/CSV ni de changement aux stores internes observé dans ce delta.

La dépendance locale `tempfile 3.27.0/src/file/imp/windows.rs:92–118` appelle `MoveFileExW` **sans** `MOVEFILE_REPLACE_EXISTING` pour `persist_noclobber`, et avec ce flag pour `persist`. Cela confirme la distinction automatique/explicitement choisi ; les tests concurrents s'exécutent réellement sous Windows.

## Auto-scroll : corrections P1 vérifiées précisément

- **Tick trop tôt :** `scroll_capture.rs:299–321` contrôle deadline/écran puis `busy` et `core.due(elapsed)` avant WORKER et GDI. Le retour anticipé ne retire ni core ni Stop ; il relâche le pending du Clock fourni. Le scénario 108 → 201 saute l'acquisition, puis 208 admet une frame. Le cas Stop 350 / tick 393 / fresh 400 conserve l'intention et publie une seule fois. Les erreurs moteur hors cadence ne sont pas transformées en succès.
- **Queue distincte de l'encode :** `scroll_clock.rs:7–11,36–61` garde 500 ms depuis le premier Stop, puis au plus 15000 ms depuis `begin_encode`, plafonnés à 300000 ms depuis start. Refus exact à `now >= deadline` ; Stop répété n'allonge pas la queue et ne raccourcit/renouvelle pas l'encode.
- **Transition sérialisée :** `scroll_capture.rs:469–490` possède le permis WORKER et vérifie `core.ready()` avant `begin_encode`, puis retire le core. `valid` et `begin_encode` partagent le mutex Lease ; expiration sticky, pas de résurrection. Le watchdog réel appelle ce même `valid` (`scroll_capture.rs:195–218`). Le test de course exerce les deux décisions sur 100 itérations avec barrière ; ce n'est pas un lancement du timer natif.
- **Refus tardifs / annulation :** contrôle après registration `:370–405` et au retour GUI d'encode `:514–537`. Annulation retire le slot et marque les deux tokens `:583–599`. Join réel avant libération ; ancien résultat non publié ; nouvelle session seulement après sortie du worker. Slot retiré avant l'unique push Quick.

## Preuves fraîches

Toutes les preuves persistantes nouvelles sont dans `tests/out/v3-io-auto-review/`.

| Exécution | Résultat réel |
|---|---|
| Runner existant `tests/v3-auto-scroll-integration/p1_verify.py`, exécuté avec **seulement OUT relocalisé en mémoire**, phase `independent` | compilation 0 ; **20 PASS**, 0 échec. `independent-compile.log`, `independent-tests.log`, source extraite et reçu. Auto/Clock/Stitcher réels ; temps, GDI, dispatch, codec et Quick doublés. |
| `cargo test --offline --locked --manifest-path tests/v3-fonts-filenames-harness/Cargo.toml --target-dir tests/out/v3-io-auto-review/cargo` | **4 PASS**, exit 0, module `output_names.rs` produit inclus directement. `names-cargo.log`. |
| `rustc --test` de `io-extra.rs` incluant le module produit, arguments complets dans le reçu, puis `io-extra.exe --nocapture --test-threads=1` | compilation 0 ; **8 PASS**, dont les 4 précédents et 4 épreuves complémentaires. `io-extra-compile-linked.log`, `io-extra-tests-linked.log`. |

Épreuves complémentaires : dossier absent puis retry ; refus traversal/ADS/contrôle sans fichier résiduel ; collision avec fichier lecture seule préservé ; lecteur concurrent ne voyant que des PNG publiés complets (12 écritures de 4 Mio) ; saturation des 10000 noms sans écrasement ni temporaire résiduel puis retry libérant le dernier suffixe. Le test inclus d'origine vérifie 24 auteurs simultanés de même nom/seconde, chemins distincts et contenu propre à chaque auteur.

**Ne pas additionner 4 et 8 comme preuves indépendantes** : le second banc réinclut les quatre tests produit. Le banc auto contient aussi six tests Clock. La suite produit globale, cargo check et tsc n'ont pas été relancés dans cette revue ciblée ; les anciens résultats du rapport auteur ne sont pas revendiqués comme nouvelles exécutions.

Deux incidents de montage du banc IO, non produit, conservés : premier rustc a choisi le rlib windows-sys transitif sans feature Time ; deuxième liaison sans le chemin de la bibliothèque native Windows. Correction des seuls arguments : rlib 0.59 avec Time puis `-L native=…windows_x86_64_msvc-0.52.6/lib`. Dernière compilation et tests verts. Warnings dead_code du petit harness ; aucun échec produit observé.

## Limites / portes restantes

1. **Queue partielle identique : limite avérée maintenue.** `p1_boundary.rs.in:42` construit une queue blanche répétée, admet une frame fraîche après Stop, obtient `ready`, puis prouve un raster différent de l'oracle logique. Son PASS affirme **la divergence**, pas la fidélité. Deux frames identiques ne garantissent pas un contenu rendu intégralement ; pas de feu vert universel scroll.
2. Les 15 s sont une politique bornée provisoire, pas une mesure release ni une garantie de toutes tailles. GDI/encode en cours ne sont pas préemptés par le watchdog ; le permis reste détenu jusqu'au retour réel.
3. Aucun vrai dialogue ni récepteur OLE testé. Renommer/annuler/confirmer remplacement, Save répété d'un ancien `.pshot`, drag différé et annulation pendant encode restent des gates du **nouveau candidat identifié**. La confirmation de remplacement native n'a pas été observée ici.
4. L'atomicité ici signifie publication complète/remplacement sans fichier final partiel, **pas** durabilité après coupure d'alimentation, confidentialité face à un autre processus du même utilisateur ou nettoyage après crash. Les fichiers de drag persistent volontairement pour les lecteurs OLE différés, comme avant.
5. La garantie sans écrasement concurrent concerne les **sorties automatiques `write_unique`**. Les chemins choisis explicitement et Save existant gardent le remplacement intentionnel. Le contrôle externe `.pshot` reste un contrôle de lecture avant écriture, pas une transaction compare-and-swap : aucune protection nouvelle contre un auteur externe modifiant le fichier entre contrôle et `persist` n'est revendiquée. Ce mécanisme est inchangé dans le delta examiné.

Livrables de cette revue uniquement : ce rapport et la nouvelle feuille de preuves ; aucun fichier produit modifié.
