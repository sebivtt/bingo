// Ein kleiner Server für die fertig gebaute App, dessen Fassung sich im Test austauschen lässt (Issue #40, S50).
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';

const TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
};

/** Macht aus dem Bau in `folder` eine neue Fassung mit anderem Seitentitel, wie es ein neuer Bau täte. */
function publish(folder: string, title: string) {
  const assets = join(folder, 'assets');
  const script = readdirSync(assets).find((name) => name.endsWith('.js'))!;
  const renamed = `index-${createHash('sha256').update(title).digest('hex').slice(0, 8)}.js`;
  renameSync(join(assets, script), join(assets, renamed));
  const index = join(folder, 'index.html');
  writeFileSync(index, readFileSync(index, 'utf8').replace(script, renamed).replace(/<title>.*<\/title>/, `<title>${title}</title>`));
  const worker = join(folder, 'sw.js');
  const source = readFileSync(worker, 'utf8').replace(script, renamed);
  writeFileSync(worker, source.replace(/__VERSION__ = '[^']*'/, `__VERSION__ = '${renamed}'`));
}

/**
 * Startet den Server mit dem Bau aus `dist`. `publish` veröffentlicht eine neue Fassung; `slow` lässt die Seite selbst so
 * viele Millisekunden auf sich warten.
 */
export async function serveApp() {
  const folder = mkdtempSync(join(tmpdir(), 'bingo-app-'));
  cpSync('dist', folder, { recursive: true });
  let delay = 0;
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://localhost').pathname;
    const file = extname(path) ? path : '/index.html';
    const answer = () => {
      try {
        const content = readFileSync(join(folder, file));
        response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
        response.end(content);
      } catch {
        // Eine Datei der vorigen Fassung gibt es nach dem Veröffentlichen nicht mehr.
        response.writeHead(404).end();
      }
    };
    if (file === '/index.html' && delay > 0) setTimeout(answer, delay);
    else answer();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
    publish: (title: string) => publish(folder, title),
    slow: (milliseconds: number) => {
      delay = milliseconds;
    },
    close: () => {
      server.closeAllConnections();
      server.close();
      rmSync(folder, { recursive: true, force: true });
    },
  };
}
