# Recette Réglages V1 — à exécuter par le parent sur l’application native

## État de livraison hors bureau

Le raccord de l’étape 12 est implémenté. Cette recette est **à faire**, pas un compte rendu de conformité native/visuelle. La liste V1 et les paliers de tailles restent à valider par I0I0III0I (`DECISIONS_REGLAGES.md`). Aucun démarrage de l’application, accès écran, souris/clavier global, réservation de raccourci ni lecture/écriture du registre utilisateur n’a été exécuté dans le worktree de raccord.

- Route `?w=settings`, commande `open_settings`, menu de notification **Réglages…**, fenêtre créée à la demande puis réutilisée.
- Aucun changement de `design/`, DS, `Editor.tsx`, tests/CSS de l’éditeur, `GOAL_V1.md`, `DECISIONS_V1.md` ou `RAPPORT_V1.md`.
- `AreaSelect.tsx` : uniquement signature avec préférences et affichage conditionnel loupe/viseur. **Ne pas écraser le `onUp` du correctif parent 0a529d4** lors de l’intégration. Aucun cherry-pick de ce correctif ni du commit de recette 04190fb ici.
- L’éditeur reçoit déjà les thèmes via son `PsRoot` dans `main.tsx`. Le point d’accès V1 est le menu de notification ; si le parent veut aussi une entrée dans son menu éditeur, son action peut appeler `invoke('open_settings')` et afficher le rejet via son retour d’erreur existant. Aucun patch concurrent d’`Editor.tsx` n’est requis pour l’accès tray.
- Pas de lien « Choisir dossier » mort dans le Quick Access de cette base : le contrôle réellement exposé **Changer…** des réglages ouvre maintenant le sélecteur natif.

## Commandes de vérification hors bureau

Depuis `app/`, dans le worktree de raccord :

```bash
npm ci
npm test
npm run build
cd src-tauri
export CARGO_TARGET_DIR='C:/Users/<utilisateur>/Documents/PromptShot/.worktrees/settings-integration/app/src-tauri/target-settings'
cargo test
cargo check
```

Le target est exclusivement celui de ce worktree ; ne pas pointer une autre branche sur ce dossier. Les tests Rust emploient des dossiers temporaires synthétiques et des effets injectés pour les raccourcis/registre. Les tests React montent les vrais composants et simulent seulement la frontière Tauri ; codec PNG/JPEG et IO de fichiers sont réellement exécutés. Le test de fixture raster générée de l’étape 11 reste ignoré par défaut, explicitement ; ses tests ordinaires d’encodage/confidentialité restent verts.

Résultats finaux : `npm test` = **473 Vitest + 13 appFlow verts** ; `npm run build` réussi ; `cargo test` = **43 verts, 1 ignoré**, plus binaire/doc-tests sans cas ; `cargo check` réussi. `git diff --check` réussi. `npm ci` signale 6 vulnérabilités existantes du lockfile (3 modérées, 1 haute, 2 critiques) ; aucune mise à jour forcée hors périmètre. Seul warning Rust : `frozen::handles` inutilisé, préexistant.

## Préparation native (parent seulement, pas en parallèle d’un autre banc)

1. Intégrer les commits dans le principal en conservant ses correctifs de sélection de zone et d’éditeur. Refaire tests/build après fusion.
2. Construire dans un target appartenant **au principal**, distinct du target ci-dessus. Exemple depuis le principal `app/` :

```bash
export CARGO_TARGET_DIR='C:/Users/<utilisateur>/Documents/PromptShot/app/src-tauri/target/settings-native'
npm run tauri -- build --debug --no-bundle
```

3. Fermer normalement l’ancienne instance de PromptShot avant lancement de ce binaire (sinon le plugin single-instance fera agir l’ancien binaire). Préparer des chemins absolus natifs sous le projet, par exemple :

```bash
export PROMPTSHOT_CONFIG_DIR='C:/Users/<utilisateur>/Documents/PromptShot/app/tests/out/settings-native/config'
export PROMPTSHOT_TEST_OUT='C:/Users/<utilisateur>/Documents/PromptShot/app/tests/out/settings-native/trace'
```

Créer les dossiers de sortie nécessaires, puis lancer le binaire construit par la commande précédente. Ne pas utiliser les réglages réels de I0I0III0I.

**Attention : `PROMPTSHOT_CONFIG_DIR` n’isole ni les raccourcis globaux ni `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run\\PromptShot`.** Avant toute recette de démarrage Windows, sauvegarder exactement cette valeur et son type/absence ; ne tester qu’avec autorisation et restaurer exactement l’état préalable à la fin. Ne toucher aucune autre entrée Run. Une déconnexion/redémarrage pour vérifier le lancement effectif est une recette séparée, pas une conséquence des tests unitaires.

## Matrice de parcours

| Parcours | Action / oracle natif |
|---|---|
| Accès / cycle de fenêtre | Ouvrir **Réglages…** depuis le tray, répéter : une fenêtre, focus correct. Fermer proprement puis rouvrir. Vérifier arguments WebView2 partagés et absence de fenêtre blanche/contrôle coupé. |
| Six sections V1 | Général, Raccourcis, Capture, Quick Access, Éditeur, À propos. Pas de V2/V3. Comparer au README DS, au prototype et aux exports « Réglages » / « 4.5 · Réglages · raccourci ». Capturer états synthétiques sombre/clair, focus/survol, erreur, modifié/enregistré. |
| Brouillon | Modifier sans enregistrer : pas de modification effective. Croix et Alt+F4 refusés avec message ; Annuler remet le brouillon. Pendant dossier/sauvegarde, fermeture refusée. Après Enregistrer réussi, fermer/recréer et vérifier relecture. |
| Dossier natif | Changer… ouvre le dialogue Windows, au bon niveau/focus. Annuler ne salit rien. Choisir un chemin avec espaces/accents ne persiste qu’à Enregistrer. Sauver une carte Quick Access : fichier dans ce dossier. Refus d’accès : erreur persistante, aucun badge de faux succès. |
| PNG / JPG réel | Sauver en PNG puis JPG ; contrôler signature/codec décodé, dimensions physiques, extension et collisions de noms (deux sauvegardes dans la même seconde ne s’écrasent pas). Le libellé Format précise que cette préférence est Quick Access seulement. |
| Indépendance des sorties | Avec JPG sélectionné : export explicite de l’éditeur toujours PNG aplati, copie depuis raster final, drag éditeur PNG confidentiel. Contrôler les pixels floutés/pixelisés et l’absence de l’original/metadata. Drag Quick Access donne également un nouveau PNG même après sauvegarde JPG ; les fichiers de drag sont conservés pour lecteurs différés, sans nouveau nettoyage automatique. Refaire acceptation/refus/Escape OLE avec le vendor corrigé existant. |
| Thèmes interfenêtres | Enregistrer sombre puis clair : réglages, Quick Access et éditeurs déjà ouverts changent ; nouvelles fenêtres respectent le choix. Système suit le thème Windows et ses changements (restaurer ensuite le thème OS). Les overlays de capture restent sombres. Annuler un brouillon de thème n’applique rien. |
| Loupe / viseur | Exercer les quatre combinaisons sur une nouvelle capture de zone, écran principal/secondaire, échelles prévues. Sélection/poignées/ajustement/Entrée et Escape conservent le comportement du correctif parent. Une session déjà ouverte conserve son snapshot ; session suivante applique le changement. |
| Minuteur | Enregistrer une durée non défaut (par ex. 7 s), ouvrir depuis tray ; texte initial, décompte, capture unique à la fin ; Entrée = immédiat, Escape = annulation. Revenir au défaut après test. |
| Quick Access | Durées 0, courte, 8 : jamais / fermeture après délai ; pause survol, focus, infos, action en cours et erreur, reprise sans double fermeture. Bas gauche/droite de l’écran de la capture ; changer avec pile visible la repositionne sans focus. Petite/moyenne/grande : largeur/vignette conformes, actions accessibles, multi-écrans et coordonnées négatives. |
| Raccourci persistant | Enregistrer une combinaison libre différente du défaut. Un appui = une capture, relâchement = rien ; ancien raccourci inactif. Redémarrer : seul le nouveau actif. Revenir à Ctrl+Shift+S, vérifier absence de double dispatch puis redémarrer. |
| Conflit réel | Réserver une combinaison avec une application concurrente active. Enregistrer ce conflit doit laisser ancien raccourci et fichier inchangés, message explicite ; après libération, réessayer. Échec initial = dialogue d’erreur + accès réglages, pas d’écrasement du JSON ni réservation silencieuse du défaut. |
| Démarrage Windows (autorisé seulement) | Activer/désactiver et relire l’entrée Run. Commande de l’exécutable citée. Changer seulement le thème ne touche pas le registre. Provoquer un échec d’écriture `settings.json` dans le dossier de test après snapshot de l’entrée : rollback exact type/octets/absence et ancien raccourci. Les erreurs de restauration doivent être visibles. Restaurer l’état Run initial, indépendamment des préférences du test. |
| Futur / corrompu / invalide | Application arrêtée, placer dans le dossier de test un JSON version 2, puis texte corrompu, puis champ invalide. Relancer : erreur lisible, bytes du fichier inchangés, pas de reset automatique. Remettre les bytes synthétiques valides pour poursuivre. |

## Non-régression parent après intégration

Refaire ses bancs natifs actualisés : sélection/ajustement clavier, capture 10/10, loupe, modes/minuteur, Quick Access 10/10, sorties confidentielles PNG/copie/OLE. Mesurer à nouveau raccourci → écran figé < 300 ms et mémoire au repos < 150 Mo. La capture utilise un snapshot mémoire : aucune lecture JSON n’a été ajoutée au chemin du raccourci, mais cette propriété ne prouve pas à elle seule les seuils natifs. Consigner résultats/captures dans la recette UI/UX et le rapport V1 du parent ; ne pas annoncer V1 terminée avant ces contrôles.
