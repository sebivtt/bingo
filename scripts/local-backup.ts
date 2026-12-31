// Sichert die lokale Datenbank in eine Datei (Issue #23, docs/betrieb.md, „Sicherung zurückspielen“):
//   npm run db:backup [-- <Ordner>]
// Führt dafür das echte Programm für Supabase (supabase/functions/create-backup) auf dem eigenen Rechner aus; dessen Umgebung
// `Deno` und die Ablage sind hier nachgestellt. Erreicht nur die lokale Datenbank, also nur erfundene Konten.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { basename, join } from 'node:path';

type Handler = (request: Request) => Promise<Response>;

/** Liegt außerhalb dessen, was ins Repo kommt (.gitignore). */
const folder = process.argv[2] ?? 'lokal/sicherungen';

/** Ablage im Ordner; `saved` sind die Dateien, die dort entstanden sind. */
async function startStore() {
  const saved: string[] = [];
  const server = createServer((request, response) => {
    const path = join(folder, basename(String(request.url)));
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      if (request.method !== 'PUT') return response.end(readFileSync(path));
      writeFileSync(path, Buffer.concat(chunks));
      saved.push(path);
      response.end();
    });
  });
  mkdirSync(folder, { recursive: true });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { saved, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => server.close() };
}

const status = execFileSync('npx', ['supabase', 'status', '-o', 'json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const { API_URL, SECRET_KEY } = JSON.parse(status.slice(status.indexOf('{'))) as { API_URL: string; SECRET_KEY: string };
const store = await startStore();
const secret = randomUUID();
const env: Record<string, string> = {
  SUPABASE_URL: API_URL,
  SUPABASE_SECRET_KEYS: JSON.stringify({ default: SECRET_KEY }),
  BACKUP_SECRET: secret,
  BACKUP_STORE_URL: store.url,
};
let handler: Handler | undefined;
Object.assign(globalThis, { Deno: { env: { get: (name: string) => env[name] }, serve: (given: Handler) => (handler = given) } });
await import('../supabase/functions/create-backup/index.ts');
const response = await handler!(new Request('http://localhost/', { method: 'POST', headers: { 'x-start-secret': secret } }));
store.close();
if (response.ok) console.log(`Datei: ${store.saved.join()}`);
else process.exitCode = 1;
