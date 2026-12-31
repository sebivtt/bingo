// Sichert die lokale Datenbank (Issue #23, #116) mit dem echten Programm für Supabase, aber in ein nachgestelltes Cloudflare
// (R2): Was das Programm dorthin schickt, kommt hier an und verlässt den Rechner nie. Alle Konten und Schlüssel sind erfunden.
import { createHash, createHmac } from 'node:crypto';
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

/**
 * Wie sich Cloudflare verhält: `store` verändert, was es sich merkt; `null` heißt, es bricht die Verbindung ab. `files` sind
 * Sicherungen, die dort schon liegen.
 */
type Options = {
  store?: (file: Buffer) => Buffer | null;
  refuse?: 'PUT' | 'GET';
  unreachable?: boolean;
  files?: Map<string, Buffer>;
  env?: Record<string, string>;
  secret?: string | null;
};

/**
 * `status` ist die Antwort des Programms (200: gesichert und geprüft), `files` der Inhalt des Speichers nach Adresse,
 * `requests` jede Anfrage an ihn.
 */
export type BackupRun = { status: number; output: string; files: Map<string, Buffer>; requests: Request[] };

const SECRET = 'erfundenes-sicherungsgeheimnis';

/** Erfundener Zugang zu R2; `store` ist die Adresse, die sich daraus für die EU ergibt. */
export const R2 = {
  account: '0123456789abcdef0123456789abcdef',
  bucket: 'erfundener-speicher',
  keyId: 'erfundene-kennung',
  secret: 'erfundener-r2-schluessel',
  store: 'https://0123456789abcdef0123456789abcdef.eu.r2.cloudflarestorage.com/erfundener-speicher/',
};

/** Packt eine Datei aus der Ablage aus; wirft, wenn sie nicht vollständig und lesbar ist. */
export const unpack = (file: Buffer) => JSON.parse(gunzipSync(file).toString('utf8')) as Backup;

/**
 * Rechnet die Unterschrift einer Anfrage nach, wie es R2 tut (AWS Signature Version 4), unabhängig vom Programm. Ohne gültige
 * Unterschrift gibt R2 nichts heraus und nimmt nichts an.
 */
function isSigned(request: Request, body: Buffer): boolean {
  const [, day, names, given] =
    /^AWS4-HMAC-SHA256 Credential=erfundene-kennung\/(\d{8})\/auto\/s3\/aws4_request, ?SignedHeaders=([a-z0-9;-]+), ?Signature=([0-9a-f]{64})$/.exec(
      request.headers.get('authorization') ?? '',
    ) ?? [];
  const sha256 = (content: string | Buffer) => createHash('sha256').update(content).digest('hex');
  const time = request.headers.get('x-amz-date') ?? '';
  if (!day || !names || !time.startsWith(day) || request.headers.get('x-amz-content-sha256') !== sha256(body)) return false;
  if (!['host', 'x-amz-content-sha256', 'x-amz-date'].every((name) => names.split(';').includes(name))) return false;
  const { host, pathname, search } = new URL(request.url);
  const headers = names.split(';').map((name) => `${name}:${name === 'host' ? host : request.headers.get(name)}\n`);
  const canonical = [request.method, pathname, search.slice(1), headers.join(''), names, sha256(body)].join('\n');
  const text = ['AWS4-HMAC-SHA256', time, `${day}/auto/s3/aws4_request`, sha256(canonical)].join('\n');
  const sign = (key: string | Buffer, value: string) => createHmac('sha256', key).update(value).digest();
  const key = [day, 'auto', 's3', 'aws4_request'].reduce<string | Buffer>(sign, `AWS4${R2.secret}`);
  return sign(key, text).toString('hex') === given;
}

/** Startet das Programm; `env` ersetzt einzelne Angaben. */
export async function createBackup(options: Options = {}): Promise<BackupRun> {
  const { store = (file) => file, refuse, unreachable = false, files = new Map<string, Buffer>(), env = {}, secret = SECRET } = options;
  const requests: Request[] = [];
  const cloudflare = async (request: Request): Promise<Response> => {
    requests.push(request.clone());
    if (unreachable) throw new TypeError('Cloudflare ist nicht zu erreichen');
    const body = Buffer.from(await request.arrayBuffer());
    if (!isSigned(request, body)) return new Response(`Abgelehnt: ${request.url}`, { status: 403 });
    if (request.method === refuse) return new Response(`Gestört: ${request.url}`, { status: 503 });
    if (request.method === 'PUT') {
      const kept = store(body);
      if (!kept) throw new TypeError('Verbindung abgebrochen');
      files.set(request.url, kept);
      return new Response(null);
    }
    const file = files.get(request.url);
    return new Response(file ? new Uint8Array(file) : null, { status: file ? 200 : 404 });
  };
  const settings = {
    SUPABASE_URL: localSupabase().API_URL,
    SUPABASE_SECRET_KEYS: JSON.stringify({ default: localSupabase().SECRET_KEY }),
    BACKUP_SECRET: SECRET,
    R2_ACCOUNT_ID: R2.account,
    R2_BUCKET: R2.bucket,
    R2_ACCESS_KEY_ID: R2.keyId,
    R2_SECRET_ACCESS_KEY: R2.secret,
    ...env,
  };
  const start = new Request('http://localhost/create-backup', { method: 'POST', headers: secret === null ? {} : { 'x-start-secret': secret } });
  const realFetch = globalThis.fetch;
  // Alles, was nicht an die lokale Datenbank geht, landet hier, damit aus den Tests nie etwas ins Internet kommt.
  globalThis.fetch = (input, init) => {
    const request = new Request(input, init);
    return new URL(request.url).hostname === '127.0.0.1' ? realFetch(input, init) : cloudflare(request);
  };
  try {
    const { response, output } = await callFunction('create-backup', settings, start);
    return { status: response.status, output: output + (await response.text()), files, requests };
  } finally {
    globalThis.fetch = realFetch;
  }
}

/** Sichert und liefert die eine Datei, die dabei entsteht. */
export async function backupFile(): Promise<{ file: Buffer; backup: Backup; output: string }> {
  const { status, files, output } = await createBackup();
  const [file] = files.values();
  if (status !== 200 || !file || files.size !== 1) throw new Error(`Keine Sicherung entstanden (${status}).`);
  return { file, backup: unpack(file), output };
}
