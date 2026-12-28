// Construction de la page : tout ce que le navigateur charge va dans ../web, que sert le programme. Rien ne vient d'un autre site.
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: '../web',
    emptyOutDir: true,
    target: 'baseline-widely-available',
    assetsInlineLimit: 0,          // la politique de sécurité refuse un script ou une police écrits dans une adresse
    modulePreload: { polyfill: false },
    license: { fileName: 'licences.md' },  // celles des paquets réunis dans la page
    chunkSizeWarningLimit: 1200,   // maplibre-gl
    rolldownOptions: {
      output: {
        // Noms sans empreinte : le serveur fait vérifier chaque fichier (no-cache), et une page ouverte pendant une mise à jour retrouve les siens.
        entryFileNames: 'js/[name].js',
        chunkFileNames: 'js/[name].js',
        assetFileNames: ({ names }) => (names[0]?.endsWith('.css') ? 'css/[name][extname]' : names[0]?.endsWith('.woff2') ? 'css/polices/[name][extname]' : 'js/[name][extname]'),
        minifyInternalExports: false,  // les essais reprennent les calculs de la page (tests/test_pages.py, bulle)
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules\/.*(react|scheduler)/ },
            { name: 'calculs', test: /src\/(noyau|donnees|gestes)\/|node_modules\/.*d3-/ },
          ],
        },
      },
    },
  },
});
