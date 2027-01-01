// Eine zweite, leere lokale Supabase neben der üblichen, mit eigenen Ports und denselben Migrationen (Issue #23): Dorthin
// spielt der Probelauf eine Sicherung zurück, ohne die Datenbank anzurühren, mit der sonst gearbeitet wird.
import { execFile } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

export type EmptySupabase = { API_URL: string; DB_URL: string; PUBLISHABLE_KEY: string; SECRET_KEY: string; stop: () => Promise<void> };

/**
 * Ihre Ports: 243xx statt 543xx. Ab 32768 vergibt Linux, ab 49152 macOS freie Ports an ausgehende Verbindungen; dort war
 * einer der festen Ports manchmal gerade belegt (Issue #140, F16).
 */
const PORTS = '243';

/** Nur was Anmelden und Lesen brauchen; der Speicher muss mit, weil die Migrationen seine Tabellen erwarten. */
const LEFT_OUT = 'studio,postgres-meta,imgproxy,edge-runtime,logflare,vector,supavisor,realtime,mailpit';

/** Startet sie; `stop` beendet sie wieder und wirft ihre Daten weg. */
export async function startEmptySupabase(): Promise<EmptySupabase> {
  const folder = mkdtempSync(join(tmpdir(), 'bingo-probelauf-'));
  cpSync('supabase', join(folder, 'supabase'), { recursive: true, filter: (path) => !/[\\/]\.(temp|branches)/.test(path) });
  const config = join(folder, 'supabase', 'config.jsonc');
  const own = readFileSync(config, 'utf8')
    .replace('"project_id": "bingo"', '"project_id": "bingo-probelauf"')
    .replace(/\b543(\d\d)\b/g, `${PORTS}$1`);
  if (!own.includes('bingo-probelauf') || !own.includes(`${PORTS}22`)) throw new Error('Die zweite Datenbank bekäme dieselben Ports.');
  writeFileSync(config, own);
  const supabase = async (...args: string[]) =>
    (await promisify(execFile)('npx', ['supabase', ...args, '--workdir', folder], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })).stdout;
  const stop = async () => {
    await supabase('stop', '--no-backup');
    rmSync(folder, { recursive: true, force: true });
  };
  // Reste eines abgebrochenen Laufs, sonst wäre sie nicht leer.
  await supabase('stop', '--no-backup');
  try {
    await supabase('start', '-x', LEFT_OUT);
    const status = await supabase('status', '-o', 'json');
    return { ...(JSON.parse(status.slice(status.indexOf('{'))) as Omit<EmptySupabase, 'stop'>), stop };
  } catch (error) {
    await stop();
    throw error;
  }
}
