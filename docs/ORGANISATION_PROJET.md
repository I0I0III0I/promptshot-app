# Un seul dossier mère pour PromptShot

Règle demandée par I0I0III0I : tous les fichiers de travail du projet restent sous
`C:\Users\<utilisateur>\Documents\PromptShot` ; ne pas créer de dossiers frères pour les agents.

- `app/` : application et bancs de tests.
- `docs/` : cahier des charges et documentation.
- `design/` : design system et références graphiques.
- `prototypes/` : prototype initial conservé.
- `.worktrees/<feature>/` : espaces Git isolés pour le travail parallèle des agents.
  Ce dossier local est ignoré par Git dans le dépôt principal pour éviter d'embarquer des copies du projet.
- `.worktrees/reglages-residual/` : résidu de l'ancien espace réglages, conservé sans suppression ;
  ce n'est plus un worktree enregistré. Ne pas le confondre avec une version active de l'application.

Les espaces `arrow`, `crop`, `editor-lifetime`, `random-pixel`, `strokes` et `text`
ont été déplacés avec `git worktree move`. HEAD, statut et différences Git de chacun
ont été comparés avant/après ; les modifications en cours du dépôt principal sont conservées.
Aucun changement fonctionnel, aucune fusion et aucun push ne sont associés à ce rangement.

Pour les prochains agents, créer les worktrees dans `.worktrees/` dès le départ.
Les anciens chemins `C:\Users\<utilisateur>\Documents\PromptShot-wt-*` présents dans des
comptes rendus historiques ne sont plus les chemins actifs ; consulter `git worktree list`.
