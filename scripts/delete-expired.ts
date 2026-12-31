// Löscht die Fotos und Videos aller Spiele, die seit mehr als 30 Tagen vorbei sind (Issue #43, NAW-06). Läuft jede Nacht
// auf GitHub (.github/workflows/loeschen.yml). Was fällig ist, entscheidet die Datenbank (`expire_evidence`); sie sperrt
// die Dateien auch sofort für alle. Gelöscht werden sie hier über den Speicher, weil die Datenbank das nicht kann.
// Endet mit einem Fehler, wenn danach noch etwas da ist; dann meldet es der Ablauf Sebastian, und die nächste Nacht holt es nach
// (G49). Das Protokoll kann jeder lesen: nur Anzahlen und Fehlermeldungen, keine Kennungen und keine Zugangsdaten.
import { spawnSync } from 'node:child_process';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

type StoredFile = { bucket: string; name: string };

/** So viele Dateien löscht eine Anfrage an den Speicher. */
const AT_ONCE = 100;

function setting(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Die Angabe ${name} fehlt.`);
  return value;
}

/**
 * Sperrt, was fällig ist, und liefert alle Dateien, die davon noch im Speicher liegen. Über dasselbe Werkzeug wie die
 * Datenbankänderungen; was es meldet, steht nur bei einem Fehler im Protokoll, denn es nennt auch den Datenbankserver.
 */
function expiredFiles(databaseUrl: string): StoredFile[] {
  const query = 'select bucket, name from public.expire_evidence()';
  const options = ['--yes', '--agent', 'no', '--output', 'json', `--remote=${databaseUrl}`];
  const result = spawnSync('npx', ['supabase', 'db', 'query', ...options, query], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0) {
    console.log(result.stderr);
    throw new Error('Die Datenbank ließ sich nicht abfragen.');
  }
  return JSON.parse(result.stdout) as StoredFile[];
}

/** Löscht die Dateien in Stücken; scheitert eins, geht es mit dem nächsten weiter. Liefert die Fehler. */
async function deleteFiles(supabase: SupabaseClient, files: StoredFile[]): Promise<string[]> {
  const errors: string[] = [];
  for (const bucket of new Set(files.map((file) => file.bucket))) {
    const own = files.filter((file) => file.bucket === bucket);
    for (let start = 0; start < own.length; start += AT_ONCE) {
      const names = own.slice(start, start + AT_ONCE).map((file) => file.name);
      const { error } = await supabase.storage.from(bucket).remove(names);
      if (error) errors.push(error.message);
    }
  }
  return errors;
}

async function main(): Promise<void> {
  const databaseUrl = setting('SUPABASE_DB_URL');
  const supabase = createClient(setting('VITE_SUPABASE_URL'), setting('VITE_SUPABASE_PUBLISHABLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const files = expiredFiles(databaseUrl);
  if (files.length === 0) return console.log('Nichts zu löschen.');
  const errors = await deleteFiles(supabase, files);
  // Noch einmal nachsehen: Was der Speicher nicht löschen darf, übergeht er ohne Fehler.
  // Es zählt nur die Liste von eben; was um Mitternacht herum neu fällig wird, kommt in der nächsten Nacht dran.
  const stored = new Set(expiredFiles(databaseUrl).map((file) => file.name));
  const left = files.filter((file) => stored.has(file.name)).length;
  console.log(`${files.length - left} von ${files.length} Dateien gelöscht.`);
  if (left > 0) throw new Error(`${left} Dateien sind noch da. ${[...new Set(errors)].join(' ')}`);
}

try {
  await main();
} catch (error) {
  console.log(`::error::Löschen nicht abgeschlossen: ${error instanceof Error ? error.message : 'unbekannter Fehler'}`);
  process.exitCode = 1;
}
