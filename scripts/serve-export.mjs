#!/usr/bin/env node
// Static file server for the OpenDV export.
//
// `next start` does not work with `output: export`, so this serves the `out/`
// directory the same way the production nginx does: same route resolution
// (trailingSlash: true means /report is served from /report/index.html) and
// the same Content-Security-Policy.
//
// It exists because the obvious alternative, the `serve` package, phones home
// to check for updates. This project ships no telemetry and no network calls,
// and a build server is no exception.
//
// It uses only the Node standard library. Nothing here goes into the shipped
// artefact; it is a development and test server.
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(process.argv[2] ?? 'out');
const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '127.0.0.1';

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

// The app holds the user's data in the page: no remote script, no connection
// to a third-party host, no object or base URI. The Next.js App Router emits
// inline bootstrap scripts, so 'unsafe-inline' is required for script-src
// unless the app moves to a nonce-based policy, which a static export cannot
// supply because there is no request to generate a per-request nonce.
//
// The policy itself is written down once, in src/lib/security/policy.txt,
// because the page carries it too and the two have to say the same thing.
const CSP = readFileSync(
  path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), 'src', 'lib', 'security', 'policy.txt'),
  'utf8',
).trim();

function resolveFile(urlPath) {
  // Strip the query string and the hash, then refuse any path that tries to
  // escape the export directory.
  //
  // A path that cannot be decoded is refused rather than decoded: the
  // decoding throws on a malformed escape such as "%zz", and a throw here
  // would end the process, so a single stray request would take the server
  // down with it.
  let clean;
  try {
    clean = decodeURIComponent(urlPath.split('?')[0].split('#')[0]);
  } catch {
    return null;
  }
  if (clean.includes('\0')) return null;

  const candidate = path.join(root, clean);
  const relative = path.relative(root, candidate);
  if (relative.startsWith('..') || path.isAbsolute(relative)) return null;

  if (existsSync(candidate)) {
    const stats = statSync(candidate);
    if (stats.isFile()) return candidate;
    const index = path.join(candidate, 'index.html');
    if (existsSync(index)) return index;
  }
  return null;
}

const server = createServer(async (request, response) => {
  const filePath = resolveFile(request.url ?? '/');

  if (!filePath) {
    const notFound = path.join(root, '404.html');
    if (existsSync(notFound)) {
      const body = await readFile(notFound);
      response.writeHead(404, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': CSP,
        'X-Content-Type-Options': 'nosniff',
      });
      response.end(body);
      return;
    }
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Not found');
    return;
  }

  const extension = path.extname(filePath).toLowerCase();
  const headers = {
    'Content-Type': CONTENT_TYPES[extension] ?? 'application/octet-stream',
    'Content-Security-Policy': CSP,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  };

  // The HTML shell is never cached, so a new deployment is picked up on the
  // next request rather than after a cache expiry.
  if (extension === '.html') {
    headers['Cache-Control'] = 'no-cache';
  } else if (filePath.includes(`${path.sep}_next${path.sep}static${path.sep}`)) {
    headers['Cache-Control'] = 'public, max-age=31536000, immutable';
  } else {
    headers['Cache-Control'] = 'public, max-age=86400';
  }

  response.writeHead(200, headers);
  if (request.method === 'HEAD') {
    response.end();
    return;
  }
  createReadStream(filePath).pipe(response);
});

server.listen(port, host, () => {
  console.log(`OpenDV export served from ${root} at http://${host}:${port}`);
});
