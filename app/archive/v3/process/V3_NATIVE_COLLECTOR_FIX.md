# Correctif borné du collecteur de profils — handoff

## Résultat vérifié

**Collecteur corrigé et testé hors UI ; aucune recette native rejouée.** Sur les six véritables reçus conservés de `v3-i02-native/session03/primary-trace`, l'ancien `profiles({'quick'})` extrait de son AST refuse bien `pinned-1`. Le nouveau helper conserve ce négatif explicitement et permet la sélection exacte de **`editor-1`**, dont le témoin COM est positif (primaire historique PID 22368, navigateur éditeur PID 31564).

Cela corrige la barrière du banc, **pas une preuve d'Annoter/source/canvas/export réussi**. La visibilité native de l'éditeur était déjà documentée dans `V3_I02_NATIVE.md` ; les interactions suivantes restent à exécuter dans une nouvelle campagne autorisée.

## Fichiers ajoutés

Uniquement ce handoff et `app/tests/out/v3-native-collector-fix/` :

- `profile_collector.py` : classification pure, sélection exacte et adaptateur de la vraie interface `native.profiles(required)` ; aucun import UI/Win32 ni lancement.
- `test_profile_collector.py` : replay authentique, mutations négatives et doublures explicitement limitées au candidat/processus pour la couture d'installation.
- `test-command.txt` : sortie réelle de la commande.
- `offline-result.json` : résultat, témoin éditeur et négatif flottante intégral, hashes historiques avant/après identiques.

Sources produit, anciens bancs/preuves, ETAT/DECISIONS non modifiés. Aucun build, capture, installation, commit/reset/push.

## Contrat issu du producteur réel

Lecture de `src-tauri/src/test_webview_profile.rs`, `witness_group`, `collect_native`, `install_witness` :

- `hub/quick/settings/history/overlay-<chiffres>` → `main` ; `editor-<chiffres>` → `editor`.
- `pinned-1` n'est pas reconnu. Le producteur publie `group=unknown`, `ok=false`, `error={stage:classification, ok:false, error:UNKNOWN_LABEL}`, **sans observation COM**.
- L'exception est donc **une incapacité de mesure**, pas une observation UDF valide. Le helper ne transforme jamais ce témoin en succès et ne le rend pas sélectionnable par `endpoint()`.
- Seuls les labels flottants autorisés explicitement, par exemple `{'pinned-1'}`, avec cette forme exacte et leur identité/run/publication valides, sont classés `UNSUPPORTED_NOT_ATTESTED`. Une autre flottante, un autre négatif, un état positif incohérent ou une observation ajoutée provoque un refus.
- Tous les autres reçus doivent être positifs : schéma, PID primaire, run privé, incarnation/publication, label/groupe, UDF attendu ET observé, PID navigateur non nul, version, sept étapes COM toutes vraies. Les doublons sont refusés ; aucun choix `[-1]` d'un éditeur arbitraire.
- Chaque appel installé lie chemin et SHA256 du candidat, identité primaire relue par HANDLE et état vivant. Les gardes existants de `native.endpoint()` restent inchangés : HANDLE navigateur, Job, fraîcheur `DevToolsActivePort`, socket LISTEN 127.0.0.1 et identité finale. Ils **n'ont pas été exercés contre un processus vivant** dans ces tests.

## Branchement dans une copie neuve de recette

Ne pas éditer `session03/base.py`, `run.py`, ni `v2-final-short-checks/native.py`. Importer ce helper depuis un nouveau runner, après avoir chargé le vrai module `M` via la copie adaptée de `base.py`, avant le premier `M.profiles(...)`. Fournir le chemin/SHA256 du **candidat réellement admis** par cette nouvelle campagne, pas automatiquement celui de I02.

Exemple de couture utilisant les signatures existantes :

```python
import os
from profile_collector import install, select_editor

profile_audit_number = 0

def publish_profile_audit(value):
    global profile_audit_number
    profile_audit_number += 1
    # O est exclusivement le nouveau répertoire privé de campagne.
    path = O / f'profile-audit-{profile_audit_number:04}.json'
    with path.open('x', encoding='utf-8') as f:
        json.dump(value, f, ensure_ascii=False, indent=2)
        f.flush()
        os.fsync(f.fileno())

install(M, candidate_path=admitted_candidate_path,
        candidate_sha256=admitted_candidate_sha256,
        allowed_pinned={'pinned-1'}, publish=publish_profile_audit)
```

L'installation remplace seulement la fonction sur le module en mémoire : `M.endpoint()` invoquera bien ce `profiles`. Le lecteur réexamine tous les reçus avant de rendre ses résultats ; une erreur de publication d'audit est fatale. Les témoins non supportés restent dans l'audit avec leurs données intégrales, jamais dans les profils positifs.

Pour remplacer la sélection de `session03/run.py:148`, fixer le label attendu de la génération éditeur depuis la préparation/inventaire appartenant à la nouvelle campagne (ne pas choisir le dernier profil rencontré) :

```python
# expected_editor_label = label exact attesté pour cette génération.
# Ne pas utiliser un label deviné si plusieurs éditeurs existent.
def expected_editor_profile():
    rows = M.profiles({'quick', expected_editor_label})
    return select_editor(rows, expected_editor_label) if rows is not None else None

editor_profile = M.wait(expected_editor_profile, 20)
ed = editor_profile['label']
M.label = ed
# Poursuivre par M.endpoint(), puis vérifier les metadata renderer == ed,
# comme le chemin existant, sans contourner Job/socket/route/identité.
```

Le retour `None` reste réservé aux labels positifs requis encore absents ; un reçu négatif inattendu lève immédiatement une exception, il n'est pas assimilé à « attendre ». Une flottante autorisée ne satisfait jamais un label requis. Conserver le deadline partagé et toutes les gardes natives du runner récepteur ; ce correctif ne les requalifie pas.

## Tests réellement exécutés

Cwd `C:/Users/<utilisateur>/Documents/PromptShot` :

```text
"C:/Users/<utilisateur>/AppData/Local/Programs/Python/Python312/python.exe" -B app/tests/out/v3-native-collector-fix/test_profile_collector.py
exit 0
Ran 5 tests — OK
```

Sortie redirigée dans `test-command.txt`. Les cinq méthodes incluent des sous-cas :

- replay des reçus authentiques : échec de l'ancien collecteur, cinq profils positifs récupérés, `editor-1` sélectionné, négatif `pinned-1` intégral conservé ;
- mauvais PID primaire, run/candidat, label flottant non autorisé ou mal formé, groupe, état `ok`, erreur/stage inattendus, observation interdite, UDF attendu, incarnation, schéma, timestamp ; négatifs `quick`, overlay et éditeur tous refusés ;
- UDF observé étranger, PID navigateur nul/booléen, version absente, étapes COM incomplètes, doublon et mauvais emplacement de publication ;
- absence de l'allowlist flottante, mauvais label éditeur, éditeur absent et ambiguïté ;
- véritable fonction d'adaptation installée sur une doublure de module : sélection exacte/audit, flottante incapable de satisfaire `required`, mauvais chemin et octets candidat, identité FILETIME obsolète, primaire mort, publication d'audit refusée.

Le fichier « EXE » de ce dernier test est un fichier temporaire **synthétique non exécutable**, jamais lancé. Les PID des mutations et la doublure de FILETIME ne sont pas présentés comme des observations natives. Les fichiers temporaires sont créés uniquement sous le nouveau dossier et nettoyés. Les hashes du helper historique, de `base.py`, `run.py` et des six reçus lus sont identiques avant/après.

## Limite non contournable avec ce seul collecteur

**L'isolation effective de la flottante n'est pas attestée.** Le témoin produit échoue avant la lecture COM et ne contient ni UDF observé ni PID navigateur. Aucun code de collecteur ne peut fabriquer cette preuve à partir de `expected_udf` ou de l'existence d'un dossier.

On peut donc poursuivre **la qualification de l'éditeur**, avec réserve explicite sur la flottante, mais pas annoncer « tous les profils isolés / recette globale PASS ». Si le prochain gate exige une preuve COM pour chaque WebView créée, il doit encore refuser ce run. Alternative précise : faire reconnaître `pinned-<chiffres>` par le témoin diagnostic produit avec le groupe réellement prévu par son constructeur, conserver la lecture COM/validation sans relaxation, puis rebuild et nouvelle recette distincts. Cette modification produit n'est ni faite ni autorisée ici.
