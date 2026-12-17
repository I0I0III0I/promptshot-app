# Objectif permanent : terminer la V2 — Présenter et retrouver

## Résultat final — objectif atteint avec réserves acceptées

`RAPPORT_V2.md` livré, puis validation finale explicite de I0I0III0I : « Oui j'accepte », à la question incluant les réserves du rapport et la vérification différée de persistance des préréglages après relance. V2 clôturée avec réserves acceptées ; candidat SHA `1ba5f9ad289a66762cd3b1339b584f8043fa35056645beaa14b12566949148de`. Les tests manquants restent non exécutés, les verdicts historiques ne changent pas. Arrêt du goal V2 ; ne pas commencer V3 sans nouvelle instruction.

## Mandat
I0I0III0I demande explicitement de créer et démarrer le goal V2, comme pour la V1. La V1 est clôturée avec réserves acceptées : voir RAPPORT_V1.md et DECISIONS_V1.md. Enchaîner les étapes de PLAN_V2.md sans validation technique entre elles ; consigner les décisions dans DECISIONS_V2.md. Fin : RAPPORT_V2.md avec preuves et limites, puis validation de I0I0III0I. Ne pas commencer la V3.

## Périmètre
Référence : docs/cahier_des_charges_V3.md §3, §4 et tests d'acceptation. Background tool (20 fonds inclus, image personnelle, préréglages, Auto Balance, ratio, marges, alignement) ; fenêtre avec arrière-plan/transparente et ombre activable ; All-In-One (modes, dimensions, ratio, dernière sélection) ; historique local 30 jours ; OCR local anglais ET français, accents compris, et QR codes. Le tableau V2, §4 et test113 prévalent sur l'ancienne mention contradictoire « anglais uniquement » du §2.1, conformément au mandat final GOAL_V1.md.

## Contraintes
- Tauri 2 + React + TypeScript + Konva, local ; pas de réouverture de stack.
- Utiliser design/promptshot-ui tel quel et les modèles design/export-claude-design. Aucun nouveau composant/couleur DS ni style arbitraire sans accord. Inspecter les écrans avant intégration ; si contrat visuel absent, consigner puis avancer sur une autre tranche indépendante sans inventer.
- Une tranche cohérente à la fois : test RED puis implémentation puis tests de sortie, revue et commit ciblé sur v2. Préserver les modifications V1 déjà présentes et le staging préexistant ; aucun reset, commit global ou push sur main.
- Tous les fichiers, preuves et worktrees sous le dossier mère PromptShot. Aucune donnée de 360 Capital ; fixtures synthétiques.
- Ne pas arrêter l'application personnelle lancée pour l'utilisateur. Recettes natives sérialisées, profils privés, identité exacte des processus et cleanup vérifié. Ne pas modifier les écrans pour le confort du banc ; relever et conserver la topologie effective.
- Historique : suppression limitée aux entrées/assets appartenant à son stockage privé ; jamais de purge du dossier utilisateur, des projets .pshot ou des fichiers externes. Tests des bornes de 30 jours et de traversée de chemins.
- Aucun téléchargement ni réseau lors de l'utilisation OCR/QR. Vérifier les capacités/langues locales avant de sélectionner le moteur ; pas d'installation système de langue ni téléchargement opaque sans autorisation.
- Pas de changement registre, association installée, démarrage automatique réel, redémarrage ni installation/désinstallation hôte sans autorisation spécifique.
- Réserves V1 conservées honnêtement : environ162 Mio observés et délai éditeur acceptés, réseau reporté à la version finale éventuellement V4, contrôles Windows différés. Ne pas relancer leurs investigations ni les déclarer conformes. Pas d'autorisation de croissance mémoire illimitée ; mesurer les régressions V2 séparément. Pas de fonction V3 (flottantes/capture défilante), cloud ou vidéo.

## Autonomie et arbitrages
Décider seul des détails techniques ordinaires dans ce périmètre, documenter les choix. Demander uniquement un arbitrage métier indispensable, une nouvelle ressource DS ou une autorisation système manquante ; travailler entre-temps sur les tranches indépendantes. Pas de boucles de diagnostic sans borne : préserver le RED, diagnostiquer la cause, distinguer panne de banc et défaut produit.

## Fin vérifiable
Chaque ligne de PLAN_V2.md dispose d'une preuve et d'un statut explicite. Tests unitaires, intégration, build frontend et Rust ; projets V1 compatibles ; rendu/export confidentiel et arrière-plans cohérents ; recette native synthétique de chaque parcours V2 sur un candidat identifié par SHA256. Comparer visuellement les références et l'application en clair/sombre, clavier/focus, dimensions minimales, annulation/erreurs. L'OCR anglais et français et les QR sont vérifiés sur fixtures locales ; purge>30jours sans suppression .pshot démontrée. Non-régression capture/loupe/raccourcis/éditeur et mesures séparées des réserves V1. Aucun test manquant masqué par un résultat historique. Rapport RAPPORT_V2.md : livré, testé, écarts, réserves, non vérifié et chemin exact de lancement. Si une condition ne peut être satisfaite, état bloqué ou réserve soumise à I0I0III0I, pas de clôture fictive. S'arrêter après rapport final et demander la validation V2, sans V3.
