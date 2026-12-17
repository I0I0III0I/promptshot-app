# Cahier des charges : outil de capture et d'annotation Windows (nom de travail : « PromptShot »)

Version : 3.1, 28/10/2026. Remplace les versions 1.0, 2.0 et 3.0.
Dépôt : https://github.com/I0I0III0I/promptshot (privé). Ce fichier fait foi.
Source du périmètre : checklist cochée par I0I0III0I (68 features retenues sur 122, tirée de cleanshot.com/features), plus trois ajouts décidés le 28/10/2026 : fichier de projet éditable, OCR local (d'abord anglais seul, étendu ensuite au français : voir §2.1), historique de 30 jours.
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
- **Langues : français puis anglais.** Le texte est reconnu en français puis en anglais, selon les langues de reconnaissance installées dans Windows. Aucune autre langue en V1/V2/V3. (Le cahier 3.1 initial prévoyait l'anglais seul ; le périmètre bilingue a été demandé ensuite par I0I0III0I, voir `docs/DECISIONS_V3.md`, D-C9/S3.)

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
| **V2 : Présenter et retrouver** | Background tool, fenêtre avec arrière-plan/transparente, All-In-One, **historique 30 jours**, **OCR français puis anglais** + QR codes | Valorise les captures, sans bloquer la V1. |
| **V3 : Avancé** | Captures flottantes, capture défilante verticale puis horizontale | Techniquement les plus risquées. |

Chaque version se termine par une validation de I0I0III0I. Pas de fonction hors de cette liste. Un changement à la fois, un test après chaque étape.

## 4. Exigences techniques et qualité
- Windows 11, 64 bits. Multi-écrans, échelles 100 à 200 %, coordonnées négatives.
- Image capturée en résolution physique.
- Raccourci → écran figé < 300 ms ; ouverture de l'éditeur < 500 ms ; édition fluide jusqu'en 4K ; mémoire au repos < 150 Mo.
- Aucun appel réseau. Les données restent sur la machine.
- OCR V2 : moteur local reconnaissant le français puis l'anglais, accents compris. Moteur retenu : OCR Windows intégré (`Windows.Media.Ocr`, langues `fr-FR` et `en-US` installées dans Windows). Périmètre bilingue demandé par I0I0III0I ; aucune implémentation OCR en V1.
- Fichier `.pshot` : versionné (champ `version`), contient image d'origine + liste d'annotations (type, position, taille, style) + paramètres d'arrière-plan éventuels ; doit rester lisible par les versions futures.
- Raccourcis modifiables ; vérifier les conflits avec Raycast et PowerToys (`Win+Maj+S` est pris par Windows ; défaut proposé : `Ctrl+Maj+S`).

## 5. Interface et design system (DÉJÀ PRODUIT)
Le design system est terminé dans Claude Design et versionné dans le dépôt. Il n'y a rien à redessiner : l'agent l'utilise tel quel.

| Chemin | Rôle |
|---|---|
| `design/promptshot-ui/` | **Source de vérité visuelle.** Kit prêt à intégrer : `src/styles/promptshot.css` (tokens, thèmes sombre/clair, 70 icônes, composants, animations, `prefers-reduced-motion`), `src/components/` (composants React typés), `src/flow/appFlow.ts` (navigation, reducer pur), `tests/appFlow.test.ts` (13 cas), `tokens/tokens.json` (W3C), `examples/Showcase.tsx`. Son `README.md` décrit l'intégration. |
| `design/export-claude-design/` | 4 pages HTML de référence : Design System (5 pages), Écran par feature (11), Parcours (20), Prototype cliquable. À consulter pour le rendu attendu de chaque écran. |
| `design/source/` | Sources extraites du prototype. Référence uniquement. |

Règles de design (issues du système) :
- Thème sombre par défaut (`.ps`), thème clair (`.ps.ps-light`) ; accent lime en sombre, bleu en clair.
- Police Geist et Geist Mono, installées en local via `@fontsource-variable` (aucun appel à Google Fonts). Avec fontsource, remplacer `'Geist'` par `'Geist Variable'` et `'Geist Mono'` par `'Geist Mono Variable'` dans `--ps-font` et `--ps-mono`.
- Animations courantes ≤ 240 ms ; effet gooey et ressort réservés aux moments clés (overlay, barre d'outils).
- Aucun style codé en dur : tout passe par les variables `--ps-*`. Pas de nouvelle couleur ni de nouveau composant sans validation de I0I0III0I.
- Composants de fenêtre Windows 11 (pas de feux tricolores Mac).
- Fenêtres Tauri : `decorations: false`, `transparent: true`, `shadow: true`. Overlay et Quick Access : `alwaysOnTop`, `skipTaskbar`. Capture épinglée verrouillée : `setIgnoreCursorEvents(true)`. Effet Mica optionnel via le plugin `window-vibrancy`.
- Si une valeur manque, ou si un écran du design contredit ce cahier des charges, l'agent le signale au lieu d'improviser.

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
4. OCR V2 : les images de texte français et de texte anglais, accents compris, sont transcrites et copiées correctement ; les deux langues sont des critères d'acceptation.
5. Historique : une capture datée de plus de 30 jours est supprimée automatiquement ; un `.pshot` n'est pas supprimé.
6. Glisser-déposer de l'overlay vers 3 applications différentes.
7. Aucun appel réseau détecté.
8. Installation et désinstallation propres.

## 8. État de départ
- Fournis : cahier des charges, checklist cochée, design system complet (kit + 4 exports), dépôt GitHub privé.
- Reste à fournir par I0I0III0I : nom définitif de l'application (« PromptShot » est provisoire) et éventuellement des captures dans `references/`. Ne jamais y mettre de données réelles de 360 Capital.
- Prochain chantier : **étape 0** (prototype jetable de capture sur 1 puis 2 écrans, à 100 % et 150 %).
