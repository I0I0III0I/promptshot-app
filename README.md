# PromptShot

Outil de capture et d'annotation d'écran pour Windows 11 (équivalent de CleanShot X).
Dépôt privé. Propriétaire : I0I0III0I.

## Contenu
- `docs/cahier_des_charges_V3.md` : cahier des charges en vigueur (source du périmètre).
- `docs/checklist_features_CleanShot.md` : checklist cochée des features retenues.
- `design/promptshot-ui/` : kit prêt pour le code (tokens CSS et JSON, composants React, navigation, tests). **Source de vérité visuelle** ; voir son README pour l'intégration.
- `design/promptshot-liquid-number/` : kit ciblé et planches de référence pour la scrollbar liquide et le champ numérique à flèches ; voir `docs/MISE_A_JOUR_CONTROLES_LIQUIDES.md`.
- `design/archives/` : les deux archives originales fournies, conservées sans modification.
- `design/export-claude-design/` : références visuelles, les 4 exports HTML d'origine (Design System, Écran par feature, Parcours, Prototype).
- `design/source/` : sources extraites du prototype (template, React, scripts).
- `app/` : l'application (Tauri 2 + React). Voir `docs/ORGANISATION_PROJET.md`.
- `docs/DECISIONS_V3.md` et `docs/RETOURS_UTILISATEUR_V3.md` : décisions et retours en vigueur.
- `docs/audit-premium/` : audit premium (68 constats) et leur statut.
- `docs/RECETTE_V3.md` : **recette sur Windows réel à faire par le propriétaire** ; la V3 n'est pas close tant qu'elle n'est pas signée.

## Commandes utiles
Toutes depuis `app/` (Node, Rust et WebView2 installés). Le script `sync-ds` copie le design system dans l'app ; il est lancé automatiquement avant `dev`, `test` et `build`.

| Besoin | Commande |
|---|---|
| Installer les dépendances | `npm ci` |
| Lancer l'app en développement (Tauri + Vite) | `npm run tauri dev` |
| Interface seule dans le navigateur | `npm run dev` |
| Tests frontend (Vitest + parcours du design system) | `npm test` |
| Tous les tests (frontend puis Rust) | `npm run test:all` ; à défaut : `npm test`, puis `cargo test --lib` dans `src-tauri/` |
| Vérification des types et build frontend | `npm run build` |
| Tests et analyse Rust | `cargo test --lib` et `cargo clippy --lib` dans `src-tauri/` |
| Installeur Windows (NSIS, en français) | `npm run tauri build` → `src-tauri/target/release/bundle/nsis/` |
| Mémoire au repos | `python tests/mem.py <chemin de promptshot.exe>` |

Dans les comptes rendus des bancs (`app/tests/`), `$PROMPTSHOT_ROOT` désigne la racine du dépôt et `$PYTHON` un Python 3.12 avec Pillow, NumPy et Tk (à défaut, le `python` du PATH).

## Règles
- Aucune donnée sensible ni secret dans le dépôt.
- Le code réutilise les tokens du design system ; aucun style codé en dur.
- Décisions techniques : Tauri 2, React + TypeScript, Konva, 100 % local.
