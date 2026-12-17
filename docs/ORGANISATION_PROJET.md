# Organisation du projet

Tout le projet reste sous `C:\Users\<utilisateur>\Documents\PromptShot` : pas de dossier frère.

| Dossier | Contenu |
|---|---|
| `app/` | L'application : `src/` (React), `src-tauri/` (Rust), `tests/` (bancs et fixtures), `scripts/` |
| `app/archive/` | Comptes rendus de processus des V1, V2 et V3 (historique, ne plus modifier) |
| `docs/` | Cahier des charges, décisions et retours en vigueur, audit premium |
| `design/` | Design system `promptshot-ui` (source de vérité visuelle), maquettes et leurs sources |
| `livraison/` | Dernier installeur généré (ignoré par Git) |

## Règles

- Branche de travail : `v3`. Rien n'est poussé sans demande explicite.
- Worktrees temporaires des agents : `.claude/worktrees/`, supprimés une fois fusionnés.
- Sorties de tests et caches (`target*/`, `app/tests/out/`, `dist/`) : jamais versionnés, régénérables.
- Le prototype de l'étape 0 reste sur la branche `etape0-prototype`.
