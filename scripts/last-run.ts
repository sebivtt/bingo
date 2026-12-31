// Nachsehen, wie es dem letzten Lauf eines Programms bei Supabase ging (Issues #115 und #116). Läuft auf GitHub mit dem
// öffentlichen Schlüssel der App und erfährt nur, wann der Lauf war und ob er gelang, nie Adressen oder Spielinhalte.
import { createClient } from '@supabase/supabase-js';

/** Der letzte Lauf; `shown` ist sein Zeitpunkt nach deutscher Zeit, zum Anzeigen. */
export type LastRun = { ranAt: Date; ok: boolean; shown: string };

function setting(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Die Angabe ${name} fehlt.`);
  return value;
}

async function lastRun(job: string): Promise<LastRun> {
  const supabase = createClient(setting('VITE_SUPABASE_URL'), setting('VITE_SUPABASE_PUBLISHABLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await supabase.rpc('last_run', { job_name: job });
  if (error) throw new Error('Die Datenbank antwortet nicht. Schläft das Projekt?');
  const run = (data as { ran_at: string; ok: boolean }[])[0];
  if (!run) throw new Error('Es gab noch keinen Lauf. Ist alles eingerichtet?');
  const ranAt = new Date(run.ran_at);
  return { ranAt, ok: run.ok, shown: ranAt.toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'medium', timeStyle: 'short' }) };
}

/** Sieht nach dem Programm `job`; wirft `judge`, endet alles rot, und unter `title` steht der Grund. */
export async function checkLastRun(job: string, title: string, judge: (run: LastRun) => void): Promise<void> {
  try {
    const run = await lastRun(job);
    judge(run);
    console.log(`In Ordnung. Letzter Lauf: ${run.shown} Uhr`);
  } catch (error) {
    console.log(`::error::${title}: ${error instanceof Error ? error.message : 'unbekannter Fehler'}`);
    process.exitCode = 1;
  }
}
