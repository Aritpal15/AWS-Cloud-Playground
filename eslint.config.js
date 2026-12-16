import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import jsxA11y from 'eslint-plugin-jsx-a11y';

/**
 * Flat ESLint config.
 *
 * Beyond style, this config enforces the module boundaries documented in
 * docs/ARCHITECTURE.md: the pure engine may not import React, and a simulator may
 * not reach into another simulator's private files.
 *
 * Typed rules are scoped to TypeScript sources only. Plain `.js`/`.mjs` files
 * (this config, the deploy and screenshot scripts) are linted without type
 * information, which is what the type-aware rules require.
 */
export default tseslint.config(
  {
    ignores: [
      'dist',
      'coverage',
      'node_modules',
      '.tmp',
      'playwright-report',
      'test-results',
      '.agents',
      '.claude',
      '.codex',
      'docs/screenshots',
      'src/three/preview',
    ],
  },

  {
    files: ['**/*.{js,mjs,cjs}'],
    ...js.configs.recommended,
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: { ...globals.node, ...globals.browser },
    },
    rules: {
      'no-console': 'off',
    },
  },

  {
    files: ['**/*.{ts,tsx}'],
    extends: [js.configs.recommended, ...tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      ecmaVersion: 2023,
      globals: { ...globals.browser, ...globals.node },
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: {
      'react-hooks': reactHooks,
      'jsx-a11y': jsxA11y,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      ...jsxA11y.flatConfigs.recommended.rules,

      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-non-null-assertion': 'warn',
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/require-await': 'off',
      '@typescript-eslint/no-misused-promises': [
        'error',
        { checksVoidReturn: { attributes: false } },
      ],

      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'no-console': ['error', { allow: ['warn', 'error'] }],
      'no-debugger': 'error',
      'no-restricted-globals': ['error', 'event'],

      // A simulator may not import another simulator's private files. Shared code
      // lives in `simulators/shared` or in `@simulation`.
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@modules/labs/simulators/!(shared)*'],
              message:
                'A simulator may not import another simulator. Share code through @modules/labs/simulators/shared or @simulation.',
            },
          ],
        },
      ],

      // Accessibility guardrails that matter for this product.
      'jsx-a11y/no-autofocus': 'error',
      'jsx-a11y/click-events-have-key-events': 'error',
      'jsx-a11y/no-static-element-interactions': 'warn',
    },
  },

  {
    // The pure engine layer: no React, no renderer, no animation runtime.
    // `types.ts` is excluded because it declares the *type* of the workspace
    // component (`ComponentType<...>`) with a type-only React import; that import
    // is erased at build time, so no React runtime reaches the engine.
    files: ['src/simulation/**/*.ts'],
    ignores: ['src/simulation/types.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'react', message: 'The simulation engine must stay framework-free.' },
            { name: 'react-dom', message: 'The simulation engine must stay framework-free.' },
            { name: 'three', message: 'The simulation engine must stay rendering-free.' },
            { name: 'gsap', message: 'The simulation engine must stay animation-free.' },
          ],
          patterns: [{ group: ['@app/*', '@modules/*', '@design/*', '@components/*'] }],
        },
      ],
    },
  },

  {
    // Test code is allowed the typed-rule relaxations that only make sense in
    // production source: assertions over fixtures, spies read off objects, and
    // throwing helpers that the runner expects to be untyped.
    files: ['tests/**/*.{ts,tsx}', '**/*.test.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
      '@typescript-eslint/unbound-method': 'off',
      '@typescript-eslint/no-unnecessary-type-assertion': 'off',
      'jsx-a11y/no-noninteractive-tabindex': 'off',
    },
  },

  {
    files: ['*.config.{ts,js}', 'scripts/**/*.{ts,mjs,js}'],
    rules: {
      'no-console': 'off',
    },
  },
);
