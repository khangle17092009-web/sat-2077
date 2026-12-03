import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
    watch: {
      ignored: ['**/.e2e-tmp/**'],
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('node_modules/katex') && !id.includes('.css')) return 'katex';
            if (id.includes('@supabase')) return 'supabase';
            if (
              id.includes('framer-motion') ||
              id.includes('motion-dom') ||
              id.includes('motion-utils')
            ) {
              return 'motion';
            }
            if (
              id.includes('/react/') ||
              id.includes('/react-dom/') ||
              id.includes('scheduler')
            ) {
              return 'react';
            }
            return 'vendor';
          }
          if (
            id.includes('/src/data/vocab1300.json') ||
            id.includes('/src/data/mathFormulas.json')
          ) {
            return 'data-shards';
          }
          if (id.includes('/src/data/')) return 'data-questions';
        },
      },
    },
  },
});
