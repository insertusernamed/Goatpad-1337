#!/usr/bin/env node
// zero-dependency static server for the self-contained Launchpad app.
// serves the site over local HTTP with brotli sidecars or on-the-fly compression.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || process.argv[2] || 8080);
const HOST = process.env.HOST || '127.0.0.1';
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.bin': 'application/octet-stream',
  '.gz': 'application/octet-stream',
  '.webmanifest': 'application/manifest+json', '.webp': 'image/webp', '.ogg': 'audio/ogg',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};
const COMPRESS = new Set(['.html', '.js', '.css', '.json', '.bin', '.svg']);
const cache = new Map();

function load(file) {
  if (cache.has(file)) return cache.get(file);
  const raw = fs.readFileSync(file);
  const ext = path.extname(file);
  let entry;
  if (COMPRESS.has(ext) && raw.length > 512) {
    // prefer a build-time brotli q11 sidecar (tools/precompress.mjs); fall back
    // to on-the-fly q9 compression only if the sidecar is missing.
    let br = null;
    if (fs.existsSync(file + '.br')) br = fs.readFileSync(file + '.br');
    else br = zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 } });
    entry = { raw, br, type: TYPES[ext] || 'application/octet-stream' };
  } else {
    entry = { raw, br: null, type: TYPES[ext] || 'application/octet-stream' };
  }
  cache.set(file, entry);
  return entry;
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    return res.end('method not allowed');
  }
  try {
    const url = new URL(req.url, 'http://localhost');
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/' || rel === '') rel = '/index.html';
    if (rel.split('/').some(part => part.startsWith('.'))) {
      res.writeHead(404);
      return res.end('not found');
    }
    const ext = path.extname(rel);
    if (!TYPES[ext]) {
      res.writeHead(404);
      return res.end('not found');
    }
    const file = path.normalize(path.join(ROOT, rel));
    if (file !== ROOT && !file.startsWith(ROOT + path.sep)) {
      res.writeHead(403);
      return res.end('forbidden');
    }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      return res.end('not found');
    }
    const e = load(file);
    const ae = String(req.headers['accept-encoding'] || '');
    const headers = { 'Content-Type': e.type, 'Cache-Control': 'no-store' };
    if (e.br && /\bbr\b/.test(ae)) {
      headers['Content-Encoding'] = 'br';
      headers['Content-Length'] = e.br.length;
      res.writeHead(200, headers);
      res.end(req.method === 'HEAD' ? undefined : e.br);
    } else {
      headers['Content-Length'] = e.raw.length;
      res.writeHead(200, headers);
      res.end(req.method === 'HEAD' ? undefined : e.raw);
    }
  } catch (err) {
    console.error(err);
    res.writeHead(500);
    res.end('internal server error');
  }
});
server.listen(PORT, HOST, () => console.log(`listening http://${HOST}:${PORT}`));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
