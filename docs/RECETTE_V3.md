# Recette V3 sur Windows réel

Checklist de recette à dérouler par le propriétaire (I0I0III0I) sur un vrai bureau Windows 11, avec l'application **installée par l'installeur** (pas lancée depuis les sources). Tant que cette page n'est pas signée en bas, la V3 n'est pas close.

Elle regroupe tout ce qui n'a jamais été vérifié sur le vrai bureau :

- **A.** les 13 retours utilisateur encore « NON VALIDÉ » (`docs/RETOURS_UTILISATEUR_V3.md`) ;
- **B.** les 5 points de l'audit premium « corrigés dans le code, à confirmer sur Windows réel » (`docs/audit-premium/AUDIT_PREMIUM.md`) ;
- **C.** les tests d'acceptation du cahier des charges (`docs/cahier_des_charges_V3.md`, §7) ;
- **D.** les points jamais testés sur le bureau : DPI, multi-écrans, Mica, glisser-déposer, lecteur d'écran, mémoire et latence.

## Mode d'emploi

- Cocher **OK** si le résultat obtenu correspond exactement au résultat attendu, **KO** sinon. En cas de KO, noter dans « Remarque » ce qui a été vu (et, si possible, joindre une capture dans `references/`, sans aucune donnée réelle).
- Un point qui n'a pas pu être fait (matériel absent, par exemple un seul écran) reste non coché, avec la raison en remarque : il ne compte pas comme OK.
- Raccourci par défaut de la capture tout-en-un : `Ctrl + Maj + S` (modifiable dans Réglages › Raccourcis). Le menu de notification est l'icône PromptShot dans la zone de notification de la barre des tâches.

## Préparation

1. Générer l'installeur depuis `app/` : `npm ci`, puis `npm run tauri build`. L'installeur est produit dans `app/src-tauri/target/release/bundle/nsis/` (le copier dans `livraison/` si besoin).
2. Désinstaller toute version précédente de PromptShot, puis installer cette version.
3. Renseigner la configuration de la recette :

| Élément | Valeur |
|---|---|
| Date de la recette | |
| Version / commit de l'installeur | |
| Version de Windows 11 | |
| Écrans (nombre, définition, échelle, position) | |
| Langues de reconnaissance OCR installées (Paramètres › Heure et langue) | |

---

## A. Retours utilisateur (1 à 13)

### U1 — Retournements horizontal et vertical différenciés
- Étapes : ouvrir une capture dans l'éditeur ; repérer les deux boutons de retournement ; survoler chacun, puis cliquer chacun sur une image asymétrique (texte).
- Attendu : les deux icônes sont visiblement différentes ; « horizontal » inverse gauche-droite, « vertical » inverse haut-bas ; Annuler (`Ctrl + Z`) rétablit l'image.
- [ ] OK  [ ] KO — Remarque :

### U2 — Ordre des calques par glisser-déposer
- Étapes : poser 3 annotations qui se chevauchent ; dans la liste des calques, glisser la dernière tout en haut ; annuler, rétablir ; enregistrer en `.pshot`, fermer, rouvrir.
- Attendu : l'ordre avant/arrière suit la liste ; la sélection reste sur l'objet déplacé ; Annuler/Rétablir restaurent l'ordre ; l'ordre est conservé après réouverture.
- [ ] OK  [ ] KO — Remarque :

### U3 — Curseur de marge fluide
- Étapes : ouvrir l'outil Arrière-plan ; faire glisser le curseur de marge lentement puis rapidement, sur une capture plein écran.
- Attendu : l'aperçu suit le curseur sans saccade ni retard perceptible pendant tout le glisser (pas seulement à la fin) ; un seul Annuler revient à la marge de départ.
- [ ] OK  [ ] KO — Remarque :

### U4 — Flèche : courbure et extrémités
- Étapes : tracer une flèche ; tirer sa poignée du milieu ; déplacer séparément le départ puis la pointe ; annuler ; enregistrer en `.pshot` et rouvrir.
- Attendu : la courbure suit la poignée du milieu ; chaque extrémité se déplace seule sans retourner la flèche ; Annuler restaure chaque étape ; la flèche courbe est identique après réouverture.
- [ ] OK  [ ] KO — Remarque :

### U5 — Pointe de flèche propre à forte épaisseur
- Étapes : tracer des flèches à l'épaisseur maximale, dans chaque style, droites et courbes ; zoomer à 400 % ; exporter en PNG et comparer.
- Attendu : pointe nette et effilée ; le corps ne dépasse jamais de la pointe ; rendu identique entre l'écran et le PNG.
- [ ] OK  [ ] KO — Remarque :

### U6 — Sélection de zone : Maj et Espace
- Étapes : lancer une capture de zone ; tracer en maintenant `Maj` ; puis, pendant le tracé, maintenir `Espace` et bouger la souris.
- Attendu : `Maj` contraint la sélection (carré) ; `Espace` déplace la sélection entière ; une aide visible à l'écran indique ces deux touches.
- [ ] OK  [ ] KO — Remarque :

### U7 — Fermer les Réglages avec la croix
- Étapes : ouvrir les Réglages ; modifier un réglage et attendre qu'il soit appliqué ; cliquer la croix ; rouvrir les Réglages depuis le menu de notification.
- Attendu : la fenêtre se ferme ; l'application reste active (icône toujours présente) ; le réglage modifié est conservé.
- [ ] OK  [ ] KO — Remarque :

### U8 — Défilement automatique
- Étapes : lancer une capture défilante sur une page web longue ; faire défiler soi-même à la molette jusqu'en bas ; arrêter. Refaire en horizontal sur un contenu large.
- Attendu : les images sont prises et assemblées automatiquement pendant le défilement, sans demander d'acquisitions ni de chevauchement manuels ; le résultat ne contient ni bande dupliquée ni trou.
- [ ] OK  [ ] KO — Remarque :

### U9 — Deux écrans : une seule barre, une seule sélection
- Étapes : avec 2 écrans, lancer la capture ; cliquer sur l'écran secondaire, puis sur le principal.
- Attendu : une seule barre de choix, sur l'écran principal (décision C10) ; une seule sélection active, sur le dernier écran cliqué ; aucun contrôle en double.
- [ ] OK  [ ] KO — Remarque :

### U10 — Capture flottante : taille, récupération, bordure
- Étapes : épingler une capture ; la redimensionner en tirant un coin ; la déplacer ; chercher un moyen de la rendre « traversante ».
- Attendu : l'image reste nette et entière pendant et après le redimensionnement ; aucun clic traversant (retiré le 4 novembre), donc aucun état dont on ne sait pas sortir ; plus de bordure transparente déroutante ; contraste lisible en thème clair et sombre.
- [ ] OK  [ ] KO — Remarque :

### U11 — Flottante : déplacement aux flèches du clavier
- Étapes : cliquer sur une capture flottante, puis appuyer sur les flèches ; cliquer ensuite dans une autre application (traitement de texte) et appuyer sur les flèches.
- Attendu : après un clic sur l'image, les flèches la déplacent, et la consigne affichée est compréhensible sans jargon ; dans l'autre application, les flèches agissent normalement (pas de capture globale des flèches).
- [ ] OK  [ ] KO — Remarque :

### U12 — Choix de la police du texte
- Étapes : ajouter un texte dans l'éditeur ; changer de police dans l'inspecteur ; exporter en PNG ; enregistrer en `.pshot` et rouvrir.
- Attendu : la police choisie s'applique à l'écran, dans le PNG et après réouverture. (La révision des pastilles numérotées est prévue plus tard : hors recette.)
- [ ] OK  [ ] KO — Remarque :

### U13 — Noms de fichiers par défaut
- Étapes : enregistrer (dialogue) puis exporter rapidement en PNG, JPG et `.pshot` ; faire deux exports dans la même seconde ; renommer un fichier dans le dialogue.
- Attendu : noms de la forme `PromptShot - 2026-12-17 10-45-32.png`, extension correcte pour chaque format ; aucun écrasement silencieux en cas de collision (suffixe ou demande) ; le renommage libre est respecté.
- [ ] OK  [ ] KO — Remarque :

---

## B. Points de l'audit premium à confirmer sur Windows réel

### R1 — Flottante au pixel près selon le DPI (C3)
- Étapes : à 100 %, 150 % puis 200 % d'échelle, capturer une zone contenant du texte fin et l'épingler.
- Attendu : à « 100 % », la flottante a exactement la taille de la zone capturée, apparaît à son emplacement et le texte est aussi net que l'original (aucun flou de mise à l'échelle).
- [ ] OK  [ ] KO — Remarque :

### R2 — Son, animations et flash de capture (C9)
- Étapes : faire une capture de zone, de fenêtre, plein écran, au minuteur et défilante, son de capture activé ; puis le désactiver (Réglages › Capture) ; activer « Réduire les animations » de Windows et recommencer.
- Attendu : un déclic discret à chaque capture effective (jamais à l'ouverture de l'overlay), respectant le volume et la coupure des sons système ; aucun son une fois désactivé ; apparitions et disparitions animées, réduites quand Windows le demande.
- [ ] OK  [ ] KO — Remarque :

### R3 — Menu de notification et dialogues natifs (S3, S10)
- Étapes : clic droit sur l'icône de notification, en thème Windows clair puis sombre ; utiliser chaque entrée (Défilante, Copier du texte, Épingler la dernière…) ; fermer un éditeur modifié pour déclencher le dialogue d'enregistrement.
- Attendu : icônes lisibles et raccourcis affichés dans les deux thèmes ; chaque entrée fait ce qu'elle annonce ; dialogues aux boutons nommés, titres cohérents, en français.
- [ ] OK  [ ] KO — Remarque :

### R4 — Minuteur en mode Fenêtre (C6)
- Étapes : dans la capture tout-en-un, choisir Fenêtre et un minuteur de 3 s ; lancer, puis ouvrir un menu dans la fenêtre visée avant la fin.
- Attendu : le compte à rebours s'affiche, puis la fenêtre est capturée à l'échéance, menu ouvert compris.
- [ ] OK  [ ] KO — Remarque :

### R5 — Surlignage OCR avec le vrai moteur (E15)
- Étapes : ouvrir dans l'éditeur une capture contenant du texte français accentué et de l'anglais ; lancer la reconnaissance de texte.
- Attendu : le texte est reconnu automatiquement, les zones reconnues sont surlignées au bon endroit, à toutes les échelles d'écran ; la copie restitue les accents.
- [ ] OK  [ ] KO — Remarque :

---

## C. Tests d'acceptation du cahier des charges (§7)

### T1 — Capture exacte sur 2 écrans d'échelles différentes
- Étapes : 2 écrans, l'un à 100 %, l'autre à 150 % ; capturer une zone sur chaque écran, puis une zone à cheval sur les deux ; ouvrir le PNG à 100 %.
- Attendu : l'image est en résolution physique, sans flou, décalage ni bande noire, y compris à la jonction des écrans.
- [ ] OK  [ ] KO — Remarque :

### T2 — Chaque outil sur une capture réelle, puis collage dans un chat IA
- Étapes : sur une capture réelle, utiliser chaque outil retenu (recadrage, pixelisation, flèche, flou, spotlight, compteur, crayon, surligneur, rectangles, ligne, ellipse, texte) ; copier ; coller dans un chat IA.
- Attendu : chaque outil fonctionne ; l'image collée est identique à l'éditeur.
- [ ] OK  [ ] KO — Remarque :

### T3 — `.pshot` rouvert après redémarrage de Windows
- Étapes : enregistrer une capture annotée en `.pshot` ; redémarrer Windows ; double-cliquer sur le fichier ; modifier puis supprimer une annotation ; enregistrer.
- Attendu : le double-clic ouvre l'éditeur ; toutes les annotations sont modifiables ; le fichier a son icône propre ; l'enregistrement réussit.
- [ ] OK  [ ] KO — Remarque :

### T4 — OCR français et anglais
- Étapes : capturer un texte français accentué (é, è, à, ç, œ) puis un texte anglais ; utiliser « Copier du texte » ; coller dans un éditeur de texte.
- Attendu : les deux textes sont transcrits correctement, accents compris (moteur Windows, français puis anglais selon les langues installées).
- [ ] OK  [ ] KO — Remarque :

### T5 — Historique de 30 jours après redémarrage
- Étapes : faire quelques captures ; redémarrer Windows ; ouvrir l'Historique. Pour la purge : avancer la date de Windows de 31 jours (ou utiliser une capture datée de plus de 30 jours), relancer l'application, puis remettre la date.
- Attendu : après redémarrage, l'historique est intact ; une capture de plus de 30 jours est supprimée automatiquement ; un `.pshot` enregistré par l'utilisateur n'est jamais supprimé.
- [ ] OK  [ ] KO — Remarque :

### T6 — Glisser-déposer de l'accès rapide vers 3 applications
- Étapes : depuis la carte d'accès rapide, glisser la capture vers l'Explorateur, vers un traitement de texte (Word ou WordPad) et vers un navigateur (chat IA ou messagerie web).
- Attendu : l'image est déposée correctement dans les 3 applications.
- [ ] OK  [ ] KO — Remarque :

### T7 — Aucun appel réseau
- Étapes : ouvrir le Moniteur de ressources (onglet Réseau) ou TCPView ; utiliser l'application 10 minutes (captures, éditeur, OCR, historique, réglages, export).
- Attendu : aucune connexion réseau ouverte par `promptshot.exe` ni par ses processus WebView2.
- [ ] OK  [ ] KO — Remarque :

### T8 — Installation et désinstallation propres
- Étapes : installer ; vérifier le menu Démarrer, l'association `.pshot`, l'installeur en français et à la marque ; désinstaller depuis Paramètres › Applications.
- Attendu : installation sans erreur ; à la désinstallation, plus de raccourci, plus d'association `.pshot`, plus de dossier d'installation ; les captures et `.pshot` de l'utilisateur sont conservés. (Installeur non signé tant que le certificat n'est pas fourni : l'avertissement SmartScreen est attendu.)
- [ ] OK  [ ] KO — Remarque :

---

## D. Points jamais testés sur le bureau

### D1 — Échelles 100 %, 150 % et 200 %
- Étapes : à chaque échelle (Paramètres › Écran), faire une capture de zone, ouvrir l'éditeur, les Réglages, l'Historique et une flottante.
- Attendu : interfaces nettes et à la bonne taille ; captures en résolution physique ; aucune fenêtre coupée ni décalée.
- [ ] 100 % OK  [ ] 150 % OK  [ ] 200 % OK  [ ] KO — Remarque :

### D2 — Multi-écrans avec origines négatives
- Étapes : placer l'écran secondaire à gauche puis au-dessus du principal (coordonnées négatives), avec des échelles différentes ; capturer sur chaque écran, en plein écran et en zone ; épingler une capture sur l'écran secondaire.
- Attendu : la sélection suit exactement la souris ; l'image capturée correspond à la zone tracée ; la flottante apparaît au bon endroit.
- [ ] OK  [ ] KO — Remarque :

### D3 — Mica et ombres de fenêtre
- Étapes : ouvrir les Réglages au-dessus d'un fond d'écran coloré ; ouvrir la capture tout-en-un, l'accès rapide et une flottante.
- Attendu : effet Mica sur la barre latérale des Réglages seulement (décision D-C8) ; barres de capture, accès rapide et flottantes avec la matière commune et leur ombre, sans bordure blanche parasite.
- [ ] OK  [ ] KO — Remarque :

### D4 — Glisser-déposer depuis l'éditeur, l'Historique et la flottante
- Étapes : glisser l'image vers une autre application depuis le bouton « Glisser » de l'éditeur, depuis une vignette de l'Historique et depuis une flottante ; glisser une image de l'Explorateur dans l'éditeur.
- Attendu : chaque glisser dépose l'image ; le dépôt dans l'éditeur l'ajoute comme image supplémentaire.
- [ ] OK  [ ] KO — Remarque :

### D5 — Lecteur d'écran (Narrateur)
- Étapes : activer le Narrateur (`Ctrl + Win + Entrée`) ; parcourir au clavier (`Tab`) les Réglages, l'éditeur et l'Historique.
- Attendu : chaque bouton et champ est annoncé avec un nom français compréhensible ; le focus est visible ; tout est utilisable au clavier.
- [ ] OK  [ ] KO — Remarque :

### D6 — Mémoire au repos inférieure à 150 Mo
- Étapes : lancer l'application installée sans rien ouvrir, attendre 1 minute, lire la colonne « Mémoire » du Gestionnaire des tâches (processus PromptShot et ses processus WebView2 additionnés), ou lancer `python app/tests/mem.py "<chemin de promptshot.exe installé>"`. Refaire après une capture et la fermeture de l'éditeur.
- Attendu : moins de 150 Mo au repos, dans les deux cas (dernière mesure : 150 Mo, S14).
- [ ] OK  [ ] KO — Valeur mesurée : ______ Mo — Remarque :

### D7 — Latence (cahier §4)
- Étapes : appuyer sur `Ctrl + Maj + S` et observer l'apparition de l'écran figé ; ouvrir l'éditeur depuis l'accès rapide ; annoter une capture 4K (dessin continu au crayon, déplacement d'annotations).
- Attendu : écran figé en moins de 300 ms (perçu comme immédiat) ; éditeur ouvert en moins de 500 ms ; édition fluide en 4K.
- [ ] OK  [ ] KO — Remarque :

---

## Synthèse

| Section | Points | OK | KO | Non faits |
|---|---|---|---|---|
| A. Retours utilisateur | 13 | | | |
| B. Audit premium à confirmer | 5 | | | |
| C. Acceptation du cahier (§7) | 8 | | | |
| D. Jamais testés | 7 | | | |

Points KO à corriger avant clôture :

-

## Signature du propriétaire

- [ ] Je valide la V3 : tous les points ci-dessus sont OK, ou les KO restants sont acceptés et listés ci-dessus.
- [ ] Je ne valide pas la V3 : les KO listés doivent être corrigés, puis une nouvelle recette faite.

Nom : I0I0III0I

Date :

Signature :
