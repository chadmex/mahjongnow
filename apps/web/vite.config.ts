import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  let apiOrigin = '';
  const rawApi = (env.VITE_API_URL || process.env.VITE_API_URL || '').trim();
  if (rawApi) {
    try {
      apiOrigin = new URL(rawApi).origin;
    } catch {
      apiOrigin = '';
    }
  }

  return {
    plugins: [
      react(),
      {
        name: 'mahjongnow-api-preconnect',
        transformIndexHtml(html) {
          if (!apiOrigin) return html;
          return html.replace(
            '<link rel="preconnect" href="https://fonts.googleapis.com" />',
            `<link rel="preconnect" href="${apiOrigin}" crossorigin />\n    <link rel="dns-prefetch" href="${apiOrigin}" />\n    <link rel="preconnect" href="https://fonts.googleapis.com" />`,
          );
        },
      },
    ],
    esbuild: {
      drop: mode === 'production' ? ['debugger'] : [],
    },
    build: {
      target: 'es2020',
      cssMinify: 'esbuild',
      modulePreload: { polyfill: false },
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/three')) return 'three-vendor';
            if (id.includes('node_modules/react') || id.includes('node_modules/scheduler')) {
              return 'react-vendor';
            }
            return undefined;
          },
        },
      },
    },
    server: {
      port: 5173,
      host: '127.0.0.1',
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:3001',
          changeOrigin: true,
        },
        '/ws': {
          target: 'ws://127.0.0.1:3001',
          ws: true,
        },
      },
    },
  };
});
