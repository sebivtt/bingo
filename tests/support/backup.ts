// Sichert die lokale Datenbank (Issue #23) mit dem echten Programm für Supabase, aber in eine nachgestellte Ablage auf dem
// eigenen Rechner. Alle Konten sind erfunden.
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { gunzipSync } from 'node:zlib';
import { callFunction } from './edge-function';
import { localSupabase } from './local-supabase';

/** Eine Sicherung, wie sie in der Ablage liegt, ausgepackt. */
export type Backup = {
  format: number;
  project: string;
  created_at: string;
  migration: string;
  accounts: { id: string; email: string; confirmed: boolean }[];
  tables: Record<string, Record<string, unknown>[]>;
};

/** Wie sich die Ablage verhält: `store` verändert, was sie sich merkt; `null` heißt, sie bricht die Verbindung ab. */
type Options = {
  store?: (file: Buffer) => Buffer | null;
  refuse?: 'PUT' | 'GET';
  env?: Record<string, string>;
  secret?: string | null;
};

/** `status` ist die Antwort des Programms (200: gesichert und geprüft), `files` der Inhalt der Ablage nach Namen. */
export type BackupRun = { status: number; output: string; files: Map<string, Buffer> };

const SECRET = 'erfundenes-sicherungsgeheimnis';

/** Packt eine Datei aus der Ablage aus; wirft, wenn sie nicht vollständig und lesbar ist. */
export const unpack = (file: Buffer) => JSON.parse(gunzipSync(file).toString('utf8')) as Backup;

/** Startet das Programm; `env` ersetzt einzelne Angaben. */
export async function createBackup({ store = (file) => file, refuse, env = {}, secret = SECRET }: Options = {}): Promise<BackupRun> {
  const files = new Map<string, Buffer>();
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const name = String(request.url);
      response.setHeader('connection', 'close');
      if (request.method === refuse) return response.writeHead(503).end(`Gestört: ${name}`);
      if (request.method === 'PUT') {
        const kept = store(Buffer.concat(chunks));
        if (!kept) return request.socket.destroy();
        files.set(name, kept);
        return response.writeHead(200).end();
      }
      const file = files.get(name);
      response.writeHead(file ? 200 : 404).end(file);
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const settings = {
    SUPABASE_URL: localSupabase().API_URL,
    SUPABASE_SECRET_KEYS: JSON.stringify({ default: localSupabase().SECRET_KEY }),
    BACKUP_SECRET: SECRET,
    BACKUP_STORE_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    ...env,
  };
  const request = new Request('http://localhost/create-backup', { method: 'POST', headers: secret === null ? {} : { 'x-start-secret': secret } });
  try {
    const { response, output } = await callFunction('create-backup', settings, request);
    return { status: response.status, output: output + (await response.text()), files };
  } finally {
    server.close();
  }
}

/** Sichert und liefert die eine Datei, die dabei entsteht. */
export async function backupFile(): Promise<{ file: Buffer; backup: Backup; output: string }> {
  const { status, files, output } = await createBackup();
  const [file] = files.values();
  if (status !== 200 || !file || files.size !== 1) throw new Error(`Keine Sicherung entstanden (${status}).`);
  return { file, backup: unpack(file), output };
}
