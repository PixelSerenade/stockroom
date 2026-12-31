import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig({
  ignores: ['dist/**', 'node_modules/**', 'coverage/**', '**/*.tsbuildinfo'],
}, {
  files: ['src/**/*.{ts,tsx}', 'vite.config.ts', 'postcss.config.js', 'tailwind.config.js'],
  extends: [js.configs.recommended, tseslint.configs.recommended],
});
