# Mise à jour visuelle — contrôles liquides

## Sources fournies

- `design/archives/promptshot-ui.zip` : archive originale du kit complet ; contenu extrait sous `design/promptshot-ui/`.
- `design/archives/promptshot-liquid-number.zip` : archive originale du kit ciblé ; contenu extrait sous `design/promptshot-liquid-number/` (le dossier interne de l'archive se nomme `hermes-liquid-ui`).

Les archives sont conservées octet pour octet. Les sources extraites ne sont pas retouchées.

## Deux éléments concernés

1. **Scrollbar liquide** (`GooeyScroll`) : défilement natif, représentation liquide lors du glissement, orientation verticale/horizontale, clavier et préférence de réduction des animations.
2. **Champ numérique à flèches** (`NumberField`) : variantes chevrons et plus/moins, saisie française, bornes et pas, clavier et maintien des flèches.

## Source de vérité et intégration ultérieure

Le kit complet `design/promptshot-ui/` reste la source de vérité visuelle du projet. Les fichiers `GooeyScroll.tsx`, `NumberField.tsx`, `liquidPhysics.ts` et `numberUtils.ts` sont identiques entre les deux archives. Le kit ciblé conserve les planches `spec/Stepper.dc.html` et `spec/Scrollbar.dc.html` et sa propre démo. Les deux CSS ne sont pas identiques : ne pas écraser le CSS du kit complet avec celui du kit ciblé ni charger les deux feuilles en parallèle.

Pour voir la référence hors ligne : ouvrir `design/promptshot-ui/demo/liquid-number.html` ou `design/promptshot-liquid-number/demo/index.html`.

Lors du raccordement à l'application React, copier également `src/lib/` avec `src/components/` et `src/styles/` : les nouveaux composants importent ces utilitaires. Un ancien script de synchronisation ne copiant que `styles`, `components` et `flow` doit donc être adapté. Monter les composants dans le thème `.ps` / `.ps.ps-light` et relier leurs valeurs aux états existants de l'application, sans remplacer les règles métier par les valeurs de démonstration.

## Vérification de cette publication

Suites fournies exécutées avec le lanceur `tsx` déjà disponible localement :

- `design/promptshot-ui/tests/appFlow.test.ts` : réussite.
- `design/promptshot-ui/tests/liquid-number.test.ts` : réussite.
- `design/promptshot-liquid-number/tests/run.test.ts` : réussite.

Cette publication met à jour les kits de design dans GitHub. Elle ne constitue ni le raccordement des contrôles aux écrans de l'application, ni une compilation ou une livraison de l'exécutable Windows. Le rendu natif et les interactions dans l'application restent à qualifier lors de ce raccordement. Les travaux locaux de l'application ne font pas partie de cette publication.
