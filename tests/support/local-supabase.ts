// Zugang zur lokalen Supabase für Tests (Issue #3). Die Schlüssel kommen bei jedem Lauf frisch aus
// `supabase status`, damit kein Schlüssel im Repo steht und die Tests nie eine echte Datenbank treffen.
import { execFileSync, spawnSync } from 'node:child_process';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import pg from 'pg';

type LocalStatus = {
  API_URL: string;
  DB_URL: string;
  PUBLISHABLE_KEY: string;
  SECRET_KEY: string;
  MAILPIT_URL: string;
};

let cached: LocalStatus | undefined;

/** Adressen und Schlüssel der lokal laufenden Supabase (`npm run db:start`). */
export function localSupabase(): LocalStatus {
  if (!cached) {
    const output = execFileSync('npx', ['supabase', 'status', '-o', 'json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const status = JSON.parse(output.slice(output.indexOf('{'))) as LocalStatus;
    if (!status.API_URL.startsWith('http://127.0.0.1:')) {
      throw new Error(`Tests laufen nur gegen die lokale Supabase, nicht gegen ${status.API_URL}`);
    }
    cached = status;
  }
  return cached;
}

const noStorage = { auth: { persistSession: false, autoRefreshToken: false } };

/** Ein Zugang wie der der App, ohne Anmeldung. */
export function anonymousClient(): SupabaseClient {
  return createClient(localSupabase().API_URL, localSupabase().PUBLISHABLE_KEY, noStorage);
}

/** Verwaltungszugang, der alle Zugriffsregeln umgeht; nur zum Vorbereiten von Testdaten. */
export function adminClient(): SupabaseClient {
  return createClient(localSupabase().API_URL, localSupabase().SECRET_KEY, noStorage);
}

/** Erfundene, eindeutige Mail-Adresse, damit sich Tests nicht in die Quere kommen. */
export function uniqueEmail(name: string): string {
  return `${name}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.org`;
}

/** Legt ein Konto an, optional mit Anzeigenamen, und gibt seine Kennung zurück. */
export async function createAccount(email: string, displayName?: string): Promise<string> {
  const admin = adminClient();
  const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
  if (error) throw error;
  if (displayName !== undefined) {
    const { error: profileError } = await admin.from('profiles').insert({ id: data.user.id, display_name: displayName });
    if (profileError) throw profileError;
  }
  return data.user.id;
}

/** Meldet ein bestehendes Konto über die Datenbank-Schnittstelle an, wie es die App mit dem Code tut. */
export async function signedInClient(email: string): Promise<SupabaseClient> {
  const { data, error } = await adminClient().auth.admin.generateLink({ type: 'magiclink', email });
  if (error) throw error;
  const client = anonymousClient();
  const { error: verifyError } = await client.auth.verifyOtp({ email, token: data.properties.email_otp, type: 'email' });
  if (verifyError) throw verifyError;
  return client;
}

type MailSummary = { ID: string; Subject: string; Created: string };
type MailDetail = { Subject: string; HTML: string; Text: string };

/** Alle Mails im lokalen Test-Postfach an diese Adresse, die neueste zuerst. */
export async function mailsTo(email: string): Promise<MailSummary[]> {
  const query = encodeURIComponent(`to:"${email}"`);
  const response = await fetch(`${localSupabase().MAILPIT_URL}/api/v1/search?query=${query}`);
  const body = (await response.json()) as { messages: MailSummary[] };
  return body.messages;
}

/** Wartet auf die neueste Mail an diese Adresse und liefert Betreff, Text, Code und Link. */
export async function latestMail(email: string, atLeast = 1) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const mails = await mailsTo(email);
    if (mails.length >= atLeast && mails[0]) {
      const response = await fetch(`${localSupabase().MAILPIT_URL}/api/v1/message/${mails[0].ID}`);
      const mail = (await response.json()) as MailDetail;
      const code = /\b(\d{6})\b/.exec(mail.Text)?.[1];
      const link = /href="([^"]+)"/.exec(mail.HTML)?.[1]?.replaceAll('&amp;', '&');
      if (!code || !link) throw new Error(`Mail ohne Code oder Link: ${mail.Subject}`);
      return { subject: mail.Subject, text: mail.Text, code, link };
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`Keine Mail an ${email} angekommen`);
}

// --- Spiele (Issue #32). Die Tests setzen Start und Ende meist direkt in der Datenbank, damit sie auch Spiele mit halb
// gefülltem Brett starten können, was `start_game` (#6) zu Recht ablehnt, und das Ende in der Vergangenheit liegen kann.

/** Datum nach deutscher Zeit als `JJJJ-MM-TT`, `days` Tage von heute aus. */
export function berlinDate(days = 0): string {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date());
  const date = new Date(`${today}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/**
 * Startet ein Spiel ohne die Prüfungen von „Spiel starten“ (#6). Die Bretter verteilt die Datenbank dabei selbst, wie
 * beim echten Start; ohne eigene Anordnung bleibt jede Aufgabe auf ihrem Feld.
 */
export async function startGame(gameId: string): Promise<void> {
  const { error } = await adminClient().from('games').update({ started_at: new Date().toISOString() }).eq('id', gameId);
  if (error) throw error;
}

/**
 * Beendet ein Spiel über ein Enddatum von gestern, auch wenn es schon von Hand beendet war. Ein Enddatum in der Vergangenheit lehnt die Datenbank zu Recht ab;
 * deshalb hier direkt über Postgres mit abgeschalteten Prüfungen (nur lokal). Mit gestern läuft bis 12:00 Uhr noch die
 * Nachfrist (#7); wer den Endstand prüft, nimmt `daysAgo` 2, damit das Ergebnis nicht von der Uhrzeit abhängt.
 */
export async function endGame(gameId: string, daysAgo = 1): Promise<void> {
  const client = new pg.Client({ connectionString: localSupabase().DB_URL });
  await client.connect();
  try {
    await client.query('begin');
    await client.query('set local session_replication_role = replica');
    await client.query('update public.games set started_at = coalesce(started_at, now()), ends_on = $2, ended_at = null where id = $1', [
      gameId,
      berlinDate(-daysAgo),
    ]);
    await client.query('commit');
  } finally {
    await client.end();
  }
}

/**
 * Führt das nächtliche Löschen (#43) aus wie auf GitHub, nur gegen die lokale Supabase; `env` ersetzt einzelne Angaben,
 * etwa um einen Ausfall nachzustellen.
 */
export function deleteExpired(env: Record<string, string> = {}): { exitCode: number | null; output: string } {
  const { API_URL, DB_URL, PUBLISHABLE_KEY } = localSupabase();
  const result = spawnSync(process.execPath, ['scripts/delete-expired.ts'], {
    encoding: 'utf8',
    env: { ...process.env, SUPABASE_DB_URL: DB_URL, VITE_SUPABASE_URL: API_URL, VITE_SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE_KEY, ...env },
  });
  return { exitCode: result.status, output: result.stdout + result.stderr };
}

/** Nimmt jemanden direkt als Mitspieler auf, ohne den Weg über Einladung und „Beitreten“ (#36). */
export async function addPlayer(gameId: string, userId: string): Promise<void> {
  const { error } = await adminClient().from('players').insert({ game_id: gameId, user_id: userId });
  if (error) throw error;
}

/** Legt als Verwaltung ein Spiel für `creatorId` an, als hätte er es in der App angelegt. */
export async function createGameFor(creatorId: string, fields: Record<string, unknown> = {}): Promise<string> {
  const { data, error } = await adminClient()
    .from('games')
    .insert({ creator_id: creatorId, title: 'Skiurlaub 2027', size: 5, ...fields })
    .select('id')
    .single();
  if (error) throw error;
  return (data as { id: string }).id;
}

// --- Aufgaben (Issue #33).

/** Eine Aufgabe, wie sie in der Datenbank steht; ohne Feld (`row_index` leer) „Nicht mehr auf dem Brett“. */
export type TaskRow = {
  row_index: number | null;
  column_index: number | null;
  text: string;
  keyword?: string | null;
  proof_types?: string[];
};

/** Trägt als Verwaltung Aufgaben in ein Spiel ein, als hätte der Ersteller sie in der App eingetragen. */
export async function addTasks(gameId: string, tasks: TaskRow[]): Promise<void> {
  const rows = tasks.map((task) => ({ proof_types: ['none'], ...task, game_id: gameId }));
  const { error } = await adminClient().from('tasks').insert(rows);
  if (error) throw error;
}

/** Ein ganzes Brett der Größe `size`, Feld für Feld „Aufgabe 1“, „Aufgabe 2“ …, ohne das Freifeld. */
export function fullBoard(size: number, { freeCell = false, keyword = true } = {}): TaskRow[] {
  const tasks: TaskRow[] = [];
  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column < size; column += 1) {
      const middle = Math.floor(size / 2);
      if (freeCell && row === middle && column === middle) continue;
      const number = row * size + column + 1;
      tasks.push({ row_index: row, column_index: column, text: `Aufgabe ${number}`, keyword: keyword ? `Wort ${number}` : null });
    }
  }
  return tasks;
}

// --- Zwei Geräte gleichzeitig (Issues #6 und #58).

/**
 * Eine eigene Verbindung zur Datenbank als `userId`, wie über die Schnittstelle, mit offener Transaktion. So lässt sich
 * ein Schritt anhalten, bevor er abgeschlossen ist, um zwei Geräte genau gleichzeitig zu prüfen (unabhängige Prüfung).
 */
export async function sessionAs(userId: string): Promise<pg.Client> {
  const client = new pg.Client({ connectionString: localSupabase().DB_URL });
  await client.connect();
  await client.query('begin');
  await client.query('set local role authenticated');
  await client.query("select set_config('request.jwt.claims', $1, true)", [
    JSON.stringify({ sub: userId, role: 'authenticated' }),
  ]);
  return client;
}

async function waitsForLock(pid: number): Promise<boolean> {
  const client = new pg.Client({ connectionString: localSupabase().DB_URL });
  await client.connect();
  try {
    const { rows } = await client.query("select wait_event_type = 'Lock' as waiting from pg_stat_activity where pid = $1", [pid]);
    return Boolean((rows[0] as { waiting: boolean | null } | undefined)?.waiting);
  } finally {
    await client.end();
  }
}

/** Wartet, bis die Verbindung auf eine Sperre der anderen wartet; erst dann ist der Zusammenstoß sicher hergestellt. */
export async function untilWaiting(client: pg.Client): Promise<void> {
  const pid = (client as unknown as { processID: number }).processID;
  for (let tries = 0; tries < 100; tries += 1) {
    if (await waitsForLock(pid)) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('Die zweite Verbindung wartet nicht auf die erste.');
}

/**
 * Wartet, bis `expected()` andere Verbindungen auf eine Sperre von `holder` warten, direkt oder hintereinander in
 * der Schlange.
 * Für Anfragen über die Schnittstelle, deren Verbindung der Test nicht kennt; eine feste Pause verfehlte unter Last ihren
 * Zweck, ohne dass es auffiele (Issue #140, F5).
 */
export async function untilBlocked(holder: pg.Client, expected = () => 1): Promise<void> {
  const pid = (holder as unknown as { processID: number }).processID;
  // Eine eigene Verbindung: In der offenen Transaktion von `holder` zeigte `pg_stat_activity` immer denselben Stand.
  const client = new pg.Client({ connectionString: localSupabase().DB_URL });
  await client.connect();
  try {
    for (let tries = 0; tries < 60; tries += 1) {
      const { rows } = await client.query(
        `with recursive waiting as (
          select pid from pg_stat_activity where $1 = any (pg_blocking_pids(pid))
          union
          select other.pid from pg_stat_activity other join waiting on waiting.pid = any (pg_blocking_pids(other.pid))
        ) select count(*)::int as count from waiting`,
        [pid],
      );
      if ((rows[0] as { count: number }).count >= expected()) return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  } finally {
    await client.end();
  }
  throw new Error('Auf die Sperre warten nicht genug Anfragen.');
}

/** Führt `sql` aus und liefert den Fehler statt ihn zu werfen; danach ist die Transaktion beendet. */
export async function finish(client: pg.Client, sql: string, values: unknown[] = []): Promise<string | null> {
  try {
    await client.query(sql, values);
    await client.query('commit');
    return null;
  } catch (error) {
    await client.query('rollback');
    return (error as Error).message;
  } finally {
    await client.end();
  }
}
