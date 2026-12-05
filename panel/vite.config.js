import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The type on the picture reads each wallpaper frame's luminance map (src/scene/maps.js). The
// maps are made from the frames by `npm run wallpaper:maps` and bundled as hashed assets; a
// build without them would quietly fall back to the coarse thumbnails, so it stops instead.
function luminanceMaps() {
  return {
    name: 'wallpaper-luminance-maps',
    apply: 'build',
    async buildStart() {
      const { WALLPAPERS } = await import('./src/scene/backgrounds.js');
      const dir = fileURLToPath(new URL('./assets/wallpaper-luminance/', import.meta.url));
      const missing = WALLPAPERS.flatMap(({ id, solar }) => [...new Set(solar.map((f) => f.i))].map((i) => `${id}-${i}-luma.png`))
        .filter((name) => !existsSync(dir + name));
      if (missing.length) {
        this.error(`Missing wallpaper luminance maps in assets/wallpaper-luminance/: ${missing.join(', ')}. Run npm run wallpaper:maps first.`);
      }
    },
  };
}

export default defineConfig(async ({ command, isPreview }) => {
  const target = process.env.ROUTER_URL;
  const simulator = command === 'serve' && !isPreview && !target;
  const proxy = target
    ? Object.fromEntries(['/ubus', '/cgi-bin', '/luci-static'].map((path) => [path, { target, changeOrigin: false }]))
    : undefined;
  const plugins = [react(), luminanceMaps()];
  if (simulator) plugins.push((await import('./src/lib/mock/server.js')).mockServer());
  return {
    plugins,
    define: { __PANEL_SIMULATOR__: JSON.stringify(simulator) },
    server: { port: 5190, strictPort: true, proxy },
    preview: { port: 5190, strictPort: true, proxy },
  };
});
