#!/usr/bin/env node
// Precompress compressible app assets to Brotli quality 11 sidecars (.br).
// server.mjs serves the sidecar directly, avoiding request-time compression.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const EXTS = new Set(['.html', '.js', '.css', '.json', '.bin', '.svg']);
function walk(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) { if (ent.name.startsWith('.') || ent.name === 'tools' || ent.name === 'node_modules') continue; walk(p); }
    else if (EXTS.has(path.extname(ent.name))) {
      const raw = fs.readFileSync(p);
      if (raw.length <= 512) continue;
      const t = Date.now();
      const br = zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 } });
      fs.writeFileSync(p + '.br', br);
      console.log(`${path.relative(ROOT, p)}: ${raw.length} -> ${br.length} (-${(100 - 100 * br.length / raw.length).toFixed(1)}%) ${Date.now() - t}ms`);
    }
  }
}
walk(ROOT);
