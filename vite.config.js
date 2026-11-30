import { defineConfig } from 'vite';
import cesium from 'vite-plugin-cesium';

// Two entries, one scene stack. Each page loads Cesium on its own so neither
// pays for the other.
const ITALY_PROXY = {
  target: 'http://wms.pcn.minambiente.it',
  changeOrigin: true,
  rewrite: (path) => path.replace(/^\/it-ortho/, '/ogc'),
};

export default defineConfig({
  // Stamped into the bundle so a page can say which build it is. Without it,
  // "still broken" and "still the old build" look the same from here.
  define: { __BUILD__: JSON.stringify(new Date().toISOString().slice(0, 16).replace('T', ' ')) },
  plugins: [cesium()],
  build: {
    rollupOptions: {
      input: {
        main: 'index.html',
        fly: 'fly.html',
        ride: 'ride.html',
      },
    },
  },
  // Italy's national orthophoto is http-only, so in production nginx proxies
  // it at /it-ortho (see /etc/nginx/sites-available/opengeo-sim). Without the
  // same path here, a local build draws every other country and leaves Italy
  // blank, which looks exactly like a broken layer.
  server: {
    host: '0.0.0.0',
    proxy: { '/it-ortho': ITALY_PROXY },
  },
  preview: {
    proxy: { '/it-ortho': ITALY_PROXY },
  },
});
