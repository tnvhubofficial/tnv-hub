import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { SITE_URL } from '../server/lib/publicDisplay.mjs';

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'hub-metadata',
      transformIndexHtml: html => html.replaceAll('__HUB_ORIGIN__', SITE_URL)
    }
  ],
  server: {
    port: 5173,
    fs: { allow: ['.', '../server/lib/publicDisplay.mjs', '../server/lib/tnvRoles.mjs', '../server/data/designations.json', '../server/data/contactZones.json'] },
    // The Node server (server.js on main) serves /api during development
    proxy: {
      '/api': {
        target: `http://localhost:${process.env.API_PORT || 3001}`,
        changeOrigin: true
      }
    }
  }
});
