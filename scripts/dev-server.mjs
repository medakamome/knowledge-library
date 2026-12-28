import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig, assertWithinDir } from './lib/config.mjs';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8'
};

const config = loadConfig();
const publicDir = config.resolved.publicDir;
const port = Number(process.env.PORT || process.argv[2] || 4173);
const host = process.env.HOST || '127.0.0.1';

const server = http.createServer((req, res) => {
  try {
    const reqUrl = new URL(req.url || '/', `http://${host}:${port}`);
    let decodedPath = decodeURIComponent(reqUrl.pathname);
    if (decodedPath.endsWith('/')) {
      decodedPath += 'index.html';
    }

    const relPath = decodedPath.replace(/^\/+/, '');
    let filePath = assertWithinDir(publicDir, path.join(publicDir, relPath), 'request path');

    if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
      filePath = path.join(filePath, 'index.html');
    }

    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      const notFoundPath = path.join(publicDir, '404.html');
      if (fs.existsSync(notFoundPath)) {
        res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
        fs.createReadStream(notFoundPath).pipe(res);
        return;
      }
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 Not Found');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`Bad Request: ${err.message}`);
  }
});

server.listen(port, host, () => {
  console.log(`[dev-server] Serving ${publicDir} at http://${host}:${port}`);
});
