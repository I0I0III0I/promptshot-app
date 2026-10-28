# Cahier des charges : outil de capture et d'annotation Windows (nom de travail : « PromptShot »)

Version : 3.0, 28/10/2026. Remplace les versions 1.0 et 2.0.
Source du périmètre : checklist cochée par I0I0III0I (68 features retenues sur 122, tirée de cleanshot.com/features), plus trois ajouts décidés le 28/10/2026 : fichier de projet éditable, OCR en anglais uniquement, historique de 30 jours.
Propriétaire : I0I0III0I (arbitrages métier). Réalisation : agents de code.
Décisions techniques inchangées : Tauri 2 (Rust + WebView2), React + TypeScript, Konva pour le canevas, 100 % local. Repli Electron seulement si l'étape 0 échoue.

---

## 1. Objectif
Un équivalent Windows de CleanShot X : capturer, annoter, partager vite, avec une finition « premium ». Interface en français, prête pour la traduction.

## 2. Périmètre retenu

### 2.1 Retenu

**Annotate**
- Interface moderne et simple, éditeur rapide et fluide, mode sombre et clair.
- Options de partage multiples, bouton « Drag me » (glisser l'image vers une autre app).
- Rotation et retournement, recadrage et redimensionnement.
- Outils : Crop (ratio au choix, magnétisme aux bords), Pixelate (aléatoire), Arrow (4 styles dont courbe, courbure modifiable), Blur, Spotlight, Counter (pastilles numérotées), Pencil (lissage), Highlighter (détection de taille du texte), Rectangle plein, Rectangle, Line, Ellipse, Text (7 styles).
- Palette de couleurs : pipette à l'écran + couleurs favorites.
- Combiner plusieurs images en une (glisser-déposer dans l'éditeur).
- **Fichier de projet éditable (ajouté)** : enregistrer une capture annotée dans un fichier de projet propre à l'app (extension de travail `.pshot`), qui conserve l'image d'origine et chaque annotation comme objet modifiable. Rouvrir le fichier permet de retoucher, déplacer ou supprimer les annotations sans « perfection » au premier essai. Double-clic sur un fichier ouvre l'éditeur. Flou et pixelisation restent irréversibles uniquement dans les exports image (PNG), pas dans le fichier de projet.

**Background tool**
- 20 arrière-plans inclus, arrière-plan personnel, préréglages réutilisables, Auto Balance, ratio d'aspect, marges (padding), alignement, personnalisation poussée.

**Quick Access Overlay**
- Copier / enregistrer / annoter, infos sur le fichier, restaurer un overlay fermé, position et taille réglables, fermeture automatique configurable, multi-écrans, glisser-déposer vers toute application.

**Screenshots**
- Zone, fenêtre, plein écran, minuteur, capture défilante (verticale et horizontale).
- Fenêtre avec arrière-plan (marges, fond d'écran / image / couleur) et fenêtre transparente (ombre activable).
- Crosshair, loupe, gel de l'écran.

**Floating Screenshots**
- Épingler une capture, toujours au premier plan, taille et opacité, positionnement aux flèches, mode Verrouillage (cliquer à travers).

**OCR (ajusté)**
- Copier le texte d'une image, lecture de QR codes, traitement 100 % local.
- **Langue : anglais uniquement.** Aucune autre langue en V1/V2/V3.

**All-In-One Mode**
- Un seul raccourci pour tous les modes, taille précise, ratio verrouillable, mémorisation de la dernière sélection.

**Capture history (ajusté)**
- Restaurer les captures récentes, supprimer, filtrer par type.
- **Durée de conservation : 30 jours.** Les captures plus anciennes sont supprimées automatiquement. (Durée fixée ; la rendre réglable n'est pas dans le périmètre.)
- Les fichiers de projet éditables restent dans le dossier de l'utilisateur et ne sont pas supprimés par l'historique.

**Réglages**
- Personnalisation de la plupart des comportements (liste à définir par nous, la page CleanShot ne la détaille pas).

### 2.2 Exclu
- Screen recording complet (vidéo, GIF, micro, son, clics, frappes, caméra).
- Video editor complet.
- Cloud complet (liens, équipe, ISO 27001, etc.).
- Look natif Mac, gestes de balayage (Mac), éditeur vidéo natif Mac.
- Quick actions, Masquer temporairement les overlays, « integration » (détail inconnu sur la page).
- Panneau « Prompt » et export image + prompt (non cochés ; réajoutable plus tard sans toucher au reste).

## 3. Plan de livraison

| Version | Contenu | Pourquoi dans cet ordre |
|---|---|---|
| **Étape 0** | Prototype jetable : capture exacte sur 1 puis 2 écrans, à 100 % et 150 % | Risque n°1 (DPI, multi-écrans). Décide Tauri ou repli. |
| **V1 : Capturer et annoter** | Zone, plein écran, fenêtre, minuteur, crosshair, loupe, gel de l'écran ; overlay complet ; éditeur avec tous les outils retenus, palette, rotation/retournement, redimensionnement, combinaison d'images ; **fichier de projet éditable (.pshot)** ; copie, enregistrement, glisser-déposer ; thèmes clair/sombre ; icône de notification, raccourcis, réglages de base | Le cœur du produit. Le format de projet doit être pensé dès le début : chaque annotation est un objet JSON. |
| **V2 : Présenter et retrouver** | Background tool, fenêtre avec arrière-plan/transparente, All-In-One, **historique 30 jours**, **OCR anglais** + QR codes | Valorise les captures, sans bloquer la V1. |
| **V3 : Avancé** | Captures flottantes, capture défilante verticale puis horizontale | Techniquement les plus risquées. |

Chaque version se termine par une validation de I0I0III0I. Pas de fonction hors de cette liste. Un changement à la fois, un test après chaque étape.

## 4. Exigences techniques et qualité
- Windows 11, 64 bits. Multi-écrans, échelles 100 à 200 %, coordonnées négatives.
- Image capturée en résolution physique.
- Raccourci → écran figé < 300 ms ; ouverture de l'éditeur < 500 ms ; édition fluide jusqu'en 4K ; mémoire au repos < 150 Mo.
- Aucun appel réseau. Les données restent sur la machine.
- OCR : moteur local en anglais uniquement (OCR Windows intégré ou Tesseract `eng`, à valider à l'étape correspondante).
- Fichier `.pshot` : versionné (champ `version`), contient image d'origine + liste d'annotations (type, position, taille, style) + paramètres d'arrière-plan éventuels ; doit rester lisible par les versions futures.
- Raccourcis modifiables ; vérifier les conflits avec Raycast et PowerToys (`Win+Maj+S` est pris par Windows ; défaut proposé : `Ctrl+Maj+S`).

## 5. Interface
- Écrans de référence à produire dans Claude Design avant le code : overlay, éditeur + barre d'outils, Background tool, réglages, captures flottantes, historique.
- Style : celui des captures CleanShot que I0I0III0I fournira (arrondis, ombres douces, flou d'arrière-plan type Mica, animations 150-250 ms).
- Design exporté en tokens (couleurs, rayons, espacements, ombres) dans un fichier unique, plus une page « catalogue » de composants.

## 6. Points restant ouverts
| Question | Proposition |
|---|---|
| Capture défilante | V3, risque assumé : peut être reportée si le résultat est instable. |
| Liste exacte des réglages | À définir avec I0I0III0I en V1. |
| Panneau « Prompt » | Retiré ; à reconsidérer après la V1. |

## 7. Tests d'acceptation
1. Capture exacte sur 2 écrans d'échelles différentes.
2. Annoter une capture réelle avec chaque outil retenu, copier et coller dans un chat IA.
3. Enregistrer un `.pshot`, redémarrer Windows, le rouvrir et modifier une annotation.
4. OCR : une image de texte anglais est copiée correctement ; un texte en français n'est pas un critère.
5. Historique : une capture datée de plus de 30 jours est supprimée automatiquement ; un `.pshot` n'est pas supprimé.
6. Glisser-déposer de l'overlay vers 3 applications différentes.
7. Aucun appel réseau détecté.
8. Installation et désinstallation propres.

## 8. Pièces à fournir avant le démarrage
5 à 10 captures de style, les écrans Claude Design (export HTML/CSS), le nom définitif de l'application.
