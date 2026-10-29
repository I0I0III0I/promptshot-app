# Objectif permanent : terminer la V1 (étapes 4 à 12)

Référence : `app/PLAN_V1.md`, `docs/cahier_des_charges_V3.md`, `design/promptshot-ui/README.md`.

## Mandat
Enchaîner les étapes 4 → 12 du plan V1, sans demander de validation entre les étapes.
I0I0III0I a donné son accord le 29/10/2026 pour que l'agent décide seul.

## Règles inchangées
- Tauri 2 + React + TypeScript + Konva, 100 % local.
- Design system `design/promptshot-ui` utilisé tel quel. Pas de couleur, de composant ni de style codé en dur
  hors des variables du design system.
- Uniquement le périmètre V1 du cahier des charges.
- Une étape à la fois : test de sortie du plan, puis commit sur la branche `v1`. Jamais de push sur `main`.
- Aucune donnée de 360 Capital dans le dépôt.
- Les bancs à mire peuvent changer la configuration des écrans. Restaurer ensuite la configuration d'origine
  (2 écrans à 150 %, portable sous le principal) et la vérifier.
- Non-régression après chaque étape qui touche la capture : banc de capture 10/10, délai raccourci → écran figé
  < 300 ms, mémoire au repos < 150 Mo.

## Arbitrages métier : décider sans s'arrêter
Choisir l'option la plus proche du cahier des charges et du design, puis la consigner dans
`app/DECISIONS_V1.md` avec la mention « à valider par I0I0III0I ». Ne pas interrompre le travail.
Cas déjà connus :
- `Ctrl+Maj+S` lance la capture de zone en V1, puis l'All-In-One en V2.
- Liste des réglages (étape 12) : proposer la liste tirée du cahier des charges et de la checklist, l'implémenter
  et la signaler comme à valider.

Seule exception : si un choix contredisait le cahier des charges ou demandait une nouvelle couleur ou un nouveau
composant du design system, appliquer l'option la plus prudente et consigner la question au lieu de bloquer.

## Condition de fin
Les étapes 4 à 12 sont commitées, chacune avec son test de sortie réussi. Une passe finale de non-régression est
faite (capture, loupe, clavier, mémoire, délais). Le rapport `app/RAPPORT_V1.md` contient ce qui a été vérifié,
les écarts, les décisions à valider et ce qui n'a pas été vérifié. Ne pas commencer la V2.
