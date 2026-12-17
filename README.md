# PromptShot

Outil de capture et d'annotation d'écran pour Windows 11 (équivalent de CleanShot X).
Dépôt privé. Propriétaire : I0I0III0I.

## Contenu
- `docs/cahier_des_charges_V3.md` : cahier des charges en vigueur (source du périmètre).
- `docs/checklist_features_CleanShot.md` : checklist cochée des features retenues.
- `design/promptshot-ui/` : kit prêt pour le code (tokens CSS et JSON, composants React, navigation, tests). **Source de vérité visuelle** ; voir son README pour l'intégration.
- `design/export-claude-design/` : références visuelles, les 4 exports HTML d'origine (Design System, Écran par feature, Parcours, Prototype).
- `design/source/` : sources extraites du prototype (template, React, scripts).
- `app/` : l'application (Tauri 2 + React). Voir `docs/ORGANISATION_PROJET.md`.
- `docs/DECISIONS_V3.md` et `docs/RETOURS_UTILISATEUR_V3.md` : décisions et retours en vigueur.
- `docs/audit-premium/` : audit premium (68 constats) et leur statut.

## Règles
- Aucune donnée sensible ni secret dans le dépôt.
- Le code réutilise les tokens du design system ; aucun style codé en dur.
- Décisions techniques : Tauri 2, React + TypeScript, Konva, 100 % local.
