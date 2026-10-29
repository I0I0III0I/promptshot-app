# Vérification Réglages V1

Branche : `v1-reglages`. Aucun lancement de PromptShot, aucune interaction avec écran/souris, aucun test natif du raccourci ou du registre de démarrage.

## Résultats exécutés

- `cd app && npm test` : **7 fichiers réussis, 51 tests Vitest réussis**, puis les **13 cas appFlow** réussis. Inclut modèle (15), pont de persistance (6), rendu SSR de Réglages/thèmes (4) et les tests de capture/routage existants. Les appels IPC sont simulés dans les tests du pont ; les tests Rust ci-dessous utilisent réellement le système de fichiers.
- `cd app && npm run build` : **code 0**, `tsc --noEmit` puis Vite 5.4.21, 60 modules transformés, sortie produite. Le composant Réglages reste exporté non routé, conformément au mandat ; son typage et son rendu SSR sont vérifiés.
- `cd app/src-tauri && cargo test settings::tests --lib` : **2 passed; 0 failed**, migration/validation et aller-retour JSON avec remplacement d’un fichier existant.
- `cd app/src-tauri && cargo check` : **code 0**, profil `dev` uniquement. Trois avertissements `dead_code` : champs de Capture, `frozen::handles` (existants), `settings::initialize` (attend le raccordement du setup par l’intégrateur).
- `rustfmt --edition 2021 src/settings.rs` : code 0.
- `npm install` nécessaire dans ce worktree : 107 paquets ajoutés ; audit signale 6 vulnérabilités (3 modérées, 1 haute, 2 critiques). Aucun `audit fix --force` : pas de mise à niveau majeure hors périmètre. Aucun changement de dépendance npm commité.

## Limites explicites

La création de fenêtre/menu et le raccordement des consommateurs capture/Quick Access/export sont laissés à l’intégrateur, détaillés dans `DECISIONS_REGLAGES.md`. Le raccourci modifié est activé à la sauvegarde ; sa restauration au prochain lancement nécessite le remplacement du bloc setup par `settings::initialize`. Le lancement au démarrage est implémenté mais non exécuté ici. Le sélecteur de dossier est un champ de chemin révélé par Changer…, à valider. Pas de validation graphique réelle : interdite pendant les bancs de capture concurrents.
