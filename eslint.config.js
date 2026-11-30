// ESLint 9 flat config (replaces the legacy .eslintrc.js).
// Same rule set as before: eslint:recommended + typescript-eslint recommended,
// browser globals. Rules that flag existing, working code are set to "warn"
// so `yarn lint` stays green until they are cleaned up deliberately.
const js = require('@eslint/js');
const tseslint = require('typescript-eslint');
const globals = require('globals');

module.exports = tseslint.config(
  {
    ignores: [
      'node_modules/',
      'build/',
      'dev/server/',
      'gh-pages/',
      'assets/js/',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        ...globals.browser,
        // Injected by webpack DefinePlugin.
        __ASSET_PREFIX__: 'readonly',
        __LINK_LOCATION__: 'readonly',
      },
    },
    rules: {
      // Widespread in existing code; tighten in follow-up cleanups.
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': 'warn',
      'prefer-const': 'warn',
      // ExcelJS is lazily require()d in Storage.ts and ExportTools.ts.
      '@typescript-eslint/no-require-imports': 'warn',
      // Real smell (a throw inside the executor never rejects), but fixing it
      // changes error handling; tracked as a follow-up.
      'no-async-promise-executor': 'warn',
    },
  },
  {
    // Web Worker: classic script, loads xmllint via importScripts.
    files: ['src/workers/**/*.js'],
    languageOptions: {
      sourceType: 'script',
      globals: { ...globals.worker, xmllint: 'readonly' },
    },
  },
  {
    // Node-side config files.
    files: ['*.js'],
    languageOptions: {
      sourceType: 'commonjs',
      globals: globals.node,
    },
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
    },
  },
);
