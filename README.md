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
- `references/` : captures de style (ne pas y mettre de données réelles de 360 Capital).
- `src/` : code (à venir).

## Règles
- Aucune donnée sensible ni secret dans le dépôt.
- Le code réutilise les tokens du design system ; aucun style codé en dur.
- Décisions techniques : Tauri 2, React + TypeScript, Konva, 100 % local.
