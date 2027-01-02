// Spielt eine Sicherung zurück (Issue #23, docs/betrieb.md, „Sicherung zurückspielen“):
//   npm run db:restore -- <Datei> [--ersetzen]
// Ziel ist die lokale Datenbank, sonst die aus SUPABASE_DB_URL. Alles läuft in einer Transaktion: Scheitert etwas, bleibt die
// Datenbank, wie sie war. Steht dort schon etwas, geht es nur mit `--ersetzen`; dann gilt danach genau der Stand der Sicherung.
// Fehler nennen nur ihre Art und die Tabelle, keine Inhalte.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import pg from 'pg';
import { limits, watchDatabase } from './database-watch.ts';
import { isAllowedTarget, isLocal, projectOf } from './restore-target.ts';

type Row = Record<string, unknown>;
type Backup = { format: number; project: string; created_at: string; migration: string; accounts: Row[]; tables: Record<string, Row[]> };

/** Adresse der lokalen Datenbank; für alle gleich und kein Geheimnis. */
const LOCAL_DB_URL = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';

const TIMES = limits(process.env);

/** Beim Abschließen riss die Verbindung ab: Ob die Datenbank fertig wurde, weiß hier niemand. */
class UnclearOutcome extends Error {}

/** Die Verbindung stand und riss vor dem Abschließen ab: Die Datenbank verwirft dann alles. */
class ConnectionLost extends Error {}

const amount = (accounts: number, games: number) => `${accounts} Konten, ${games} Spiele`;

/** Was in der Sicherung steckt, für die Anzeige: Zeitpunkt und Anzahlen. */
function describe(backup: Backup): string {
  const made = new Date(backup.created_at).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'medium', timeStyle: 'short' });
  return `Stand vom ${made} Uhr, ${amount(backup.accounts.length, backup.tables.games?.length ?? 0)}`;
}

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

const qualified = (table: string) => `public.${pg.escapeIdentifier(table)}`;

/** Eine Sicherung passt zu demselben oder einem neueren Stand der Datenbank; neue Spalten bekommen dann ihre Voreinstellung. */
async function checkVersion(client: pg.Client, backup: Backup): Promise<void> {
  const { rows } = await client.query<{ version: string }>('select max(version) as version from supabase_migrations.schema_migrations');
  if (!rows[0]?.version || rows[0].version < backup.migration) {
    throw new Error('Die Datenbank ist älter als die Sicherung. Erst müssen dort alle Datenbankänderungen eingespielt sein.');
  }
}

/** Leert die Datenbank, wenn das erlaubt ist, und nennt sonst beide Seiten; mit den Konten enden auch alle Anmeldungen. */
async function makeRoom(client: pg.Client, backup: Backup, replace: boolean): Promise<void> {
  const { rows } = await client.query<{ accounts: number; games: number }>(
    'select (select count(*) from auth.users)::int as accounts, (select count(*) from public.games)::int as games',
  );
  const { accounts, games } = rows[0]!;
  if (accounts + games > 0 && !replace) {
    throw new Error(
      `In der Datenbank steht schon etwas: ${amount(accounts, games)}. In der Sicherung: ${describe(backup)}. ` +
        'Nur mit dem Zusatz --ersetzen wird das eine gelöscht und durch das andere ersetzt.',
    );
  }
  const tables = Object.keys(backup.tables).map(qualified).join(', ');
  await client.query(`truncate ${tables} cascade`);
  await client.query('delete from auth.users');
}

/**
 * Teilt die Zeilen in Stücke von rund 500 kB. Jedes ist ein eigener Befehl: So zeigt sich auch beim Hochladen über ein
 * langsames Netz regelmäßig, dass es vorangeht (#180).
 */
function portions(rows: Row[]): string[] {
  const result: string[] = [];
  let current: string[] = [];
  let size = 0;
  for (const text of rows.map((row) => JSON.stringify(row))) {
    if (size + text.length > 500_000 && current.length > 0) {
      result.push(`[${current.join(',')}]`);
      current = [];
      size = 0;
    }
    current.push(text);
    size += text.length;
  }
  if (current.length > 0) result.push(`[${current.join(',')}]`);
  return result;
}

/** Legt die Konten so an, wie Supabase sie nach einer Anmeldung per Mail speichert, aber ohne Anmeldung und ohne Codes. */
async function restoreAccounts(client: pg.Client, accounts: string): Promise<void> {
  const given = [accounts];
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
  for (const portion of portions(rows)) {
    await client.query(`insert into ${table} (${columns}) select ${columns} from json_populate_recordset(null::${table}, $1)`, [portion]);
  }
  await client.query(`alter table ${table} enable trigger user`);
}

/**
 * Eine Sicherung von vor #118 weiß nicht, welche Bingos schon gemeldet sind. Dann gelten alle als gemeldet, wie in der
 * Migration 20261231080000_request_and_bingo_notifications.sql; sonst gingen beim nächsten Haken alte Mitteilungen hinaus.
 */
async function markBingosAsAnnounced(client: pg.Client): Promise<void> {
  await client.query(`insert into public.announced_bingos (game_id, user_id, is_winner)
    select g.id, s.user_id, s.won from public.games g cross join lateral public.game_standings(g.id) s where s.bingos > 0`);
}

/** Warum schon der Aufbau der Verbindung scheiterte; sonst `null`. */
function connectionProblem(error: Error): string | null {
  if ('code' in error) return `Keine Verbindung zur Datenbank (${String(error.code)}).`;
  // So meldet das Paket `pg`, dass beim Aufbau zu lange nichts kam.
  if (error.message === 'timeout expired' || error.message === 'Query read timeout') return 'Keine Verbindung zur Datenbank (keine Antwort).';
  // So meldet das Paket `pg`, dass die Gegenseite schon beim Aufbau aufgelegt hat.
  if (error.message.startsWith('Connection terminated')) return 'Keine Verbindung zur Datenbank (beim Aufbau abgebrochen).';
  return null;
}

/** Welche Art von Fehler, ohne Inhalte: Die Meldungen der Datenbank können Werte enthalten. */
function reasonOf(error: unknown): string {
  if (error instanceof pg.DatabaseError && error.code === '28P01') return 'Das Passwort in der Adresse der Datenbank stimmt nicht.';
  if (error instanceof pg.DatabaseError && error.code === '55P03') return 'Ein früherer Versuch ist dort noch nicht beendet. In ein paar Minuten noch einmal versuchen.';
  if (error instanceof pg.DatabaseError) return `Die Datenbank meldet ${error.code ?? 'einen Fehler'}${error.table ? ` bei ${error.table}` : ''}.`;
  if (error instanceof ConnectionLost) return 'Die Verbindung zur Datenbank riss ab.';
  return error instanceof Error ? (connectionProblem(error) ?? error.message) : 'Unbekannter Fehler.';
}

/** Zeitgrenzen der Datenbank, nur für diese Transaktion (#180). */
async function setLimits(client: pg.Client): Promise<void> {
  const settings = {
    // Ein langer Schritt darf dauern; Supabase könnte von sich aus eine Grenze je Befehl setzen.
    statement_timeout: 0,
    // Verstummt die Verbindung, erfährt die Datenbank vom Abbruch nichts und hielte die Tabellen gesperrt. Die erste Grenze
    // zählt, wenn sie auf den nächsten Befehl wartet, die anderen drei, wenn einer nur halb ankam.
    idle_in_transaction_session_timeout: Math.round(TIMES.giveUpAfter),
    tcp_keepalives_idle: 30,
    tcp_keepalives_interval: 10,
    tcp_keepalives_count: 3,
    // Hält ein früherer Versuch sie trotzdem noch, soll dieser nicht ohne Meldung hängen.
    lock_timeout: Math.round(TIMES.waitForOthers),
  };
  for (const [name, value] of Object.entries(settings)) await client.query(`set local ${name} = ${value}`);
}

/**
 * Spielt alles in einer Transaktion zurück. `isCutOff` sagt, ob die Verbindung abgerissen ist: Wie das System einen Abriss
 * meldet, hängt davon ab, wie viel gerade unterwegs war (#164).
 */
async function restore(client: pg.Client, backup: Backup, replace: boolean, isCutOff: () => boolean): Promise<void> {
  try {
    await client.query('begin');
    await setLimits(client);
    await checkVersion(client, backup);
    await makeRoom(client, backup, replace);
    for (const portion of portions(backup.accounts)) await restoreAccounts(client, portion);
    for (const [table, rows] of Object.entries(backup.tables)) await restoreTable(client, qualified(table), rows);
    if (!('announced_bingos' in backup.tables)) await markBingosAsAnnounced(client);
  } catch (error) {
    // Vor dem Zurückrollen festhalten: Reißt die Verbindung erst dabei ab, bleibt der eigentliche Grund der wichtigere.
    const reason = isCutOff() && !(error instanceof pg.DatabaseError) ? new ConnectionLost() : error;
    await client.query('rollback').catch(() => undefined);
    throw reason;
  }
  await client.query('commit').catch((error: unknown) => {
    // Hat die Datenbank selbst abgelehnt, ist alles beim Alten; ohne Antwort ist es offen.
    throw error instanceof pg.DatabaseError ? error : new UnclearOutcome();
  });
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const [path] = args.filter((arg) => arg !== '--ersetzen');
  if (!path) throw new Error('Es fehlt die Datei: npm run db:restore -- <Datei>');
  const backup = readBackup(path);
  const url = process.env.SUPABASE_DB_URL || LOCAL_DB_URL;
  if (!isLocal(url) && !projectOf(url)) throw new Error('Die Adresse der Datenbank ist unvollständig oder nicht lesbar.');
  if (!isAllowedTarget(backup.project, url)) throw new Error('Diese Sicherung gehört nicht in diese Datenbank.');
  const ca = readFileSync(new URL('supabase-root-ca.crt', import.meta.url), 'utf8');
  // Zusätze hinter „?“ würden die Prüfung des Zertifikats verstellen.
  const config: pg.ClientConfig = { connectionString: url.split('?')[0], ssl: isLocal(url) ? false : { ca } };
  // `keepAlive` hält die Verbindung während eines langen Schritts offen; ob sie noch lebt, prüft `watchDatabase`.
  const client = new pg.Client({ ...config, connectionTimeoutMillis: TIMES.connectWithin, keepAlive: true, keepAliveInitialDelayMillis: 60_000 });
  // Reißt die Verbindung ab, scheitert der laufende Befehl; ohne diese Zeile stürzte das Programm ohne Auskunft ab.
  let cutOff = false;
  client.on('error', () => {
    cutOff = true;
  });
  await client.connect();
  const ownPid = { text: 'select pg_backend_pid() as pid', query_timeout: TIMES.connectWithin };
  const { pid } = (await client.query<{ pid: number }>(ownPid)).rows[0]!;
  const stopWatching = watchDatabase(config, pid, TIMES, () => {
    cutOff = true;
    // Beendet auch einen laufenden Befehl; der scheitert dann wie bei einem gemeldeten Abriss.
    void client.end();
  });
  try {
    await restore(client, backup, args.includes('--ersetzen'), () => cutOff);
  } finally {
    stopWatching();
    // Nicht abwarten: Das Ergebnis steht fest, und eine gerade verstummte Datenbank verabschiedet sich nicht.
    void client.end();
  }
  console.log(`Zurückgespielt: ${describe(backup)}.`);
}

try {
  await main();
} catch (error) {
  console.log(
    error instanceof UnclearOutcome
      ? 'Unklar, ob zurückgespielt ist: Die Verbindung riss ganz am Ende ab. Denselben Befehl noch einmal ausführen.'
      : `Nicht zurückgespielt, an der Datenbank ist nichts geändert. ${reasonOf(error)}`,
  );
  process.exitCode = 1;
}
// Sonst hielte eine Verbindung, die nicht mehr antwortet, das Programm offen.
process.exit();
