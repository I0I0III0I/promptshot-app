# Procédure de release

Ce document décrit comment produire une version publiable de PromptShot : numéro de version,
journal des modifications, installeur NSIS, signature de code et, à terme, mise à jour
automatique. Il ne contient aucune clé ni aucun secret : ceux-ci restent chez le propriétaire.

## 1. Principes

- Versionnage sémantique (`MAJEUR.MINEUR.CORRECTIF`). Tant que l'application est en 0.x, une
  version mineure peut contenir des changements incompatibles (format `.pshot`, réglages).
- Une seule source de vérité par version : `app/package.json`, `app/src-tauri/Cargo.toml` et
  `app/src-tauri/tauri.conf.json` portent toujours le même numéro (avec leurs verrous
  `package-lock.json` et `Cargo.lock`). On ne les modifie jamais à la main : on passe par
  `npm run version:bump`.
- Chaque version a son entrée dans [`CHANGELOG.md`](../CHANGELOG.md) et son tag Git `vX.Y.Z`.
- L'installeur publié est **toujours** construit sans `--features qa` : les bancs de test natifs
  (`test_*`, `history_witness`) ne sont alors pas compilés du tout. Un build QA n'est jamais
  distribué.
- L'installeur n'est plus copié à la main dans `livraison/` pour être distribué : la référence est
  l'artefact produit par le flux GitHub Actions (section 5), avec son empreinte SHA-256.

## 2. Préparer la version

Depuis `app/` :

1. Partir d'une branche à jour et propre (`git status` vide).
2. Choisir le numéro et mettre à jour les manifestes :

   ```powershell
   npm run version:bump -- 0.2.0          # ou : patch | minor | major
   npm run version:bump -- 0.2.0 --dry-run   # pour voir sans écrire
   npm run version:bump -- --check           # vérifie l'alignement (utilisé par la CI)
   ```

   Préversions : `0.2.0-rc.1` est accepté par le script et par l'installeur NSIS (pas par un
   éventuel futur paquet MSI, qui exige une version purement numérique).
3. Mettre à jour `CHANGELOG.md` : renommer la section `[Non publié]` en
   `[0.2.0] - AAAA-MM-JJ`, recréer une section `[Non publié]` vide au-dessus, relire les entrées
   (rédigées pour l'utilisateur, en français, sans jargon interne).
4. Vérifier que tout est vert :

   ```powershell
   npx tsc --noEmit
   npx vitest run
   cd src-tauri
   cargo test --lib
   cargo test --lib --features qa
   cargo clippy --lib            # ne pas ajouter d'avertissement
   ```

5. Commiter puis poser le tag annoté :

   ```powershell
   git commit -am "chore(release): 0.2.0"
   git tag -a v0.2.0 -m "PromptShot 0.2.0"
   git push origin v3 v0.2.0     # seulement sur décision du propriétaire
   ```

   Le push du tag déclenche le flux de release (section 5).

## 3. Construire l'installeur NSIS localement

`bundle.active` vaut `false` dans `tauri.conf.json` (les builds de développement ne produisent pas
d'installeur) ; `src-tauri/tauri.bundle.conf.json` l'active. Depuis `app/` :

```powershell
npm ci --prefer-offline
npx tauri build --config src-tauri/tauri.bundle.conf.json --bundles nsis
```

`beforeBuildCommand` lance `npm run build` (synchronisation du design system, `tsc`, Vite).
Résultat : `app/src-tauri/target/release/bundle/nsis/PromptShot_<version>_x64-setup.exe`.

Empreinte à publier avec l'installeur :

```powershell
Get-FileHash .\src-tauri\target\release\bundle\nsis\PromptShot_0.2.0_x64-setup.exe -Algorithm SHA256
```

Contrôles avant diffusion : installation par utilisateur sans droits d'administrateur, association
`.pshot`, démarrage dans la zone de notification, `Ctrl+Maj+S`, désinstallation propre (crochets
`installer-hooks.nsh`).

## 4. Signer l'installeur et l'exécutable

Sans signature, Windows SmartScreen affiche « Windows a protégé votre ordinateur » au premier
lancement. Tauri signe l'exécutable et l'installeur pendant `tauri build` dès qu'une des deux
configurations ci-dessous est présente. La configuration actuelle est prête mais inactive
(`bundle.windows.certificateThumbprint: null`, `digestAlgorithm: "sha256"`,
`timestampUrl: "http://timestamp.digicert.com"`).

Recommandation : garder la configuration de signature dans un fichier séparé
(`src-tauri/tauri.sign.conf.json`, fusionné avec un second `--config`) ou la passer en JSON sur la
ligne de commande, pour que les builds de développement restent non signés.

### 4.1 Azure Trusted Signing (recommandé)

Service de signature géré par Microsoft : pas de jeton matériel, réputation SmartScreen acquise
plus vite qu'avec un certificat OV classique.

1. Le propriétaire crée le compte Trusted Signing, le profil de certificat (validation d'identité)
   et une application Entra ID autorisée à signer (rôle « Trusted Signing Certificate Profile
   Signer »).
2. Installer l'outil de signature : `cargo install trusted-signing-cli`.
3. Configuration Tauri (valeurs à remplacer, aucune n'est secrète) :

   ```json
   {
     "bundle": {
       "windows": {
         "signCommand": "trusted-signing-cli -e https://<region>.codesigning.azure.net -a <compte> -c <profil> -d PromptShot %1"
       }
     }
   }
   ```

4. Fournir les identifiants **par variables d'environnement uniquement** (secrets du dépôt en CI,
   jamais dans un fichier versionné) : `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`,
   `AZURE_TENANT_ID`.

### 4.2 Certificat de signature de code (OV/EV)

- **Certificat dans le magasin Windows** : importer le certificat dans le magasin « Personnel » de
  l'utilisateur qui construit, puis renseigner son empreinte SHA-1 (sans espaces) dans
  `bundle.windows.certificateThumbprint`. `digestAlgorithm` et `timestampUrl` sont déjà réglés.
- **Jeton matériel ou HSM distant** : laisser l'empreinte à `null` et utiliser
  `bundle.windows.signCommand`, par exemple
  `"signtool sign /fd sha256 /tr http://timestamp.digicert.com /td sha256 /sha1 <empreinte> %1"`.

### 4.3 Vérifier

```powershell
signtool verify /pa /v .\src-tauri\target\release\bundle\nsis\PromptShot_0.2.0_x64-setup.exe
signtool verify /pa /v .\src-tauri\target\release\promptshot.exe
```

L'horodatage doit être présent : la signature reste valide après l'expiration du certificat.

## 5. Intégration continue : `.github/workflows/release.yml`

Sur chaque tag `v*`, le flux :

1. vérifie que le tag correspond à la version des manifestes (`bump-version.mjs --check <tag>`) ;
2. installe les dépendances (`npm ci`) et la chaîne Rust stable ;
3. construit l'installeur NSIS **non signé** sans `--features qa` ;
4. calcule l'empreinte SHA-256 et téléverse l'installeur et son empreinte comme artefact.

L'étape de signature Azure Trusted Signing est présente mais commentée. Pour l'activer : créer les
secrets `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, `AZURE_TENANT_ID` et les variables
`TRUSTED_SIGNING_ENDPOINT`, `TRUSTED_SIGNING_ACCOUNT`, `TRUSTED_SIGNING_PROFILE` dans le dépôt,
puis décommenter les étapes marquées « Signature ».

Publier une release GitHub reste une décision manuelle du propriétaire (téléchargement de
l'artefact, relecture, publication).

## 6. Plan : mise à jour automatique (`tauri-plugin-updater`)

Non implémenté. **Attention au cahier des charges** : « Aucun appel réseau. Les données restent sur
la machine. » Une vérification de mise à jour est un appel réseau ; elle ne peut être ajoutée que
sur décision explicite du propriétaire, et dans ce cas désactivée par défaut ou déclenchée
uniquement par l'utilisateur (bouton « Rechercher une mise à jour » dans les Réglages), sans
aucune donnée envoyée hormis la requête du manifeste.

Étapes prévues, une fois la décision prise :

1. **Clés de mise à jour, générées par le propriétaire** (jamais par un agent, jamais versionnées) :

   ```powershell
   npx tauri signer generate -w $env:USERPROFILE\.tauri\promptshot-updater.key
   ```

   La clé privée et son mot de passe vont dans un gestionnaire de secrets et dans les secrets du
   dépôt (`TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`). La perdre empêche
   toute mise à jour des installations existantes : prévoir une sauvegarde hors ligne. Seule la
   clé **publique** entre dans le dépôt.
2. Dépendances : `tauri-plugin-updater = "2"` (Rust, enregistré par
   `.plugin(tauri_plugin_updater::Builder::new().build())`), `@tauri-apps/plugin-updater` côté
   front, et `tauri-plugin-process` pour relancer après installation ; permission
   `updater:default` dans `src-tauri/capabilities/`.
3. Configuration :

   ```json
   {
     "bundle": { "createUpdaterArtifacts": true },
     "plugins": {
       "updater": {
         "pubkey": "<clé publique générée à l'étape 1>",
         "endpoints": ["https://<hôte>/promptshot/latest.json"],
         "windows": { "installMode": "passive" }
       }
     }
   }
   ```

   Le dépôt étant privé, les fichiers d'une release GitHub privée ne sont pas téléchargeables sans
   jeton : il faut un hôte statique public (ou un dépôt public dédié aux releases) pour
   `latest.json` et l'installeur signé `.nsis.zip`/`.sig`.
4. CI : exporter les deux secrets de signature de mise à jour pendant `tauri build`, puis générer
   `latest.json` (version, notes tirées du CHANGELOG, URL et signature de l'installeur) et le
   publier avec l'installeur.
5. Tests avant activation : mise à jour depuis la version N-1 installée, refus d'un paquet mal
   signé, comportement hors ligne (aucune erreur visible, aucun délai au démarrage).

## 7. Après la release

- Vérifier l'artefact téléchargé (empreinte, signature si activée, installation sur une machine
  propre).
- Archiver l'empreinte SHA-256 dans les notes de la release.
- Rouvrir une section `[Non publié]` dans `CHANGELOG.md` si ce n'est pas déjà fait.
