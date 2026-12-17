# Audit premium — PromptShot

16 décembre 2026 · build `121c13bc` · audit fait en lecture seule ; les corrections ont suivi (statut ci-dessous).

Barème : niveau CleanShot X, Figma, Linear, Raycast.
**B** = bloque le premium · **N** = notable · **F** = finition.
Chaque constat a un identifiant pour pouvoir décider ligne par ligne (garder / modifier / abandonner).

## Statut au 16 décembre 2026 — corrigé dans le code, recette sur Windows réel en attente (branche `premium`)

> **Hormis la mesure mémoire S14, rien de ce statut n'a encore été validé sur le vrai bureau Windows.** Les corrections ont été vérifiées par rendu hors Windows (voir « Comment ça a été testé ») ; la latence, le DPI, Mica, le glisser vers d'autres apps, le multi-écrans réel et le lecteur d'écran restent à contrôler. La recette à faire par le propriétaire est dans [`docs/RECETTE_V3.md`](../RECETTE_V3.md) ; la V3 n'est pas close tant qu'elle n'est pas signée.

Les 68 constats ont été traités par 4 lots en parallèle, puis deux vérificateurs indépendants les ont contrôlés un par un sur le code fusionné (rendus régénérés et regardés, aperçu comparé à l'export). Tout ce qu'ils ont trouvé (constats partiels et nouveaux défauts) a été corrigé dans une seconde passe.

| Statut | Constats |
|---|---|
| **Corrigé et vérifié hors Windows (rendu du vrai code)** | A1–A16, E1–E18, C1, C2, C4–C8, C11–C15, S1–S3, S5–S13, X1–X3 |
| **Écarté par décision du propriétaire** | C10 : la barre reste sur l'écran principal (retour du 4 novembre, point 9) |
| **Corrigé, préparation seule** | S4 : installeur en français et à la marque ; la signature de code attend un certificat au nom du propriétaire (procédure dans `docs/DECISIONS_V3.md`) |
| **Mesuré sur Windows réel** | S14 : 150 Mo privés au repos (163 Mo avant, 2 écrans, 1 seul processus de rendu) |
| **Corrigé dans le code, à confirmer sur Windows réel** | C3 (flottante au pixel près selon le DPI), C9 (son, animations, flash), menu de notification et dialogues natifs, minuteur en mode Fenêtre, surlignage OCR avec le vrai moteur — points R1 à R5 de [`RECETTE_V3.md`](../RECETTE_V3.md) |

**Nouveaux défauts trouvés par la contre-vérification, tous corrigés :** texte coupé (police mesurée en 400 et dessinée en 600), lasso aveugle aux flèches et traits, panneau Arrière-plan qui recouvrait la barre à 720×480, ombre de présentation invisible à l'écran, surligneur boueux sur fond sombre, échec d'enregistrement silencieux dans 5 réglages, message de défilante tronqué, finitions (loupe, infobulles natives, noms de fonds en double, image d'installeur).

**Reste connu :** aucun défaut connu dans le code (l’icône « restaurer », ancienne flèche d’export, a été redessinée en flèche de retour autour d’une capture). **Reste à faire :** la recette complète sur Windows réel ([`RECETTE_V3.md`](../RECETTE_V3.md)) : les 5 points ci-dessus, les 13 retours utilisateur encore non validés (`docs/RETOURS_UTILISATEUR_V3.md`), les tests d'acceptation du cahier (§7) et les points jamais testés sur le bureau.

---

## Comment ça a été testé

- Quatre sous-agents ont rendu le vrai code de l'app hors de Windows : le moteur d'export pour les annotations, et React dans Edge headless avec les appels Tauri simulés. Les images de test sont synthétiques.
- J'ai revérifié moi-même les constats principaux, dans le code et sur les captures.
- **Non testé sur le vrai bureau** : Computer use n'est pas activé dans l'app Claude. Restent donc non vérifiés : la latence réelle, le DPI, Mica et les ombres de fenêtre, le glisser vers d'autres apps, le multi-écrans réel, le lecteur d'écran.
- Les captures citées sont dans [img/](img/).

## En une page : les 6 chantiers qui feraient basculer l'app dans le premium

1. **Annotations au niveau CleanShot** : flèches à tête proportionnée et effilée, texte édité directement sur l'image avec marges et coins arrondis, crayon vraiment lissé, ombre douce sous les formes, spotlight unifié (A1–A12).
2. **Capture de zone** : écran vierge où l'on trace partout, badge de dimensions collé à la sélection (C1, C2).
3. **Éditeur** : gestes standard (Maj, flèches, copier-coller, multi-sélection), inspecteur sans coordonnées brutes, mise en page à petite taille (E1–E8).
4. **Flottante au pixel près**, avec sa barre et son menu (C3, C4).
5. **Réglages, Historique, menu de notification et premier lancement** alignés sur les maquettes (S1–S6).
6. **Passe de rédaction** : supprimer tout le jargon technique visible et les erreurs brutes (X1).

---

## A. Rendu des annotations

| ID | Grav. | Constat | Preuve | Piste |
|---|---|---|---|---|
| A1 | B | **Spotlight** : chaque zone assombrit toute l'image, y compris le trou des autres. Avec 2 zones, la 1re est grisée à 60 % et le reste tombe à environ 84 %. Découpe rectangulaire nette, voile noir pur. | [spotlight](img/spotlight.png) · `compositeDrawing.ts:127` | Un seul voile commun, coins arrondis, bord adouci |
| A2 | B | **Compteur** : chiffre toujours blanc dans l'éditeur, couleur auto (souvent noire) à l'export. Le PNG ne ressemble pas à ce qu'on voit. | [z_counters](img/z_counters.png) · `Editor.tsx:715` / `counterDrawing.ts:17` | Une seule règle de couleur |
| A3 | N | **Compteur** : chiffre en graisse normale, sans ombre ni liseré. Une pastille blanche disparaît sur fond blanc. La maquette prévoit 600 + ombre. | idem · `promptshot.css:302` | Semi-gras, ombre, liseré |
| A4 | B | **Texte « contour »** : pointes hérissées sous M, W, V, K (jointure non arrondie). | [z_text_outlined](img/z_text_outlined.png) · `textDrawing.ts:166` | Jointure arrondie, contour derrière le remplissage |
| A5 | B | **Texte** : pas de marge intérieure, angles vifs, queue de bulle grossière, boîte de taille fixe qui ne suit pas le texte, graisse 400. | [text_styles](img/text_styles.png), [z_text_speech](img/z_text_speech.png) | Marges, rayon, boîte ajustée, 600 |
| A6 | N | **Texte** : noir sur rouge et sur bleu (seuil de luminance trop bas). | [text_styles](img/text_styles.png) · `textDrawing.ts:77` | Blanc sur les couleurs saturées |
| A7 | N | **Texte** : ombre dure décalée, noire même sur fond sombre ; « contour » jaune ou lime illisible sur fond clair ; « simple » sans halo. | `textDrawing.ts:149` | Ombre douce, halo de lisibilité |
| A8 | B | **Flèche** : tête = 4 × l'épaisseur. 8 px à 2 px de trait (illisible), 128 px à 32 px (caricatural). Le style « fin » n'est qu'une réduction. | [arrow_hard_cases](img/arrow_hard_cases.png), [z_arrow_thin](img/z_arrow_thin.png) · `arrowGeometry.ts:63` | Tête qui grandit moins vite que le trait, avec un min et un max ; flèche effilée |
| A9 | N | **Flèche courte ou courbe** : la tête dépasse derrière le départ, la tête d'une courbe épaisse est cassée par rapport à la tige. | [z_arrow_curved_thick](img/z_arrow_curved_thick.png) | Tête réduite si courte, orientée sur la tige |
| A10 | N | **Formes** : aucune ombre ni liseré. Le blanc, le noir et le jaune disparaissent sur un fond de même valeur. | planches `shapes_*` | Ombre douce par défaut |
| A11 | N | **Rectangle sans arrondi** : angles arrondis à l'export, vifs à l'écran. | `compositeDrawing.ts:76` | Même jointure partout |
| A12 | B | **Crayon** : le « lissage » est une moyenne sur 3 points, le tracé reste anguleux même au maximum. | [z_pencil_smoothing](img/z_pencil_smoothing.png) · `strokeGeometry.ts:76` | Courbes lissées, épaisseur variable |
| A13 | N | **Surligneur** : bandes boueuses sur fond sombre, bouts ronds, les croisements foncent. | [z_highlighter](img/z_highlighter.png) | Fusion « multiplier », bouts plats |
| A14 | F | **Flou « doux »** : l'option ne change rien au rendu ; bords nets. La pixelisation est propre. | `privacyPreview.ts:24` | Mode doux réel, ou retirer l'option |
| A15 | N | **Fonds** : dégradés en bandes (pas de tramage), capture sans coins arrondis, ombre non réglable, dégradé seulement à 135°. | [z_bg_graphite_banding_x12](img/z_bg_graphite_banding_x12.png) | Tramage, rayon et ombre réglables |
| A16 | F | **Poignées** : carrés de 8 px ici, ronds de 5 px ailleurs, sans ombre ; rotation désactivée. | `Editor.tsx:868` | Un seul style de poignée |

## E. Éditeur

| ID | Grav. | Constat | Preuve | Piste |
|---|---|---|---|---|
| E1 | B | **Fenêtre minimale (720×480)** : le panneau prend 40 % de la largeur, la barre d'outils est coupée (Annuler invisible), titre tronqué. | [03-dark-min](img/editeur-03-dark-min-720x480.png) | Panneau repliable, barre compacte |
| E2 | B | **Texte non éditable sur l'image** : contenu « Texte » en 48 px fixe, à modifier dans un champ du panneau ; chaque frappe crée une entrée d'annulation. | [light-37](img/editeur-light-37-min-text.png) · `Editor.tsx:913` | Saisie directe sur l'image |
| E3 | B | **Erreur de chargement quasi invisible** : canevas vide, outils actifs, « 1 px », message brut dans le pied de page. | [dark-38](img/editeur-dark-38-error-state.png) | État d'erreur illustré, tout désactiver |
| E4 | B | **Aucune confirmation après Copier ou Exporter** : le toast du design system n'est pas monté dans l'éditeur. | `main.tsx:31` | Toast avec Annuler |
| E5 | B | **« modifié » dès l'ouverture**, et la fermeture demande d'enregistrer un .pshot même sans aucune retouche. | [01-dark](img/editeur-01-dark-initial-1440.png) · `Editor.tsx:188` | Modifié seulement après la 1re édition |
| E6 | B | **Gestes standard absents** : Maj pour contraindre, déplacement aux flèches, Ctrl+C/V/D, multi-sélection, magnétisme des annotations, rotation, Entrée pour valider le recadrage, curseurs. | `Editor.tsx:511` | Aligner sur Figma et CleanShot |
| E7 | B | **Inspecteur en coordonnées brutes** (« Courbure X 1292 / Y 285 »), styles de texte numérotés 1 à 6 sans aperçu. | [dark-12](img/editeur-dark-12-arrow-selected.png) | Poignée seule, vignettes de styles |
| E8 | N | **Inspecteur différent de la maquette** : champs numériques au lieu de curseurs, champ hex + « Appliquer la couleur », bloc Image chargé, calques sous le pli. | [01-dark](img/editeur-01-dark-initial-1440.png) vs [ref](img/editeur-ref-annotate-dark.png) | Suivre la maquette |
| E9 | N | Sections « STYLE » vides (Spotlight, Flou, Recadrer) ; palette affichée pour des outils sans couleur. | — | Afficher seulement l'utile |
| E10 | N | **Barres de défilement lime**, épaisses et toujours visibles. | [dark-19](img/editeur-dark-19-layers-scrolled.png) | Barre fine, neutre, au survol |
| E11 | N | **Barre de titre** : 3 icônes sans libellé, le menu de Copier répète Exporter, titre = horodatage brut. | `Editor.tsx:802` | Nom de fichier + point d'état |
| E12 | N | **Infobulles natives Windows** au lieu de l'infobulle du design system avec raccourci. | `Button.tsx:61` | Utiliser `.ps-tip` |
| E13 | N | **Calques** : un clic lance le renommage ; pas de visibilité, verrou, suppression ni vignette ; consigne affichée en permanence. | [dark-19](img/editeur-dark-19-layers-scrolled.png) | Calques façon Figma |
| E14 | N | **Arrière-plan** : alignement en mots qui passent sur 2 lignes au lieu d'une grille de points, note technique visible. | — | Suivre la maquette |
| E15 | N | **OCR manuel en 4 étapes** avec 3 paragraphes d'avertissement ; la maquette reconnaît automatiquement et surligne. | [dark-24](img/editeur-dark-24-ocr.png) vs [ref](img/editeur-ref-ocr.png) | OCR automatique |
| E16 | N | **Dialogue de fermeture minimal**, sans bouton principal. | `ConfirmClose.tsx:13` | — |
| E17 | F | Thème clair : pastille blanche invisible, sélection lime peu contrastée. | — | — |
| E18 | F | Aucune animation dans l'éditeur ; pas d'indice « Déposez une image » ; pas d'ombre sous l'image. | — | — |

## C. Capture et fenêtres flottantes

| ID | Grav. | Constat | Preuve | Piste |
|---|---|---|---|---|
| C1 | B | **Le geste principal est détourné** : la capture de zone s'ouvre avec un cadre 1280×720 déjà placé, et glisser dedans le *déplace* au lieu de tracer. | [03-zone](img/capture-03-zone-trace-en-cours.png) · `AllInOneHud.tsx:40` | Écran vierge, « dernière sélection » en pointillé |
| C2 | B | **Aucune mesure près de la sélection** : la taille n'apparaît que dans le HUD du bas. L'ancien `AreaSelect.tsx` qui avait ce badge n'est plus utilisé. | [04-zone](img/capture-04-zone-selection-finie.png) vs [ref](img/capture-ref-2-All-In-One.png) | Badge de dimensions en direct |
| C3 | B | **Flottante pas au pixel près** : fenêtre figée à 640×480, une capture 1920×1080 y est réduite environ 3 fois alors que la barre affiche « 100 % ». | [17-flottante](img/capture-17-flottante.png) · `pinned.rs:79` | 100 % = taille réelle, à l'emplacement de la capture |
| C4 | B | **Flottante** : pas de menu contextuel, pas de Copier ni d'Annoter dans la barre. *(Le clic traversant n'est pas compté : tu l'as retiré le 4 novembre.)* | [ref](img/capture-ref-4-Floating-Screenshots.png) | Barre et menu de la maquette |
| C5 | B | **Défilement à l'aveugle** : le HUD ne montre que Commencer / Annuler, sans aperçu ni hauteur cumulée ; il faut 3 étapes pour démarrer. | [10-defilement](img/capture-10-defilement-hud.png) | Aperçu qui grandit, départ au 1er coup de molette |
| C6 | N | **Minuteur** sans effet en Zone, Défilement et Texte ; libellé « Minuteur : off ». | `AllInOneHud.tsx:98` | Minuteur pour tous les modes |
| C7 | N | Mode Fenêtre dans All-In-One : le cadre de zone reste, aucune fenêtre n'est surlignée. | — | — |
| C8 | N | **Barres incohérentes entre elles** (fond plein, verre, noir) ; pas de Mica ; `shadow(false)` partout. | `quick.rs:118` | Une seule matière |
| C9 | N | **Aucune animation** d'apparition ou de disparition (HUD, cartes, flottante), ni son ni flash d'obturateur. | — | — |
| C10 | N | Les HUD restent sur l'écran principal même quand on travaille sur l'écran secondaire. | `AllInOneHud.tsx:33` | — |
| C11 | N | **Loupe** peu lisible sur fond clair, et masquée par le HUD. | `Loupe.tsx:58` | Croix contrastée |
| C12 | N | Minuteur statique : pas d'anneau de progression, compte répété. | — | — |
| C13 | N | Flottante : coin de redimensionnement affiché alors qu'elle n'est pas redimensionnable ; bordure lime permanente. | `pinned.css:9` | — |
| C14 | F | Dimensions décalées d'un pixel (240×120 tracé → 241×121) ; « Dernière sélection » grisé sans explication ; le clic droit n'annule pas. | `geometry.ts:24` | — |
| C15 | F | Accès rapide : mention technique sur les cartes, bandes sombres dans les vignettes, pile qui saute. | [15-quick](img/capture-15-quick-3-cartes.png) | — |

## S. Enveloppe : Réglages, Historique, notification, installeur

| ID | Grav. | Constat | Preuve | Piste |
|---|---|---|---|---|
| S1 | B | **Onglet Éditeur des Réglages vide** (titre sans aucun contrôle). | [settings_diteur](img/enveloppe-settings_diteur_light.png) · `Settings.tsx:110` | Vrais réglages, ou retirer l'onglet |
| S2 | B | **Raccourci saisi comme du texte** (« Ctrl+Shift+S ») au lieu d'un enregistreur de touches avec détection de conflit ; un seul raccourci. | [Raccourcis](img/enveloppe-settings_Raccourc_dark.png) vs [ref](img/enveloppe-ref_settings.png) | Enregistreur, raccourcis par mode |
| S3 | B | **Menu de notification Win32 brut** : pas d'icônes ni de raccourcis ; manquent Défilante, Copier du texte, Épingler la dernière. | `tray.rs:10` | Menu aligné sur la maquette |
| S4 | B | **Installeur non signé, en anglais**, visuel NSIS par défaut, éditeur « promptshot » en minuscules. | `installer.nsi:495` | Signature, français, images de marque |
| S5 | B | **Premier lancement muet** : rien n'indique que l'app tourne ni quel raccourci utiliser. | `lib.rs:141` | Carte d'accueil et notification système |
| S6 | B | **Historique très en deçà de la maquette** : pas de recherche, de groupes par jour, de période, d'Annoter, d'Épingler, de Copier, de glisser. | [history](img/enveloppe-history_full_dark.png) vs [ref](img/enveloppe-ref_history.png) | Implémenter la maquette |
| S7 | N | **Réglages en mode Annuler / Enregistrer**, et la fenêtre refuse de se fermer sans enregistrer. | `Settings.tsx:31` | Appliquer immédiatement |
| S8 | N | Réglages : pas de recherche, pas d'onglets Arrière-plan, Historique, OCR ; « À propos » sans logo ni liens, « 0.1.0 » écrit en dur. | — | — |
| S9 | N | Erreur de raccourci affichée deux fois, « Maj » dans le message mais « Shift » dans la valeur. | [badshortcut](img/enveloppe-settings_badshortcut_dark.png) | — |
| S10 | N | **Dialogues natifs incohérents** : titres variables, « Oui : enregistrer · Non : abandonner… » écrit dans le corps au lieu de boutons nommés. | `project.rs:381` | Boutons personnalisés |
| S11 | N | **Icône de notification** = icône couleur de l'app, une tache claire à 16 px ; les `.pshot` n'ont pas d'icône propre. | [ico_16](img/enveloppe-ico_16.png) | Glyphe monochrome, icône de document |
| S12 | N | Historique : dates brutes avec les secondes, tronquées à petite taille ; grille figée à 5 colonnes ; alertes en simple texte gris. | — | Dates relatives, grille adaptative |
| S13 | F | Filtres centrés au lieu d'être alignés à gauche, pied de page flottant, valeurs codées en dur, contraste en thème clair à 4,2:1, pas de Mica, pas de bouton Réduire dans les Réglages. | — | — |
| S14 | F | Mémoire au repos : 163 Mo, pour un objectif de 150 Mo. | — | — |

## X. Transversal

| ID | Grav. | Constat | Exemples |
|---|---|---|---|
| X1 | B | **Jargon technique et erreurs brutes visibles par l'utilisateur** | « Opaque (V1) / Transparente (WGC) », « Demande transmise au natif : Échap ne peut plus garantir l'annulation », « Identité native indisponible », « assets retenus pour Annuler limités à 128 Mpx… », « .pshot v1 · annotations modifiables », toast « OpenClipboard… 0x800401D0 » ([capture](img/capture-16-quick-toast-erreur.png)), `String(e)` dans les Réglages |
| X2 | N | **Mélange français / anglais** | Quick Access, All-In-One, Spotlight, Auto Balance, fonds nommés Tide, Signal, Ember ; « Minuteur : off » ; l'installeur en anglais |
| X3 | N | **Aucun système de mouvement** | Pas d'animation dans l'éditeur, la capture, l'accès rapide ; seulement 2 règles `prefers-reduced-motion` dans toute l'app |

## Points jugés corrects

- Pixelisation aléatoire propre, sans artefact.
- Noms de fichiers par défaut (« PromptShot - 2026-12-16 10-45-32.png ») sans écrasement silencieux.
- Écritures de fichiers atomiques, limites de taille partout, aucun accès réseau.
- Réutilisation du design system dans la plupart des écrans.
