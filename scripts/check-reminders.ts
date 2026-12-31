// Sieht nach, ob die Erinnerungsmails heute verschickt wurden (Issue #115). Läuft jeden Tag auf GitHub
// (.github/workflows/erinnerungen.yml) mit dem öffentlichen Schlüssel der App und erfährt nur, wann der letzte Lauf bei
// Supabase war und ob er gelang. Endet sonst mit einem Fehler; dann bekommt Sebastian Bescheid.
import { createClient } from '@supabase/supabase-js';
import { isUpToDate } from './reminder-schedule.ts';

function setting(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Die Angabe ${name} fehlt.`);
  return value;
}

async function main(): Promise<void> {
  const supabase = createClient(setting('VITE_SUPABASE_URL'), setting('VITE_SUPABASE_PUBLISHABLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await supabase.rpc('last_run', { job_name: 'reminders' });
  if (error) throw new Error('Die Datenbank antwortet nicht. Schläft das Projekt?');
  const run = (data as { ran_at: string; ok: boolean }[])[0];
  if (!run) throw new Error('Es gab noch keinen Lauf. Ist alles eingerichtet?');
  const ranAt = new Date(run.ran_at);
  const shown = ranAt.toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'medium', timeStyle: 'short' });
  if (!isUpToDate(ranAt, new Date())) throw new Error(`Der letzte Lauf war am ${shown} Uhr, danach ist einer ausgefallen.`);
  if (!run.ok) throw new Error('Beim letzten Lauf gingen nicht alle Mails hinaus.');
  console.log(`In Ordnung. Letzter Lauf: ${shown} Uhr`);
}

try {
  await main();
} catch (error) {
  console.log(`::error::Erinnerungsmails: ${error instanceof Error ? error.message : 'unbekannter Fehler'}`);
  process.exitCode = 1;
}
