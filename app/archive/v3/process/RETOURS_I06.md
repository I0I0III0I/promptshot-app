# Retours I06 — inventaire persistant ciblé

Périmètre de cet inventaire : demandes transmises au sous-agent HUD/épinglée et réserves explicitement lues dans `V3_I06_HANDOFF.md`. Le commentaire complet du parent n'était pas disponible ; **ce n'est pas un inventaire exhaustif de toutes les demandes utilisateur**.

| Demande | État / suite |
|---|---|
| HUD sans scrollbar, Capturer entier, réglages accessibles sur la largeur | Corrigé source ; Chromium headless640/900/1280, vision ciblée. Pas de nouveau binaire livré. |
| Retirer vide vertical sous pixels/ratios | Wrappers et rails retirés ; padding8 conservé. À900 retour à la ligne de Capturer, disposition moins compacte qu'en large. |
| Vertical/Horizontal ajusté autour du texte | Corrigé : Segmented officiel intrinsèque148.671875px, vérifié géométrie/vision. |
| HUD trop transparent | Fond DS s1 opaque ; vérifié RGB17,17,20 et vision. Windows natif restant. |
| Épinglée : extérieur transparent, deux seules surfaces barre/image | CSS corrigé et alpha0 hors surfaces mesuré. **Native `.shadow(true)` à arbitrer/retirer dans un lot autorisé** si halo DWM global ; pas qualifié ici. |
| Barre épinglée noir profond opaque | Corrigé DS #050506, sémantiques sombres, vision ; remplace ancien glass demandé. |
| Pas de trait vert image non sélectionnée ; garder accessibilité | Halo permanent supprimé ; focus-visible intérieur et repère coin conditionnel conservés. Focus natif à qualifier. |
| Exiger contrôle DS visuel à chaque changement UI | Sources exactes + vrais composants/hashes + screenshots inspectés ; référence épinglée rendue offline. AIO pas de contrôleur de référence exécuté, pas de prétention pixel-perfect. |
| Capture défilante backend | Autre agent propriétaire ; aucun scroll_capture.rs/lib.rs modifié par ce lot. |
| Images / annotations réordonnables | Réserve I06 historique non résolue, hors lot. |
| Dialogue DS Enregistrer / Ne pas enregistrer / Annuler | Référence exacte historique non identifiée ; hors lot. |
| Restaurer dernière capture → Annoter, Quit naturel | Gates I06 historiques non vérifiés ; aucun banc natif relancé ici. |

Rapport détaillé : `V3_I06_VISUAL_FEEDBACK.md`. Prochaines validations : intégrer sources sans écraser dirty, arbitrage ombre native, nouveau candidat seulement sous autorisation ; vérifier focus/DPI/transparence Windows et parcours natifs ciblés. Ne pas déclarer tout I06/V3 qualifié.
