// Der nächtliche Betrieb der Sicherung (Issue #116): wie die Datenbank das Programm startet und wie GitHub am Morgen nachsieht
// (Szenarien S1, V2, G1, G3). Läuft gegen die lokale Supabase; jede Anfrage zum Starten entsteht in einer Transaktion, die
// zurückgenommen wird, und geht deshalb nie hinaus. Adresse und Geheimnis sind erfunden.
import { spawnSync } from 'node:child_process';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { adminClient, anonymousClient, createAccount, localSupabase, signedInClient, uniqueEmail } from '../support/local-supabase';

const db = new pg.Client({ connectionString: localSupabase().DB_URL });
beforeAll(() => db.connect());
afterAll(() => db.end());

const URL = 'https://example.org/functions/v1/create-backup';
type Queued = { method: string; url: string; headers: Record<string, string>; body: string };

/** Was die Datenbank mit diesen hinterlegten Angaben auf den Weg brächte. */
async function startWith(secrets: Record<string, string>): Promise<Queued[]> {
  await db.query('begin');
  try {
    await db.query("delete from vault.secrets where name in ('backup_url', 'backup_secret')");
    for (const [name, value] of Object.entries(secrets)) await db.query('select vault.create_secret($1, $2)', [value, name]);
    await db.query('select public.start_backup()');
    const { rows } = await db.query<Queued>("select method, url, headers, convert_from(body, 'UTF8') as body from net.http_request_queue where url like 'https://example.org/%'");
    return rows;
  } finally {
    await db.query('rollback');
  }
}

describe('Start der Sicherung', () => {
  it('ohne hinterlegtes Geheimnis passiert nichts, so sichert die Testdatenbank nie', async () => {
    expect(await startWith({})).toEqual([]);
    expect(await startWith({ backup_url: URL })).toEqual([]);
    expect(await startWith({ backup_secret: 'erfunden' })).toEqual([]);
  });

  it('S1 mit Geheimnis startet genau ein Lauf in Frankfurt; die Anfrage enthält weder Personendaten noch einen anderen Schlüssel', async () => {
    const queued = await startWith({ backup_url: URL, backup_secret: 'erfunden' });
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({ method: 'POST', url: URL, body: '{}' });
    expect(queued[0]!.headers).toEqual({ 'x-start-secret': 'erfunden', 'x-region': 'eu-central-1', 'Content-Type': 'application/json' });
  });

  it('S1 startet jede Nacht einmal, im Winter wie im Sommer', async () => {
    const { rows } = await db.query<{ schedule: string; command: string }>("select schedule, command from cron.job where jobname = 'sicherung'");
    // Weltzeit; in Deutschland 2:47 Uhr (Winter) bzw. 3:47 Uhr (Sommer).
    expect(rows).toEqual([{ schedule: '47 1 * * *', command: 'select public.start_backup()' }]);
  });

  it('über die Schnittstelle startet das niemand, auch nicht angemeldet, und niemand meldet ein Ergebnis', async () => {
    const email = uniqueEmail('tom');
    await createAccount(email, 'Tom');
    for (const client of [anonymousClient(), await signedInClient(email)]) {
      expect((await client.rpc('start_backup')).error?.code).toBe('42501');
      expect((await client.rpc('record_run', { job_name: 'backup', succeeded: true })).error?.code).toBe('42501');
    }
    expect((await adminClient().rpc('start_backup')).error?.code).toBe('42501');
  });
});

describe('Nachsehen am Morgen auf GitHub', () => {
  /** Stellt den letzten Lauf auf „vor so vielen Minuten“; `null` heißt, es gab noch keinen. */
  async function lastBackup(minutesAgo: number | null, ok = true) {
    await db.query("delete from public.job_runs where job = 'backup'");
    if (minutesAgo !== null) await db.query("insert into public.job_runs values ('backup', now() - make_interval(mins => $1), $2)", [minutesAgo, ok]);
  }

  /** Sieht nach wie der Ablauf auf GitHub, nur mit den öffentlichen Angaben der App. */
  function check(address = localSupabase().API_URL) {
    const env = { PATH: process.env.PATH, VITE_SUPABASE_URL: address, VITE_SUPABASE_PUBLISHABLE_KEY: localSupabase().PUBLISHABLE_KEY };
    const result = spawnSync(process.execPath, ['scripts/check-backup.ts'], { encoding: 'utf8', env });
    return { exitCode: result.status, output: result.stdout };
  }

  it('S1 grün, wenn die letzte Sicherung gelang und höchstens 26 Stunden alt ist', async () => {
    for (const age of [0, 4 * 60, 26 * 60 - 2]) {
      await lastBackup(age);
      expect(check()).toEqual({ exitCode: 0, output: expect.stringContaining('In Ordnung') as string });
    }
  });

  it('G1 rot, wenn die Sicherung älter ist, gescheitert ist oder es noch keine gab', async () => {
    await lastBackup(26 * 60 + 2);
    expect(check()).toEqual({ exitCode: 1, output: expect.stringMatching(/^::error::.*ausgefallen/) as string });
    await lastBackup(5, false);
    expect(check()).toEqual({ exitCode: 1, output: expect.stringMatching(/^::error::.*gescheitert/) as string });
    await lastBackup(null);
    expect(check()).toEqual({ exitCode: 1, output: expect.stringMatching(/^::error::.*noch keine/) as string });
  });

  it('G3 rot, wenn die Datenbank nicht antwortet', () => {
    expect(check('http://127.0.0.1:9')).toEqual({ exitCode: 1, output: expect.stringMatching(/^::error::.*antwortet nicht/) as string });
  });

  it('V2 wer den Zustand abfragt, erfährt nur Zeitpunkt und Ergebnis', async () => {
    await lastBackup(5);
    const { data } = await anonymousClient().rpc('last_run', { job_name: 'backup' });
    expect(data).toEqual([{ ran_at: expect.any(String) as string, ok: true }]);
  });
});
