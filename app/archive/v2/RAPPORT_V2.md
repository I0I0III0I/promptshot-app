# Rapport V2 — bilan soumis à validation avec réserves

## Validation finale reçue

**V2 validée par I0I0III0I avec les réserves du présent rapport.** À la question explicite « Acceptes-tu cette vérification différée des préréglages et la validation finale de la V2 avec les réserves du rapport ? », I0I0III0I répond « Oui j'accepte ».

La persistance des préréglages après redémarrage du même profil demeure NON TESTÉE et sa vérification différée est acceptée ; elle n'est pas transformée en conformité démontrée. Les réserves de preuve export/projet, les comportements Quick/historique original-only, les limites Windows et les autres couvertures bornées restent telles que décrites. Le candidat validé est le SHA `1ba5f9ad289a66762cd3b1339b584f8043fa35056645beaa14b12566949148de`. Validation ne vaut ni installation/remplacement de l'application personnelle ni autorisation de commencer la V3.

Ce statut final remplace les mentions d'attente de validation ci-dessous ; les faits, résultats bruts et limites historiques restent inchangés. Goal V2 atteint : rapport livré et validation I0I0III0I reçue. Aucun essai supplémentaire requis par cette clôture.

## Statut à lire en premier

**Arbitrage reçu :** I0I0III0I accepte les trois décisions recommandées : réserve de preuve export/projet ; Quick et historique centrés sur l'original ; terminer les contrôles courts avant validation. Ces deux écarts fonctionnels et la réserve de sceau sont acceptés. Les contrôles courts du candidat corrigé, du minuteur, des QR, du clavier, des thèmes et de la fermeture normale sont maintenant exécutés. **Seule la persistance des préréglages après redémarrage dans le même profil reste non exécutée parmi ces contrôles demandés** ; son acceptation n'est pas présumée. La validation finale V2 appartient à I0I0III0I.

**V2 non clôturée ; bilan soumis à I0I0III0I pour validation avec réserves, sans prétendre que tous les critères sont satisfaits.** Ce rapport ne remplace aucun verdict brut des campagnes. Le candidat corrigé a été construit, rehashé puis réellement exécuté dans les deux recettes courtes ci-dessous ; il n'a pas remplacé l'application personnelle. Aucun nouveau chantier de banc n'est ouvert pour rédiger ce bilan.

## Résultats finaux sur le candidat corrigé

EXE SHA-256 : `1ba5f9ad289a66762cd3b1339b584f8043fa35056645beaa14b12566949148de`.

- `app/tests/out/v2-final-short-checks/` : AIO → Quick → Annoter/Editor, liste/restauration/suppression historique puis liste vide, Échap/retrigger, minuteur OFF puis ON réel. Après armement, la mire change ; tous les pixels capturés sont ceux du nouvel état. Délai dispatch/réception observé : 3,905 s, pas une garantie de délai maximal. Aucun abort ou marqueur `session.failed`. Quitter a rencontré la confirmation légitime « Projets ouverts » car le contrôleur avait laissé l'Editor ouvert : fermeture normale non qualifiée dans cette première recette, verdict brut conservé.
- `app/tests/out/v2-final-usage-checks/` : QR réel au contenu exact inerte, aucune ouverture de lien ou copie ; Tab natif sur les 15 outils activés en clair et en sombre, focus/clipping/hit-tests contrôlés à 720×480 CSS, DPR 1 / DPI 96 ; réglages de thèmes privés enregistrés et relus, thème appliqué vérifié. Inspection visuelle bornée par vision des captures du renderer et références : structure cohérente sans chevauchement destructeur ; pas de certification pixel-perfect ni contraste chiffré, ni couverture universelle de DPI/topologies.
- Fermeture normale finalement vérifiée : vrai Fermer de l'Editor, confirmation possédée et abandon du seul document SYNTH ; vrai Quitter, **code de sortie 0 sur HANDLE original, Job naturellement vide avant nettoyage**. Handles restants zéro, curseur restauré et topologie inchangée.
- Le stderr final n'est pas vide : erreur WebView de désenregistrement de classe à la fermeture, code 1412, 115 octets. Aucun panic/abort/session FAILED ; sortie 0. Cette observation est conservée comme limite de teardown, pas effacée.
- Redémarrage des presets dans le même profil WebView : **NON EXÉCUTÉ**, bloqué par les réservations exclusives du banc. CRUD et vrais Web Locks ont été vérifiés dans les campagnes antérieures ; ce n'est pas une preuve de persistance après redémarrage. Aucun contournement ou nouveau seam.

Ces résultats remplacent les mentions de contrôles courts encore ouverts dans les sections historiques ci-dessous, mais ne transforment pas les anciennes campagnes en PASS.

La V1 reste clôturée avec les réserves déjà acceptées. La V3 n'est pas commencée. Aucun push, installation, modification de registre ou remplacement de l'application personnelle n'est effectué.

## 1. Ce qui est implémenté et vérifié

| Fonction V2 | État et preuve principale | Limites restantes |
|---|---|---|
| Arrière-plans | Modèle, 20 fonds, image personnelle, marges, ratios, neuf alignements, aperçu et projet. La capture reste à sa résolution native ; le fond s'agrandit. Contrat indépendant : `tests/out/v2-approved-decisions/summary.md` sous `app/`. | Revue visuelle finale de toute la galerie et de tous les états non clôturée. |
| Auto Balance | Centre la capture entière sans changer résolution, marge ni ratio. Alignement manuel désactive le mode. Recette native : `tests/out/v2-background-native-final01/verification.json` sous `app/`. | Ne détecte pas un sujet dans les pixels ; ce n'est pas le comportement demandé. |
| Ombre de présentation | Effet non destructif indépendant du fond, modèle/projet et Editor undo/redo ; pixels après crop/confidentialité. ON/OFF et undo/redo qualifiés dans la même campagne native BG. | Ce n'est pas l'ombre native Windows. Quick conserve l'original sans effet ; voir réserves fonctionnelles. |
| Préréglages | Enregistrer, sélectionner/appliquer, renommer, supprimer ; vrais Web Locks et intention périmée sous contention exercés dans la WebView privée. | Persistance des préréglages après redémarrage de l'application non qualifiée. Image personnelle volontairement exclue des préréglages ; reste embarquée dans le projet privé. |
| Fenêtre transparente | WGC exact HWND intégré, alpha réel vérifié sur fenêtre SYNTH, original/vignette et livraison vers l'éditeur. Opaque V1 conservé. | Pas de qualification universelle des fenêtres tierces, permissions, device loss et DPI mixtes ; aperçu/effets Quick distincts de l'original. |
| All-In-One | Zone, fenêtre, plein écran, dimensions physiques, ratio, mémoire de sélection, interactions et Texte intégrés. Minuteur indépendant du mode, consommé uniquement par Plein écran, couvert par tests et revue offline. | Minuteur réel avec oracle changeant post-délai et recette clavier/multi-écrans finale encore ouverts. |
| OCR anglais/français | All-In-One Texte réellement exercé sur `Synthetic English text` et `Bonjour été café français` ; retour Échap vers la sélection, annulation et retrigger vérifiés. Preuve : `tests/out/v2-feature-native02/summary.md` sous `app/`. | Nouvelle campagne complète de copie/langues indisponibles non effectuée sur le dernier candidat. Une fermeture de panneau n'interrompt pas faussement un OCR Windows déjà lancé. |
| QR local | Lecteur Worker local et résultat inerte intégrés, tests et preuves sur ancien candidat conservés. | Preuves historiques non présentées comme qualification du nouveau candidat ; revue finale native à consolider. |
| Historique 30 jours | Store privé, politique UTC, purge, liste/vignettes, restauration et suppression. `tests/out/v2-history-native-final02/` et `final03/` à la racine du dépôt : purge startup d'une entrée expirée ; A quitte normalement ; B rouvre le même Store avec UDF neuf, restaure sans ajout, suppression physique ciblée constatée ; sentinelles privées intactes. | B list/Stats après suppression et fermeture coopérative finale non qualifiés. Voir incident diagnostic ci-dessous. Capacité 512 transactions et durabilité power-loss à annoncer honnêtement. |
| PNG et projet éditable | Export réel 1030×1030, sauvegarde JSON `.pshot`, réouverture Editor-2, original exact et digests de pixels concordants. Revue indépendante : `tests/out/v2-export-project-evidence-review/review.md` sous `app/`. | PASS fonctionnel / FAIL du sceau : identité complète du payload JS évalué UNKNOWN ; verdict brut `qualified:false` conservé. |

**Rendu BG natif :** 34 assertions, 15 comparaisons RGBA intégrales, zéro divergence. Les 52 899 104 octets comparés sont des pixels du backing canvas réel alimenté par le compositeur, pas des fichiers exportés. La campagne fichiers distincte fournit la preuve PNG/projet.

## 2. Incident qui a retardé la clôture

Le processus B de la recette historique final03 s'est terminé avec `0xC0000409`. Le stderr conservé prouve : publication de diagnostic refusée par Windows avec erreur 32 → `.expect` dans `capture.rs:713` → panic dans un callback COM non déroulable → abort.

**Cela établit un défaut de l'instrumentation de test pour final03, pas un défaut démontré de l'algorithme History en usage normal.** La cause du premier arrêt final02 reste inconnue. Le détenteur exact du verrou de fichier final03 n'est pas identifié.

Correctif source : les deux hooks void ne paniquent plus sur une erreur de sérialisation/publication. L'échec de diagnostic reste explicite : FAILED atomique, stderr fallible et témoin borné sous réservation validée. Ni succès silencieux ni retry sans borne. Le writer de phases utilise le même enregistreur. Store, ACL, purge et démarrage normal sont inchangés.

Preuve : `tests/out/v2-diagnostic-noabort-fix/summary.md` à la racine du dépôt. Ancien comportement RED sur vrai IO32 Windows ; après correctif : 19 tests Rust, 7 Python, 1014 tests frontend, 13 contrôles appFlow, TypeScript et Cargo check offline PASS. Ces suites sont des preuves source/offline, **pas une campagne native du nouvel EXE**.

## 3. Réserves à ne pas confondre

### Réserves fonctionnelles visibles, Quick/historique acceptés
- Quick Access affiche, copie, enregistre et glisse l'original sans effet. La carte le signale ; l'ombre et le fond sont appliqués dans Annoter et ses exports.
- L'historique disque conserve l'original, mais pas le choix de présentation/ombre. Le `.pshot` conserve ce choix.
- Capacité maximale du Store : 512 transactions, refus d'admission explicite à capacité atteinte ; purge éventuellement différée par des verrous.

### Réserves de preuve, sans les transformer en panne produit
- Campagne export/projet native02 fonctionnellement concluante, mais un fichier d'expression générée a été inclus à tort dans les pins immuables ; seuls session/génération/path diffèrent d'après analyse AST et octets hors binding. Hash complet du script réellement évalué non conservé. Ancien verdict inchangé.
- Certains échecs venaient du banc : DPR absent, mauvais chemin diagnostic, barrières asynchrones, représentation Windows des chemins, backdrop SYNTH recouvrant le dialogue Save, collecte d'exit code. Ils ne prouvent pas des défauts d'export ou d'OCR.
- Les campagnes natives restent liées à leur candidat exact. Une suite source actuelle ne requalifie pas automatiquement tous les parcours d'un nouveau binaire.

### Réserves V1 déjà acceptées, non rouvertes
Mémoire observée d'environ 162 Mio et délai d'ouverture éditeur, contrôles Windows différés, réseau reporté à la validation finale éventuellement V4. Cela n'autorise pas une croissance V2 illimitée ; le contrôle de non-régression V2 final reste distinct.

## 4. Décision restante et limites de clôture

Les contrôles courts du candidat corrigé et du minuteur sont accomplis ; l'historique a été restauré/supprimé/relisté sur ce binaire et une fermeture normale est attestée. La longue chaîne seed/purge/A/B n'a pas été intégralement rejouée après le correctif diagnostic ; ses preuves restent celles des candidats historiques. Cela ne signifie pas que tous les scénarios Windows sont requalifiés.

**Réserve supplémentaire à soumettre explicitement :** persistance des préréglages après redémarrage du même profil non testée. La limitation vient du dispositif privé, pas d'une perte de préréglage observée. I0I0III0I peut accepter cette vérification différée ; son accord précédent ne l'a pas supprimée.

Restent documentés, sans prétention de conformité universelle : limite 512 transactions, durabilité power-loss non établie, topologies/DPI tiers incomplets, comparaison visuelle bornée et avertissement de teardown 1412. Pas de mesure native finale exhaustive de ressources ni de campagne exhaustive sur tous les projets V1. Aucun de ces manques n'est masqué par le nombre de tests.

Une validation avec réserves ne peut venir que de I0I0III0I. Pas de clôture fictive, nouveau chantier de banc ou démarrage V3 automatique.

## 5. Candidat

### Candidat corrigé construit et exercé dans les contrôles courts

- EXE : `C:\Users\<utilisateur>\Documents\PromptShot\app\tests\out\v2-final-candidate\cargo-target\release\promptshot.exe`.
- SHA-256 revérifié par le parent : `1ba5f9ad289a66762cd3b1339b584f8043fa35056645beaa14b12566949148de`.
- Build normal Tauri offline/locked, `tauri/custom-protocol` confirmé ; TypeScript et Vite relancés au build ; 628 fichiers du gel inchangés.
- Nom privé : `PromptShot SYNTH V2 Final NoAbort` ; identifiant : `dev.promptshot.qa.v2.final.noabort.df83e38e7fb4490abfe4a1bbd62f82c2` ; version PE exacte : `0.1.0` (le numéro technique n'a pas été renommé en V2).
- Preuves : `tests/out/v2-final-candidate/summary.md` et `candidate.json` sous `app/`.
- Ce binaire a été lancé dans les recettes privées `v2-final-short-checks` et `v2-final-usage-checks`. Il n'a pas été installé ni substitué à l'application personnelle ; son namespace et son nom restent ceux d'un candidat privé. Sept avertissements Rust unused/dead-code demeurent. Ne pas présenter ces essais bornés comme une certification exhaustive.

### Binaire historique des recettes natives

Candidat historique qualifiant les campagnes citées, mais **sans le correctif diagnostic** :
- chemin : `C:\Users\<utilisateur>\Documents\PromptShot\app\tests\out\v2-editor-native-diagnostic01\cargo-target\release\promptshot.exe` ;
- SHA-256 : `34619fedd0c5ccf799e30ef4f975a27d015f36eb21c1e79bc857a911524a2f76` ;
- gel historique : 626 fichiers ; gel après correctif : 628 fichiers avant rédaction de ce rapport.

Les chemins sous `tests/out/` sont des preuves locales souvent ignorées par Git ; ils ne doivent pas être considérés comme livrés par un commit. Aucun commit global ni push n'a été fait.
