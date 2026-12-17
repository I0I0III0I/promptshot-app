// Configuration ESLint (format « flat », ESLint 9) — axe 4 de l'audit.
// Périmètre : le code de l'application (src/) et les scripts Node (scripts/).
// Exclus : la copie du design system (src/ds, régénérée par sync-ds depuis design/promptshot-ui),
// le cœur Rust (src-tauri), les bancs manuels (tests/, voir tests/README.md) et les archives.
// Règle de conduite : seules les vraies erreurs restent en « error » ; les écarts déjà présents dans
// le code au moment de l'introduction du lint sont en « warn », pour être résorbés au fil de l'eau
// sans bloquer la CI.
import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['dist/', 'node_modules/', 'src/ds/', 'src-tauri/', 'tests/', 'archive/'],
  },
  {
    linterOptions: { reportUnusedDisableDirectives: 'error' },
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
    },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      // Règles historiques des hooks : un appel conditionnel est un vrai bogue.
      'react-hooks/rules-of-hooks': 'error',
      // Dépendances d'effet : signalées sans bloquer (des omissions volontaires existent).
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
  {
    files: ['scripts/**/*.{ts,mjs,js}', 'eslint.config.js', 'vite.config.ts'],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.node,
    },
  },
  {
    rules: {
      // Écarts déjà présents dans le code existant : avertissements, pas des erreurs.
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }],
      '@typescript-eslint/no-explicit-any': 'warn',
      // Les caractères de contrôle des expressions de nettoyage (noms de fichiers, textes OCR/QR)
      // sont voulus : avertissement seulement.
      'no-control-regex': 'warn',
      'prefer-const': 'warn',
    },
  },
  {
    // Tests : les doublures (mocks, faux contextes Canvas/Worker) s'appuient sur des transtypages
    // « any » et sur des alias de this assumés.
    files: ['src/**/*.test.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-this-alias': 'warn',
    },
  },
);
