import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [
    react({
      babel: {
        plugins: [
          ['@babel/plugin-proposal-decorators', { legacy: true }],
          ['@babel/plugin-transform-class-properties', { loose: true }],
        ],
      },
    }),
  ],
  optimizeDeps: {
    exclude: ['@babylonjs/core', '@babylonjs/loaders', '@babylonjs/materials'],
  },
  build: {
    chunkSizeWarningLimit: 3500,
    modulePreload: {
      resolveDependencies: (_filename, deps) => deps.filter((dep) => !dep.includes('babylon')),
    },
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'babylon-core',
              test: /node_modules[\\/]@babylonjs[\\/](core|materials)/,
              priority: 20,
            },
            {
              name: 'babylon-loaders',
              test: /node_modules[\\/]@babylonjs[\\/]loaders/,
              priority: 20,
            },
          ],
        },
      },
    },
  },
  server: {
    host: '0.0.0.0',
    port: 5174,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
});
