// Sichert die lokale Datenbank in eine Datei (Issue #23, docs/betrieb.md, „Sicherung zurückspielen“):
//   npm run db:backup [-- <Ordner>]
// Führt dafür das echte Programm für Supabase (supabase/functions/create-backup) auf dem eigenen Rechner aus; dessen Umgebung
// `Deno` und Cloudflare sind hier nachgestellt. Erreicht nur die lokale Datenbank, also nur erfundene Konten, und schickt
// nichts ins Internet.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

type Handler = (request: Request) => Promise<Response>;

/** Liegt außerhalb dessen, was ins Repo kommt (.gitignore). */
const folder = process.argv[2] ?? 'lokal/sicherungen';

/** Die Dateien, die dieser Lauf angelegt hat. */
const saved: string[] = [];

/** Statt Cloudflare: legt eine Datei im Ordner ab oder liest sie dort. */
async function folderStore(request: Request): Promise<Response> {
  const path = join(folder, basename(new URL(request.url).pathname));
  if (request.method !== 'PUT') return new Response(readFileSync(path));
  writeFileSync(path, new Uint8Array(await request.arrayBuffer()));
  saved.push(path);
  return new Response(null);
}

const status = execFileSync('npx', ['supabase', 'status', '-o', 'json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const { API_URL, SECRET_KEY } = JSON.parse(status.slice(status.indexOf('{'))) as { API_URL: string; SECRET_KEY: string };
mkdirSync(folder, { recursive: true });
const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const request = new Request(input, init);
  return request.url.startsWith(API_URL) ? realFetch(input, init) : folderStore(request);
};
const secret = randomUUID();
const env: Record<string, string> = {
  SUPABASE_URL: API_URL,
  SUPABASE_SECRET_KEYS: JSON.stringify({ default: SECRET_KEY }),
  BACKUP_SECRET: secret,
  R2_ACCOUNT_ID: '0'.repeat(32),
  R2_BUCKET: 'lokal',
  R2_ACCESS_KEY_ID: 'erfunden',
  R2_SECRET_ACCESS_KEY: 'erfunden',
};
let handler: Handler | undefined;
Object.assign(globalThis, { Deno: { env: { get: (name: string) => env[name] }, serve: (given: Handler) => (handler = given) } });
await import('../supabase/functions/create-backup/index.ts');
const response = await handler!(new Request('http://localhost/', { method: 'POST', headers: { 'x-start-secret': secret } }));
if (response.ok) console.log(`Datei: ${saved.join()}`);
else process.exitCode = 1;
