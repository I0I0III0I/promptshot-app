# Réglages V1 — décisions à valider par I0I0III0I

Sources : `docs/cahier_des_charges_V3.md` §§2.1, 3–5, `docs/checklist_features_CleanShot.md` §§1, 3, 4, 12, étape 12 de `PLAN_V1.md` et référence `R_glages.html`. Le cahier des charges ne fixe pas une liste exhaustive de préférences : la liste ci-dessous est proposée, **à valider par I0I0III0I**.

| Onglet | Réglages retenus | Défaut / limites | Source |
|---|---|---|---|
| Général | Thème sombre / clair / système | Système | CDC §3 ; design Général |
| Général | Lancer au démarrage de Windows | Non | design Général ; icône en notification V1 |
| Général | Dossier d’enregistrement | Dossier Images Windows / PromptShot | design Général |
| Général | Format PNG / JPG | PNG | design Général ; sortie PNG V1 |
| Raccourcis | Capture de zone, modifiable ; conflit natif signalé avant sauvegarde | Ctrl+Shift+S ; Ctrl/Alt/Shift + A–Z, 0–9 ou F1–F24 ; Win exclu | CDC §4 ; décision V1 n°1 |
| Capture | Afficher la loupe ; afficher le viseur | Oui / oui | CDC §2.1 ; checklist §4.4 |
| Capture | Durée du minuteur | 3 s ; entier 1–60 s | CDC §3 ; décision V1 n°6 |
| Quick Access | Fermeture automatique | 8 s ; entier 0–300 s, 0 = jamais | checklist §3 ; design |
| Quick Access | Position | Bas gauche / bas droite ; défaut bas gauche, écran du curseur | checklist §3 ; design |
| Quick Access | Taille | Petite / moyenne / grande ; défaut moyenne | checklist §3 ; paliers proposés |
| Éditeur | Aucun interrupteur global inventé ; information sur les réglages contextuels | Styles d’outils, favoris et ratios restent dans l’éditeur | CDC §2.1 n’impose aucun réglage global d’éditeur |
| À propos | Information locale, version 0.1.0 | Lecture seule | design / Cargo.toml |

## Arbitrages — tous à valider par I0I0III0I

- Système par défaut conformément au `PsRoot initial="system"` de l’application ; lancement automatique désactivé par prudence (le prototype le montre activé).
- Bornes minuteur 1–60 s et fermeture 0–300 s ; pas de décimales. Trois tailles sémantiques ; l’intégrateur choisit leurs dimensions à partir du DS, sans ajouter de valeur visuelle ici.
- Le bouton **Changer…** ouvre maintenant le sélecteur de dossier Windows natif (`rfd`, déjà dépendance du projet). Annuler ne change rien ; choisir ne modifie que le brouillon, puis **Enregistrer** persiste. Le dossier et le format s’appliquent uniquement aux sauvegardes Quick Access ; export explicite et glissers restent PNG. À valider par I0I0III0I.
- Pas de préférence globale d’éditeur non spécifiée ; pas de mémorisation de style, lissage désactivable ou autre nouvelle fonction inventée. Gel de l’écran non désactivable en V1. Aucun onglet Arrière-plan, Historique, OCR, aucune option V2/V3.
- Sauvegarde explicite **Enregistrer** / **Annuler** ; thème appliqué après réussite, pas d’aperçu non sauvegardé. Fermer une fenêtre avec modifications affiche une demande d’enregistrer ou annuler ; aucun dialogue visuel ajouté.
- Pas de recherche décorative : les six onglets sont directs. Navigation bâtie avec les `Button` du DS, pas de composant visuel de navigation ajouté. La page n’emploie que les composants exportés du DS ; CSS local limité à la disposition et aux tokens du DS.
- Fichier `settings.json` dans `app.path().app_config_dir()` ; schéma version 1. Ancien JSON sans version ou version 0 : complété avec les défauts. Version future, contenu corrompu ou champ invalide : erreur visible, fichier conservé, pas de réinitialisation silencieuse. Écriture temporaire + sync + remplacement ; sérialisation des sauvegardes. Échec du registre ou de l’écriture : tentative de restauration du raccourci/démarrage avec résultat dans l’erreur.
- Lancement au démarrage via valeur `PromptShot` dans `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`, chemin exécutable cité, sans élévation ni réseau. Aucun appel au registre n’est exécuté par les tests.
- Conflits : validation syntaxique côté TS/Rust puis réservation Windows avec le plugin global-shortcut avant écriture. Les applications concurrentes doivent tourner : impossible d’identifier une combinaison Raycast/PowerToys inactive. L’ancien raccourci est conservé si le nouveau est indisponible. Pas de promesse de nommer l’application propriétaire.

## Raccord intégré de l’étape 12 — validation native encore requise

1. Route `?w=settings`, fenêtre dédiée 1040 × 780 (minimum 720 × 560), sans décorations, transparente avec ombre et arguments WebView2 communs. Menu de notification **Réglages…** : création à la demande puis réutilisation/focus. Aucun changement de `design/` ni du DS copié. Le menu Zone n’annonce plus un accélérateur fixe qui deviendrait faux après modification.
2. `settings::initialize` charge le raccourci persisté au setup. **Un seul callback spécifique**, pour défaut et raccourci personnalisé ; le handler global a été retiré. Réservation du nouveau avant libération de l’ancien, pas de réinscription à valeur identique ; conflit/libération/rollback signalés. En cas d’échec initial, dialogue natif d’erreur et ouverture des réglages ; pas de réécriture ni fallback silencieux vers le raccourci par défaut.
3. Capture : snapshot mémoire des dernières préférences chargées/sauvegardées, sans IO disque dans le chemin raccourci → gel. Chaque session transporte ses choix loupe/viseur et sa durée de minuteur vers tous les overlays. Le HUD capture reste sombre ; modification des préférences prise en compte à la session suivante. Les changements du handler de relâchement de zone appartiennent au parent et ne sont pas inclus ici.
4. Thèmes non-capture : `SettingsThemeSync` pour hub, Quick Access, éditeurs et réglages. Inscription avant lecture, événement récent prioritaire sur snapshot lent, suppression des retours après démontage, libération des listeners tardifs ; le DS résout système et suit ses changements. Quick Access suit de même durée/position/taille, recalcule sa disposition sans reprendre le focus et affiche une erreur de lecture au lieu de devenir vide silencieusement.
5. Sorties Quick Access : dossier choisi et PNG/JPG **réellement encodé** (JPEG qualité 90 déjà présent), écriture dans le dossier configuré avec nom sans écrasement. Métadonnées de carte décrivent toujours la capture source PNG ; le chemin enregistré précise le fichier JPG éventuel. Drag Quick Access prépare désormais toujours un nouveau PNG, indépendamment d’une sauvegarde JPG ou d’un fichier sauvegardé modifié à l’extérieur. Les fichiers temporaires de drag sont conservés pour lecteurs OLE différés (nettoyage automatique non ajouté). Sorties de l’éditeur et dépendance `vendor/drag` inchangées : aucun original réintroduit.
6. Persistance : verrou de sauvegarde, validation TS/Rust, fichier temporaire synchronisé puis remplacement, relecture Rust avant publication puis relecture TS avant succès UI. Favoris patchés depuis l’état courant, sans écrasement par formulaire obsolète. Futur/corrompu/invalide conservé et erreur explicite. Thème/dossier/etc. ne touchent pas le registre ; démarrage modifié seulement si sa préférence change. Avant cela, snapshot de l’entrée Run exacte (type, octets, absence), écriture + relecture et restauration exacte si échec registre/disque ; erreurs de rollback incluses. Les tests injectent les effets : **aucun registre réel ni raccourci global exécuté**.
7. Brouillon UI : Enregistrer/Annuler explicites ; thème appliqué après succès ; fermeture par croix ou Alt+F4 refusée pendant modification/opération avec message et actions DS existantes. Annulation du dossier et erreurs ne sont pas présentées comme sauvegarde réussie. Pas de nouveau composant/couleur.
8. Recette native déléguée au parent : `RECETTE_REGLAGES_V1.md`. Aucun lancement natif, écran, clavier/souris global, raccourci réservé ou registre utilisateur touché dans ce worktree. Tests DOM/codec/transactions hors bureau ne valent ni conformité visuelle ni performance de capture.

### Vérifications hors bureau

- `npm ci` : succès ; audit npm signale 6 vulnérabilités du lockfile (3 modérées, 1 haute, 2 critiques), sans mise à jour de dépendances hors périmètre.
- TDD : RED constatés pour route Settings, choix natif de dossier, fermeture native avec brouillon, loupe/viseur désactivés, concurrence lecture/événement Quick Access, transactions, réservation raccourcis et coutures de sorties/disposition Rust ; GREEN ensuite. Le minuteur existant a été vérifié avec horloge monotone simulée, pas avec le temps réel du bureau.
- `npm test` : 473 Vitest + 13 appFlow verts ; `npm run build` : succès.
- `cargo test` : 43 verts, 1 fixture étape 11 ignorée explicitement ; `cargo check` : succès. Unique target exclusif `app/src-tauri/target-settings` dans ce worktree. Warning préexistant `frozen::handles` inutilisé conservé ; plus de warning `settings::initialize` inutilisé.
- Pas de modification de `Editor.tsx`, de ses tests/CSS, de GOAL/DECISIONS_V1/RAPPORT_V1, ni de cherry-pick des correctifs natifs du parent. Dans `AreaSelect.tsx`, seules la signature et les deux conditions d’affichage changent ; son `onUp` n’est pas touché.
