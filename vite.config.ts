import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: { outDir: 'dist', target: 'chrome140', assetsInlineLimit: 0, modulePreload: false },
});
