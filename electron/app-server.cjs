// Serves ptzIP's bundled screens from this computer, so the desktop app opens without internet.
// Read-only static files on 127.0.0.1; camera work still goes through the companion on port 3344.
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
// The file a request path names, or null when it is missing or would leave the bundled folder.
function resolveFile(root, pathname) {
  let relative;
  try { relative = decodeURIComponent(pathname); } catch { return null; }
  if (relative.includes('\0')) return null;
  const file = path.join(root, path.normalize('/' + relative));
  if (!file.startsWith(root + path.sep)) return null;
  try { return fs.statSync(file).isFile() ? file : null; } catch { return null; }
}
function startAppServer(root, port) {
  return new Promise((resolve, reject) => {
    root = path.resolve(root);
    const index = path.join(root, 'index.html');
    if (!fs.existsSync(index)) { reject(Error('This installer has no bundled copy of the app screens.')); return; }
    const host = `127.0.0.1:${port}`;
    const server = http.createServer((req, res) => {
      if (req.headers.host !== host || (req.method !== 'GET' && req.method !== 'HEAD')) { res.writeHead(403).end(); return; }
      const pathname = String(req.url || '/').split('?')[0];
      // Page addresses without a file extension open the app; a missing file is a plain 404.
      const file = resolveFile(root, pathname) || (path.extname(pathname) ? null : index);
      if (!file) { res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found'); return; }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Content-Length': fs.statSync(file).size, 'Cache-Control': pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache', 'X-Content-Type-Options': 'nosniff' });
      if (req.method === 'HEAD') res.end(); else fs.createReadStream(file).pipe(res);
    });
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve({ server, origin: `http://${host}` }));
  });
}
module.exports = { startAppServer, resolveFile };
