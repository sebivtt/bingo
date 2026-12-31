// Spielt eine Sicherung zurück (Issue #23, docs/betrieb.md, „Sicherung zurückspielen“):
//   npm run db:restore -- <Datei> [--ersetzen]
// Ziel ist die lokale Datenbank, sonst die aus SUPABASE_DB_URL. Alles läuft in einer Transaktion: Scheitert etwas, bleibt die
// Datenbank, wie sie war. Steht dort schon etwas, geht es nur mit `--ersetzen`; dann gilt danach genau der Stand der Sicherung.
// Fehler nennen nur ihre Art und die Tabelle, keine Inhalte.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import pg from 'pg';
import { isAllowedTarget, isLocal } from './restore-target.ts';

type Row = Record<string, unknown>;
type Backup = { format: number; project: string; created_at: string; migration: string; accounts: Row[]; tables: Record<string, Row[]> };

/** Adresse der lokalen Datenbank; für alle gleich und kein Geheimnis. */
const LOCAL_DB_URL = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';

/** Öffnet die Datei; eine halbe oder fremde lehnt schon das Auspacken oder Lesen ab. */
function readBackup(path: string): Backup {
  let backup: Backup;
  try {
    backup = JSON.parse(gunzipSync(readFileSync(path)).toString('utf8')) as Backup;
  } catch {
    throw new Error('Die Datei fehlt, ist unvollständig oder keine Sicherung.');
  }
  if (backup?.format !== 1) throw new Error('Diese Art von Sicherung kennt das Programm nicht.');
  return backup;
}

/** Eine Sicherung passt zu demselben oder einem neueren Stand der Datenbank; neue Spalten bekommen dann ihre Voreinstellung. */
async function checkVersion(client: pg.Client, backup: Backup): Promise<void> {
  const { rows } = await client.query<{ version: string }>('select max(version) as version from supabase_migrations.schema_migrations');
  if (!rows[0]?.version || rows[0].version < backup.migration) {
    throw new Error('Die Datenbank ist älter als die Sicherung. Erst müssen dort alle Datenbankänderungen eingespielt sein.');
  }
}

/** Leert die Datenbank, wenn das erlaubt ist; mit den Konten enden auch alle Anmeldungen. */
async function makeRoom(client: pg.Client, tables: string, replace: boolean): Promise<void> {
  const { rows } = await client.query<{ used: boolean }>('select exists (select 1 from auth.users) or exists (select 1 from public.games) as used');
  if (rows[0]!.used && !replace) {
    throw new Error('In der Datenbank steht schon etwas. Nur mit „--ersetzen“ wird es gelöscht und durch die Sicherung ersetzt.');
  }
  await client.query(`truncate ${tables} cascade`);
  await client.query('delete from auth.users');
}

/** Legt die Konten so an, wie Supabase sie nach einer Anmeldung per Mail speichert, aber ohne Anmeldung und ohne Codes. */
async function restoreAccounts(client: pg.Client, accounts: Row[]): Promise<void> {
  const given = [JSON.stringify(accounts)];
  const from = 'from json_to_recordset($1) as a (id uuid, email text, confirmed boolean)';
  await client.query(
    `insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, encrypted_password, confirmation_token,
       recovery_token, email_change_token_new, email_change, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
     select '00000000-0000-0000-0000-000000000000', a.id, 'authenticated', 'authenticated', a.email,
       case when a.confirmed then now() end, '', '', '', '', '', '{"provider": "email", "providers": ["email"]}', '{}', now(), now()
     ${from}`,
    given,
  );
  await client.query(
    `insert into auth.identities (provider_id, user_id, identity_data, provider, created_at, updated_at)
     select a.id::text, a.id, jsonb_build_object('sub', a.id, 'email', a.email, 'email_verified', a.confirmed, 'phone_verified', false),
       'email', now(), now()
     ${from}`,
    given,
  );
}

/**
 * Schreibt die Zeilen genau so, wie sie waren. Die eigenen Regeln der Datenbank ruhen dabei: Sie gelten für Spielende und
 * trügen sonst zum Beispiel Mitspieler doppelt ein. Verweise zwischen den Tabellen bleiben geprüft.
 */
async function restoreTable(client: pg.Client, table: string, rows: Row[]): Promise<void> {
  const columns = Object.keys(rows[0] ?? {}).map((name) => pg.escapeIdentifier(name)).join(', ');
  if (!columns) return;
  await client.query(`alter table ${table} disable trigger user`);
  await client.query(`insert into ${table} (${columns}) select ${columns} from json_populate_recordset(null::${table}, $1)`, [JSON.stringify(rows)]);
  await client.query(`alter table ${table} enable trigger user`);
}

/** Welche Art von Fehler, ohne Inhalte: Die Meldungen der Datenbank können Werte enthalten. */
function reasonOf(error: unknown): string {
  if (error instanceof pg.DatabaseError) return `Die Datenbank meldet ${error.code ?? 'einen Fehler'}${error.table ? ` bei ${error.table}` : ''}.`;
  if (error instanceof Error && 'code' in error) return `Keine Verbindung zur Datenbank (${String(error.code)}).`;
  return error instanceof Error ? error.message : 'Unbekannter Fehler.';
}

async function restore(client: pg.Client, backup: Backup, replace: boolean): Promise<void> {
  const tables = Object.entries(backup.tables).map(([name, rows]) => [`public.${pg.escapeIdentifier(name)}`, rows] as const);
  await client.query('begin');
  try {
    await checkVersion(client, backup);
    await makeRoom(client, tables.map(([table]) => table).join(', '), replace);
    await restoreAccounts(client, backup.accounts);
    for (const [table, rows] of tables) await restoreTable(client, table, rows);
    await client.query('commit');
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const [path] = args.filter((arg) => arg !== '--ersetzen');
  if (!path) throw new Error('Es fehlt die Datei: npm run db:restore -- <Datei>');
  const backup = readBackup(path);
  const url = process.env.SUPABASE_DB_URL || LOCAL_DB_URL;
  if (!isAllowedTarget(backup.project, url)) throw new Error('Diese Sicherung gehört nicht in diese Datenbank.');
  const ca = readFileSync(new URL('supabase-root-ca.crt', import.meta.url), 'utf8');
  const client = new pg.Client({ connectionString: url, ssl: isLocal(url) ? false : { ca } });
  await client.connect();
  try {
    await restore(client, backup, args.includes('--ersetzen'));
  } finally {
    await client.end();
  }
  const made = new Date(backup.created_at).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'medium', timeStyle: 'short' });
  console.log(`Zurückgespielt: Stand vom ${made} Uhr, ${backup.accounts.length} Konten, ${backup.tables.games?.length ?? 0} Spiele.`);
}

try {
  await main();
} catch (error) {
  console.log(`Nicht zurückgespielt, an der Datenbank ist nichts geändert. ${reasonOf(error)}`);
  process.exitCode = 1;
}
