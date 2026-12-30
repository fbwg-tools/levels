import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// ESLint only reads its config from a default export
export default defineConfig(
    { ignores: ['dist/', 'level/', '.claude/', 'docs/reviews/', 'docs/drafts/'] },
    js.configs.recommended,
    tseslint.configs.strict,
    {
        languageOptions: { globals: { ...globals.node, ...globals.browser } },
        rules: {
            curly: ['error', 'multi-line'],
            eqeqeq: 'error',
            'no-var': 'error',
            'prefer-const': 'error',
        },
    },
);
