// Gemeinsames der Programme, die GitHub regelmäßig gegen die echte Datenbank startet (Issues #43 und #115). Ihr Protokoll
// kann jeder lesen: nur Anzahlen und Fehlermeldungen, keine Kennungen, Adressen und Zugangsdaten.
import { spawnSync } from 'node:child_process';

/** Eine Angabe aus der Umgebung; fehlt sie, bricht das Programm ab. */
export function setting(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Die Angabe ${name} fehlt.`);
  return value;
}

/**
 * Führt SQL aus und liefert die Zeilen. Über dasselbe Werkzeug wie die Datenbankänderungen; was es meldet, steht nur bei
 * einem Fehler im Protokoll, denn es nennt auch den Datenbankserver.
 */
export function queryDatabase<Row>(databaseUrl: string, query: string): Row[] {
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
  return JSON.parse(result.stdout) as Row[];
}
