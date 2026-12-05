import { createRouter } from './router.js';
import { hardwareProfile, profileKey } from './hardware.js';

// Router state belongs to the dev server, so reloads and independent logins see the same device.
export function mockServer() {
  const handle = createRouter({ demoHistory: true });
  const switchRouter = createRouter({ legacySwitch: true, demoHistory: true });
  // One more router per hardware profile asked for with ?hw= (hardware.js), made on first use.
  const profiles = new Map();
  const routerFor = (url) => {
    if (url.searchParams.get('mock') === 'switch') return switchRouter;
    const key = profileKey(url.searchParams.get('hw'));
    if (!key) return handle;
    if (!profiles.has(key)) profiles.set(key, createRouter({ demoHistory: true, hw: hardwareProfile(key) }));
    return profiles.get(key);
  };
  return {
    name: 'openwrt-simulator',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url, 'http://localhost');
        const transfer = /^\/cgi-bin\/cgi-(upload|download|backup)$/.exec(url.pathname);
        if (url.pathname !== '/ubus' && !transfer) return next();
        res.setHeader('Cache-Control', 'no-store');
        try {
          if (req.method !== 'POST') {
            res.statusCode = 405;
            return res.end();
          }
          const chunks = [];
          let length = 0;
          for await (const chunk of req) {
            length += chunk.length;
            if (length > (transfer ? 32 * 1024 ** 2 : 1024 ** 2)) {
              res.statusCode = 413;
              return res.end();
            }
            chunks.push(chunk);
          }
          const raw = Buffer.concat(chunks);
          await new Promise((resolve) => setTimeout(resolve, 150 + Math.random() * 250));
          if (transfer) {
            const form = await new Request(url, {
              method: 'POST',
              headers: { 'Content-Type': req.headers['content-type'] },
              body: raw,
            }).formData();
            const fields = Object.fromEntries(form);
            if (fields.filedata instanceof Blob)
              fields.filedata = Buffer.from(await fields.filedata.arrayBuffer());
            // A transfer carries no ?hw=: the router it belongs to is the one that knows its session.
            let result, denied;
            for (const router of [handle, switchRouter, ...profiles.values()]) {
              try {
                result = router.transfer(transfer[1], fields);
                denied = null;
                break;
              } catch (error) {
                if (error.code !== -32002) throw error;
                denied = error;
              }
            }
            if (denied) throw denied;
            res.setHeader('Content-Type', result.type);
            return res.end(result.body);
          }
          res.setHeader('Content-Type', 'application/json');
          const mode = url.searchParams.get('mock');
          res.end(
            JSON.stringify(routerFor(url)(JSON.parse(raw.toString()), mode)),
          );
        } catch (error) {
          res.statusCode = error.code === -32002 ? 403 : 400;
          res.end('{}');
        }
      });
    },
  };
}
