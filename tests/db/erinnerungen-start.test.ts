// Wie die Datenbank die Erinnerungsmails startet (Issue #115): jeden Mittag, nur mit hinterlegtem Geheimnis und ohne
// Personendaten. Läuft gegen die lokale Supabase; jede Anfrage entsteht in einer Transaktion, die zurückgenommen wird, und
// geht deshalb nie hinaus. Adresse und Geheimnis sind erfunden.
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { adminClient, anonymousClient, createAccount, localSupabase, signedInClient, uniqueEmail } from '../support/local-supabase';

const db = new pg.Client({ connectionString: localSupabase().DB_URL });
beforeAll(() => db.connect());
afterAll(() => db.end());

const URL = 'https://example.org/functions/v1/send-reminders';
type Queued = { method: string; url: string; headers: Record<string, string>; body: string };

/** Was die Datenbank mit diesen hinterlegten Angaben auf den Weg brächte. */
async function startWith(secrets: Record<string, string>): Promise<Queued[]> {
  await db.query('begin');
  try {
    await db.query("delete from vault.secrets where name in ('reminders_url', 'reminders_secret')");
    for (const [name, value] of Object.entries(secrets)) await db.query('select vault.create_secret($1, $2)', [value, name]);
    await db.query('select public.start_reminders()');
    const { rows } = await db.query<Queued>("select method, url, headers, convert_from(body, 'UTF8') as body from net.http_request_queue where url like 'https://example.org/%'");
    return rows;
  } finally {
    await db.query('rollback');
  }
}

describe('Start der Erinnerungsmails', () => {
  it('ohne hinterlegtes Geheimnis passiert nichts, so verschickt die Testdatenbank nie eine Mail', async () => {
    expect(await startWith({})).toEqual([]);
    expect(await startWith({ reminders_url: URL })).toEqual([]);
    expect(await startWith({ reminders_secret: 'erfunden' })).toEqual([]);
  });

  it('mit Geheimnis startet genau ein Lauf in Frankfurt; die Anfrage enthält keine Personendaten', async () => {
    const queued = await startWith({ reminders_url: URL, reminders_secret: 'erfunden' });
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({ method: 'POST', url: URL, body: '{}' });
    expect(queued[0]!.headers).toEqual({ 'x-start-secret': 'erfunden', 'x-region': 'eu-central-1', 'Content-Type': 'application/json' });
  });

  it('S65 startet im Winter wie im Sommer kurz nach 12:00 Uhr deutscher Zeit', async () => {
    const { rows } = await db.query<{ schedule: string; command: string }>("select schedule, command from cron.job where jobname = 'erinnerungsmails'");
    // Weltzeit: 12 Uhr hier ist dort 11 Uhr (Winter) bzw. 10 Uhr (Sommer).
    expect(rows).toEqual([{ schedule: '7 10,11 * * *', command: 'select public.start_reminders()' }]);
    const timezone = await db.query<{ TimeZone: string }>("select current_setting('cron.timezone') as \"TimeZone\"");
    expect(timezone.rows[0]!.TimeZone).toBe('GMT');
  });

  it('über die Schnittstelle startet das niemand, auch nicht angemeldet, und niemand meldet ein Ergebnis', async () => {
    const email = uniqueEmail('tom');
    await createAccount(email, 'Tom');
    for (const client of [anonymousClient(), await signedInClient(email)]) {
      expect((await client.rpc('start_reminders')).error?.code).toBe('42501');
      expect((await client.rpc('record_run', { job_name: 'reminders', succeeded: true })).error?.code).toBe('42501');
      expect((await client.from('job_runs').select('*')).error?.code).toBe('42501');
    }
    expect((await adminClient().rpc('start_reminders')).error?.code).toBe('42501');
  });
});
