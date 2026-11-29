import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Cache } from './lib/cache.js';
import { HebError, fetchNewProducts, searchStores } from './lib/heb.js';
import { demoProducts, demoStores } from './lib/demo.js';

const PORT = Number(process.env.PORT || 3000);
const DEMO = process.env.DEMO === '1';
const PUBLIC_DIR = join(fileURLToPath(new URL('.', import.meta.url)), 'public');

// Memory-only caches. Products: fresh 30 min, then served stale for up to 6 h
// while refreshing in the background. Store lookups barely change: 1 day.
const productCache = new Cache({ ttlMs: 30 * 60e3, staleMs: 6 * 3600e3, maxEntries: 200 });
const storeCache = new Cache({ ttlMs: 24 * 3600e3, staleMs: 24 * 3600e3, maxEntries: 500 });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};

const staticCache = new Map(); // path -> { body, gz, etag, type } (memory only)

async function serveStatic(req, res, pathname) {
  const rel = normalize(pathname === '/' ? '/index.html' : pathname).replace(/^(\.\.[/\\])+/, '');
  const file = join(PUBLIC_DIR, rel);
  if (!file.startsWith(PUBLIC_DIR)) return send(res, 403, 'Forbidden');

  let asset = staticCache.get(file);
  if (!asset) {
    let body;
    try {
      body = await readFile(file);
    } catch {
      // SPA fallback for unknown, extension-less paths.
      return extname(rel) ? send(res, 404, 'Not found') : serveStatic(req, res, '/');
    }
    asset = {
      body,
      gz: gzipSync(body),
      etag: `"${createHash('sha1').update(body).digest('base64url').slice(0, 16)}"`,
      type: MIME[extname(file)] || 'application/octet-stream',
    };
    if (process.env.NODE_ENV === 'production') staticCache.set(file, asset);
  }

  if (req.headers['if-none-match'] === asset.etag) return send(res, 304);
  const gzip = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  res.writeHead(200, {
    'Content-Type': asset.type,
    'Cache-Control': 'no-cache',
    ETag: asset.etag,
    Vary: 'Accept-Encoding',
    ...(gzip && { 'Content-Encoding': 'gzip' }),
  });
  res.end(gzip ? asset.gz : asset.body);
}

function sendJson(req, res, status, data, maxAge = 0) {
  const body = Buffer.from(JSON.stringify(data));
  const gzip = body.length > 1024 && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': maxAge ? `public, max-age=${maxAge}, stale-while-revalidate=3600` : 'no-store',
    Vary: 'Accept-Encoding',
    ...(gzip && { 'Content-Encoding': 'gzip' }),
  });
  res.end(gzip ? gzipSync(body) : body);
}

function send(res, status, text = '') {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(text);
}

function sendError(req, res, err) {
  if (err instanceof HebError) {
    return sendJson(req, res, err.status, { error: { code: err.code, message: err.message } });
  }
  console.error(err);
  sendJson(req, res, 500, { error: { code: 'internal', message: 'Something went wrong.' } });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');

  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');

    if (url.pathname === '/api/config') {
      return sendJson(req, res, 200, { demo: DEMO });
    }

    if (url.pathname === '/api/stores') {
      const q = (url.searchParams.get('q') || '').trim().slice(0, 80);
      if (q.length < 2) return sendJson(req, res, 400, { error: { code: 'bad_query', message: 'Type a ZIP or city.' } });
      if (DEMO) return sendJson(req, res, 200, { stores: demoStores(q) });
      const { value, hit } = await storeCache.get(q.toLowerCase(), () => searchStores(q));
      res.setHeader('X-Cache', hit);
      return sendJson(req, res, 200, { stores: value.slice(0, 12) }, 3600);
    }

    if (url.pathname === '/api/products') {
      const store = url.searchParams.get('store') || '';
      if (!/^\d{1,6}$/.test(store)) {
        return sendJson(req, res, 400, { error: { code: 'bad_store', message: 'Pick a store first.' } });
      }
      if (DEMO) return sendJson(req, res, 200, demoProducts(store));
      const { value, hit } = await productCache.get(store, () => fetchNewProducts(store));
      res.setHeader('X-Cache', hit);
      return sendJson(req, res, 200, value, 300);
    }

    if (url.pathname.startsWith('/api/')) return sendJson(req, res, 404, { error: { code: 'not_found', message: 'Not found' } });
    return serveStatic(req, res, url.pathname);
  } catch (err) {
    sendError(req, res, err);
  }
});

server.listen(PORT, () => {
  console.log(`New at H-E-B → http://localhost:${PORT}${DEMO ? '  (demo data)' : ''}`);
});
