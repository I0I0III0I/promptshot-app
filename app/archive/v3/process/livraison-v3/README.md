# I06 — candidat à validation manuelle, jamais livraison validée

Double-cliquer **`Lancer-I06.cmd`** pour l'essai utilisateur uniquement. **Ne pas lancer directement l'EXE.** Aucun nouveau build ni essai natif automatique n'est autorisé ici. Ce lanceur reprend la recette I05 avec le hash et le namespace exacts I06 ; il n'a pas été exécuté : son premier lancement applicatif reste l'essai manuel utilisateur.

## Essai ciblé Restaurer → Annoter

1. Afficher uniquement du contenu **SYNTH non confidentiel**, sans document personnel. Fermer volontairement les autres sessions PromptShot pour éviter toute ambiguïté d'icône ; le lanceur ne tue aucun processus.
2. Démarrer le `.cmd`, garder sa console ouverte. L'icône PromptShot apparaît près de l'horloge, éventuellement sous **^**. Créer volontairement une capture synthétique depuis le menu tray (aucune capture au démarrage).
3. Fermer la carte Quick, puis choisir exactement **Restaurer la dernière capture** dans le menu tray. Vérifier image et dimensions revenues ; **un nouvel identifiant n'est pas requis**. Cette route est distincte du bouton Restaurer de l'Historique.
4. Sur la carte restaurée, choisir **Annoter** : vérifier éditeur visible/utilisable et carte Quick consommée. Noter tout blocage sans relancer de banc.
5. Fermer/résoudre uniquement les documents SYNTH ouverts, puis choisir **Quitter PromptShot** au tray. Noter la sortie et le reçu `exit.json` ; ne pas fermer simplement la console pour quitter.

## Isolation et réserves

- Chaque lancement crée `app/tests/out/v3-user-launch-i06/sessions/<date-guid>/` : `config/settings.json`, `trace/`, `exports/`, `private-temp/`. Le candidat réserve lui-même les profils `trace/webview-data` et `trace/webview-data/EditorWebView`, ainsi que l'historique `trace/history-data/history-v1` ; le lanceur ne précrée pas ces feuilles réservées. Aucune configuration personnelle réutilisée.
- Le lanceur vérifie le SHA256 et refuse le namespace I06 déjà occupé. Aucun argument de capture, sender, CDP, installation ou modification du registre. Ne pas activer le démarrage automatique.
- **Diagnostics conservés** : la garde privée `PROMPTSHOT_TEST_OUT` peut enregistrer les pixels des captures volontaires en plus de l'historique. L'isolation n'est pas une promesse de confidentialité ou de zéro réseau. **Pas de données personnelles/confidentielles.** Les sessions précédentes restent conservées.
- Preuves I06 déjà acquises : frontend **1091/1091 PASS** ; capture/épingler/fermer/Annoter initial/Agrandir observés ; restauration Quick avec dimensions et métadonnées observée. Deux arrêts de banc ne démontrent pas un défaut produit. **Annoter après restauration et Quit naturel restent NON vérifiés** ; ce lanceur ne les qualifie pas.
- **Dialogue DS non livré**, confirmation native protectrice conservée ; **ordre des images fixe sous les annotations**. Gestes du nouveau modèle, save/reopen `.pshot`, export PNG et autres usages ne sont pas tous qualifiés nativement. Pas de validation globale, ni de livraison sûre pour usage personnel.

EXE : `app/tests/out/v3-integrated-06/cargo-target/release/promptshot.exe`.
SHA256 : `fc150df5dbf5f3b7dc446513306c521e0d5220c2b098e5c89798242765983ff7`.
Namespace : `dev.promptshot.qa.v3.integrated06.169536fe3578497db0cb59ad6501abc8`.
Rapport : `app/V3_I06_HANDOFF.md`. Les notes ci-dessous sont historiques, non des instructions I06.

---

# Historique I05 — candidat essayable à cette étape

> **Note historique avant autorisation de l'essai manuel : I06 bloqué, aucun lanceur alors publié.** Reprise ciblée autorisée sur le même EXE : test obsolète réparé, frontend **1091/1091 PASS** ; menu exact **Restaurer la dernière capture** actionné et carte revenue, mais STOP sur une assertion de banc exigeant un nouvel ID alors que la même carte `id=1` revient. Annoter après restauration et Quit naturel non atteints ; aucune nouvelle correction/campagne après ce STOP. Les PASS antérieurs épingler/fermer/Annoter/agrandir sont conservés. Aucun rebuild ni changement produit. Preuves : `app/V3_I06_HANDOFF.md` et `app/tests/out/v3-i06-targeted/`. Ordre images fixe, dialogue DS en attente de référence utilisateur, usages natifs non observés restent réservés. Les instructions I05 ci-dessous restent historiques et ne valident pas I06.

Double-cliquer **`Lancer-I05.cmd`**. Candidat privé neuf ; aucune installation ni remplacement de l'application personnelle. Fermer d'abord toute autre session PromptShot pour éviter les ambiguïtés d'icône/raccourci. Le lanceur refuse un namespace I05 déjà occupé et contrôle le SHA256 exact.

- **Vérifié sur I05** : capture SYNTH 640×480 (tous pixels exacts), vrai Annoter, éditeur natif visible et contrôle PNG actif, fermeture par la vraie croix avec abandon du seul document SYNTH, puis vrai menu Quitter et sortie naturelle 0. Une seule campagne, aucune relance.
- **Périmètre** : ce smoke ne valide pas les 13 retours. Save/reopen `.pshot`, gestes flèche/calques/marge, esthétique/verre et transfert multi-écrans ne sont pas requalifiés sur I05. L'auto-scroll conserve sa limite de queues partielles identiques ; Double→Courbe conserve sa perte de double tête. Essai utilisateur ciblé proposé, pas validation complète.
- **SYNTH non confidentiel exclusivement** : les traces privées activées par la garde peuvent conserver automatiquement les pixels des captures volontaires, en plus de l'historique. Aucun contenu personnel/360 Capital. Pas de capture au démarrage ni de CDP dans le lanceur.
- Chaque lancement réserve une feuille neuve `app/tests/out/v3-user-launch-i05/sessions/` : configuration, historique, profils WebView et temporaires privés. Ne pas activer le démarrage automatique. Aucun registre ni association modifiés par le lanceur.
- L'application démarre dans la **zone de notification près de l'horloge**, parfois sous **^** ; menu Réglages… / Historique… / Zone. Quitter : fermer/résoudre les éditeurs, puis **Quitter PromptShot**. Fermer Réglages ne quitte pas l'app ; garder la console du lanceur jusqu'à la fin.
- Lanceur adapté de la recette I03, analysé par le parseur PowerShell et lié au hash/namespace I05. **La campagne native a utilisé le banc Job possédé, pas ce `.cmd` ; aucun second lancement n'a été dépensé pour le lanceur.** Son premier double-clic réel reste un essai utilisateur.

SHA256 EXE I05 : `6698f1ac33e995aaabad38594bb292e0f546c5c9a3aaa4cececfb092ed83b32e`.
Rapport et limites : `app/V3_I05_HANDOFF.md`. Les anciennes versions restent intactes ; ne pas les confondre avec I05.

---

## Ancienne recette I03 conservée

Double-cliquer **`Lancer-I03.cmd`** dans ce dossier. Aucun droit administrateur ni installation requis ; Windows PowerShell et WebView2 déjà présents sont utilisés. Garder l'ensemble du projet à son emplacement actuel : ce candidat QA n'est pas portable.

- Le lanceur vérifie le SHA256 du candidat figé, refuse une session I03 déjà ouverte, puis crée une nouvelle feuille sous `app/tests/out/v3-user-launch/sessions/` : réglages, historique, profils WebView, exports et temporaire privés. Les anciennes feuilles sont conservées, jamais réutilisées.
- Au départ l'application reste dans la **zone de notification près de l'horloge**, éventuellement sous **^**. Son icône porte le nom **PromptShot**. Ouvrir son menu puis **Réglages…** ou **Historique…** pour afficher une fenêtre. L'icône n'est pas renommée QA : ne pas la confondre avec l'application personnelle si celle-ci est aussi ouverte.
- **Aucune capture ni injection d'image au lancement.** Pas de CDP. Le raccourci privé est `Ctrl+Alt+Shift+F24` ; utiliser plutôt le menu tray pour l'essai.
- **Contenu synthétique/non confidentiel uniquement.** L'isolation privée requiert `PROMPTSHOT_TEST_OUT`, qui active aussi les traces produit. Une capture demandée volontairement peut enregistrer automatiquement ses pixels dans ces traces, en plus de l'historique. Ce n'est donc PAS un mode « aucune copie diagnostique » et ne convient pas aux documents personnels/360 Capital. Ne pas désactiver cette garde pour contourner la limite.
- Pour quitter : fermer/sauvegarder les éditeurs, puis menu tray **Quitter PromptShot**. Fermer simplement Réglages ne quitte pas l'application. Le lanceur attend la sortie et conserve `launch.json` / `exit.json`. Fermer sa console n'est pas la procédure de sortie ; il n'arrête aucun processus de force.
- Aucun remplacement de l'application personnelle, association, raccourci système ou écriture au registre par le lanceur. Ne pas activer « lancement au démarrage » pendant cet essai QA. Ne pas lancer deux fois simultanément.

Les erreurs de hash, candidat absent ou session existante sont affichées dans la console. Ne pas double-cliquer directement l'EXE ni relancer les anciens runners de campagne. Vérification réelle et réserves : `app/V3_USER_LAUNCH.md`.
