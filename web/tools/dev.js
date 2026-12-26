// Local server for tests and screenshots: the static files plus the API, against the Firebase emulators.
//   firebase emulators:exec --project demo-projection "node tools/dev.js"
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
process.env.GCLOUD_PROJECT ||= 'demo-projection';
process.env.OWNER_EMAILS ||= 'owner@totalchb.com';
process.env.FIREBASE_WEB_CONFIG ||= JSON.stringify({ projectId: process.env.GCLOUD_PROJECT, apiKey: 'demo', authDomain: 'demo', emulators: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };
const { default: api } = await import('../api/[op].js');

export function start(port = Number(process.env.PORT) || 4173) {
  return new Promise((ok) => {
    const s = createServer(async (req, res) => {
      const path = new URL(req.url, 'http://x').pathname;
      if (path.startsWith('/api/')) return api(req, res);
      try {
        const file = join(ROOT, normalize(path === '/' ? '/index.html' : path)), data = await readFile(file);
        res.setHeader('content-type', TYPES[extname(file)] || 'application/octet-stream'); res.end(data);
      } catch { res.statusCode = 404; res.end('Not found'); }
    }).listen(port, () => ok(s));
  });
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { await start(); console.log('http://localhost:4173'); }
