import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import { ViteEjsPlugin } from 'vite-plugin-ejs';
import { templateData } from './src/data/helpers.js';

const srcDir = fileURLToPath(new URL('./src', import.meta.url));

export default defineConfig({
  root: srcDir,
  // Relative base: assets and links keep working under /<repo-name>/ on GitHub Pages.
  base: './',
  plugins: [ViteEjsPlugin(templateData, { ejs: { views: [srcDir] } })],
  css: {
    preprocessorOptions: {
      scss: { api: 'modern-compiler' }
    }
  },
  build: {
    // GitHub Pages can serve the /docs folder of the main branch.
    outDir: resolve(srcDir, '../docs'),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        index: resolve(srcDir, 'index.html'),
        list: resolve(srcDir, 'list.html'),
        details: resolve(srcDir, 'details.html'),
        form: resolve(srcDir, 'form.html')
      }
    }
  }
});
