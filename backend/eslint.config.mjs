import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

const nodeGlobals = Object.fromEntries(
  ['process', 'URL', 'fetch', 'console', 'setTimeout', 'clearTimeout', 'Date', 'String', 'Error'].map(
    (name) => [name, 'readonly'],
  ),
);

export default defineConfig({
  ignores: ['dist/**', 'node_modules/**', 'coverage/**', '**/*.tsbuildinfo'],
}, {
  files: ['src/**/*.ts', 'test/**/*.ts', 'scripts/**/*.mjs'],
  extends: [js.configs.recommended, tseslint.configs.recommended],
  languageOptions: { globals: nodeGlobals },
});
