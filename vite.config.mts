import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: 'src/renderer',
  base: '/',
  plugins: [react()],
  build: {
    outDir: '../../dist/renderer',
    emptyOutDir: true,
    // The app's CSP forbids inline scripts and data: assets beyond images.
    modulePreload: { polyfill: false },
    assetsInlineLimit: 0,
  },
});
