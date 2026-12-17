# V3 — retour utilisateur sur l'itération I03, reprise de développement

Statut : NON VALIDÉ par I0I0III0I. Chaque critère est repris, avec ses étapes de vérification, dans la recette sur Windows réel `docs/RECETTE_V3.md`. Le rapport I03 décrit des preuves techniques partielles, pas une acceptation UX. Le retour utilisateur prime pour les critères ci-dessous. Ne pas classer un défaut rapporté comme externe sans reproduction. Aucun processus de son essai à fermer ni remplacer sans accord. Organisation : un agent coordinateur (répartition et relecture, sans code) et des agents d'exécution, deux simultanés au plus par défaut.

## Critères demandés, traçabilité 1–13
1. Retournements : icônes actuellement identiques ; différencier horizontal/vertical (interprétation évidente de la répétition « verticale » dans le message). Ne pas inverser les actions.
2. Calques : glisser-déposer dans la liste pour changer ordre avant/arrière ; sélection et undo/redo cohérents, persistance projet.
3. Marge : curseur fluide pendant drag ; mesurer/reproduire la latence, pas seulement vérifier valeur finale.
4. Flèche : courbure ajustable en tirant milieu ; deux extrémités déplaçables séparément, orientation/undo/projet préservés.
5. Flèche : tête pointue propre même forte épaisseur ; rectangle du corps ne dépasse pas de la pointe, vérifier styles concernés.
6. Sélection zone : Maj/Espace ne fonctionnent pas ou affordance incompréhensible ; examiner contrat existant, rétablir comportement et aide visible, pas deviner événements envoyés par utilisateur.
7. Réglages : croix doit fermer effectivement fenêtre sans quitter l'app ni perdre réglages validés.
8. Défilement : acquisition AUTOMATIQUE pendant scroll utilisateur, assemblage automatique ; ne pas demander acquisitions et chevauchement manuels. Mode assisté I03 n'est pas conforme à cette attente. Prototyper bout en bout et limites avant architecture lourde ; pas faux support universel.
9. Deux écrans : une seule barre de choix sur principal ; une seule sélection active sur dernier écran cliqué. Ne pas confondre overlays opaques nécessaires au gel et duplication de contrôles/zone. Tester transitions/DPI disponibles.
10. Flottante : drag taille casse affichage ; clic traversant sans récupération compréhensible ; bordure transparente déroutante, remplacement souhaité par verre dépoli dynamique. Garantir retour au mode interactif hors surface traversante, sans dépendre de connaissances cachées ; respecter accessibilité/contraste/design. Effet verre demandé explicitement, pas nouvelle refonte générale.
11. Flèches clavier flottante : « focus » incompris, comportement ne marche pas selon utilisateur. Cliquer l'image doit activer clavier clairement ; ne pas capturer les flèches globalement ni interférer sliders/texte. Consigne utilisateur sans jargon.
12. Choix police texte demandé. Pastilles compteurs 1,2,3 jugées peu satisfaisantes ; révision individuelle explicitement PLUS TARD, pas refonte maintenant.
13. Noms par défaut de TOUS fichiers créés : PromptShot + date/heure/seconde, PNG/JPG/.pshot et autres sorties ; utiliser caractères Windows valides (ex. PromptShot - 2026-11-04 10-45-32.png), extension correcte, aucun écrasement silencieux lors collision même seconde, renommage libre. Vérifier dialogue et export rapide.

## Ordre et décision de lancement
Lot A prioritaire : flottante récupérable/drag taille/clavier + fermeture Réglages (7,10,11). Écrivain exclusif pinned et Settings, pas lib/tray partagé sans coordination. Reproductions et tests de vraie géométrie/interactions avant conclusions.
Lot B en parallèle : prototype borné défilement automatique (8), nouvelles preuves séparées, aucune modification produit partagée tant que contrat non établi. Le risque principal doit être testé maintenant plutôt que repoussé derrière polish.
Ensuite : sélection multi-écrans/Maj/Espace (6,9), éditeur gestes/rendu/fluidité (1–5), police/noms (12–13). Toutes demandes conservées, pas de clôture sur seuls lots A/B.

## Discipline
Préserver base dirty/staging et tous candidats/preuves existants ; pas commit/push/reset/install/registre ou contenu privé. Sources/fixtures/banc sous dossier mère. Aucun test bureau tant que session utilisateur potentiellement ouverte : lecture/diagnostic source et tests isolés hors desktop seulement, native à coordonner. Mesures et catégories BUG PRODUIT / LIMITE CIBLE / PANNE BANC / NON VÉRIFIÉ. Deux diagnostics sans progrès entraînent décision, pas boucle. Pas de validation finale implicite.
