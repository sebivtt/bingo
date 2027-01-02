// Probelauf (Issue #23, Szenarien S2, G2, G6): Eine Sicherung aus der lokalen Datenbank, nur mit erfundenen Konten, kommt in
// eine eigene, leere Datenbank auf demselben Rechner; danach meldet sich Anna dort an und sieht dieselben Spiele.
// Startet dafür eine zweite Supabase (tests/support/empty-supabase.ts), das dauert je nach Rechner bis zu ein paar Minuten.
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { connect, createServer, type AddressInfo, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { backupFile, type Backup } from '../support/backup';
import { startEmptySupabase, type EmptySupabase } from '../support/empty-supabase';
import {
  addPlayer,
  addTasks,
  anonymousClient,
  createAccount,
  createGameFor,
  fullBoard,
  localSupabase,
  signedInClient,
  startGame,
  uniqueEmail,
} from '../support/local-supabase';
import { runSql } from '../support/sign-in';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 600_000 });

const folder = mkdtempSync(join(tmpdir(), 'bingo-sicherung-'));
const file = join(folder, 'sicherung.json.gz');
let backup: Backup;
let empty: EmptySupabase;
let target: pg.Client;
let anna: { id: string; email: string; before: unknown; session: { access_token: string; refresh_token: string } };
let gameId: string;

/** Was Anna in der App von ihren Spielen sieht: Spiele, Mitspieler, ihr Brett mit Haken, Rangliste und Verlauf. */
async function whatSheSees(client: SupabaseClient, userId: string) {
  const answers = await Promise.all([
    client.from('games').select('*').order('id'),
    client.from('players').select('*').order('user_id'),
    client.from('tasks').select('*').order('id'),
    client.from('board_cells').select('*').eq('user_id', userId).order('task_id'),
    client.rpc('leaderboard', { game: gameId }),
    client.rpc('game_feed', { game: gameId }),
  ]);
  for (const { error } of answers) expect(error).toBeNull();
  return answers.map(({ data }) => data as unknown[]);
}

const clientFor = (secret = false) =>
  createClient(empty.API_URL, secret ? empty.SECRET_KEY : empty.PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

/** Fordert wie die App einen Code an und meldet sich damit in der zurückgespielten Datenbank an. */
async function signInThere(email: string) {
  const { data, error } = await clientFor(true).auth.admin.generateLink({ type: 'magiclink', email });
  if (error) throw error;
  const client = clientFor();
  const result = await client.auth.verifyOtp({ email, token: data.properties.email_otp, type: 'email' });
  expect(result.error).toBeNull();
  return { client, userId: result.data.user!.id };
}

/** Führt das Zurückspielen aus wie Sebastian im Terminal. */
function restore(args: string[], databaseUrl = empty.DB_URL) {
  const result = spawnSync(process.execPath, ['scripts/restore-backup.ts', ...args], { encoding: 'utf8', env: { ...process.env, SUPABASE_DB_URL: databaseUrl } });
  return { exitCode: result.status, output: result.stdout + result.stderr };
}

/** Startet dasselbe, ohne darauf zu warten; `env` ergänzt die Umgebung. */
function startRestore(args: string[], databaseUrl: string, env: Record<string, string> = {}) {
  const child = spawn(process.execPath, ['scripts/restore-backup.ts', ...args], { env: { ...process.env, ...env, SUPABASE_DB_URL: databaseUrl } });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk: Buffer) => (output += chunk.toString()));
  return once(child, 'close').then(([exitCode]) => ({ exitCode: exitCode as number, output }));
}

/** Eine Zwischenstelle vor der Datenbank; `onData` bekommt alles, was das Programm schickt. */
async function startRelay(onData: (chunk: Buffer, phone: Socket, database: Socket) => void) {
  const relay = createServer((phone) => {
    const database = connect(Number(new URL(empty.DB_URL).port), '127.0.0.1');
    for (const socket of [phone, database]) socket.on('error', () => undefined);
    database.pipe(phone);
    phone.on('data', (chunk: Buffer) => onData(chunk, phone, database));
  });
  relay.listen(0, '127.0.0.1');
  await once(relay, 'listening');
  const url = new URL(empty.DB_URL);
  url.port = String((relay.address() as AddressInfo).port);
  return { url: url.href, close: () => relay.close() };
}

/** Dasselbe wie `restore`, aber die Verbindung zur Datenbank reißt ab, sobald `command` dort angekommen ist. */
async function restoreCutAt(command: string, args: string[]) {
  const relay = await startRelay((chunk, phone, database) => {
    const last = chunk.includes(command);
    if (last) database.unpipe(phone);
    database.write(chunk);
    // Die Datenbank führt den Befehl noch aus, nur die Antwort kommt nicht mehr an.
    if (last) phone.destroy();
    if (last) setTimeout(() => database.destroy(), 500);
  });
  const run = await startRestore(args, relay.url);
  relay.close();
  await new Promise((resolve) => setTimeout(resolve, 1000));
  return run;
}

/** Zehnmal so schnell wie im Ernstfall; die echten Zeiten prüft tests/unit/sicherung-verstummt.test.ts. */
const TIME_LAPSE = { RESTORE_TIME_LAPSE: '10' };

/**
 * Dasselbe, aber ab `command` kommt in keiner Richtung mehr etwas an, und niemand meldet einen Abriss, wie bei einem
 * ausgefallenen WLAN. Auch neue Verbindungen bleiben stumm, außer mit `onlyThisOne`. Die Datenbank hält ihre Seite für offen.
 */
async function restoreSilentFrom(command: string, args: string[], { onlyThisOne = false } = {}) {
  const databases: Socket[] = [];
  const muted = new Set<Socket>();
  let silent = false;
  const relay = await startRelay((chunk, _phone, database) => {
    if (silent && (!onlyThisOne || muted.has(database))) return;
    databases.push(database);
    database.write(chunk);
    if (silent || !chunk.includes(command)) return;
    silent = true;
    muted.add(database);
    for (const socket of onlyThisOne ? muted : databases) socket.unpipe();
  });
  const run = await startRestore(args, relay.url, TIME_LAPSE);
  return { ...run, hangUp: () => (databases.forEach((socket) => socket.destroy()), relay.close()) };
}

/** Eine veränderte Fassung der Sicherung als Datei. */
function variant(name: string, change: Partial<Backup>) {
  const path = join(folder, name);
  writeFileSync(path, gzipSync(JSON.stringify({ ...backup, ...change })));
  return path;
}

/** Eine Sicherung mit so vielen Konten, dass sie beim Abriss noch nicht ganz verschickt ist (#164). */
function largeBackup() {
  const more = Array.from({ length: 10_000 }, (_, index) => ({ id: randomUUID(), email: `viele-${index}@example.org`, confirmed: true }));
  const accounts = [...backup.accounts, ...more];
  return { path: variant('gross.json.gz', { accounts }), accounts: accounts.length };
}

const counts = async () =>
  (await target.query('select (select count(*)::int from auth.users) as accounts, (select count(*)::int from public.games) as games')).rows[0] as { accounts: number; games: number };

/** Was sonst fehlte: ein Foto, eine offene Anfrage, jemand Entferntes und eine verschickte Erinnerung. */
async function addRareRows(annaId: string, tomId: string) {
  const cell = (row: number) => `select b.game_id, b.user_id, b.task_id from public.board_cells b where b.game_id = $1 and b.user_id = $2 and b.row_index = ${row} order by b.column_index limit 1`;
  const add = (sql: string, values: unknown[]) => runSql(sql, values, { skipTriggers: true });
  await add(`insert into public.evidence (game_id, user_id, task_id, path)
    select c.game_id, c.user_id, c.task_id, concat_ws('/', c.game_id, c.user_id, c.task_id, gen_random_uuid()) || '.jpg' from (${cell(0)}) c`, [gameId, annaId]);
  await add(`insert into public.confirmation_requests (id, game_id, user_id, task_id, witness_id, requested_at, arrived_at, status)
    select gen_random_uuid(), c.game_id, c.user_id, c.task_id, $3, now(), now(), 'open' from (${cell(1)}) c`, [gameId, annaId, tomId]);
  await add('insert into public.removed_players (game_id, user_id) values ($1, $2)', [gameId, await createAccount(uniqueEmail('ben'), 'Ben')]);
  await add("insert into public.reminder_mails (game_id, user_id, kind) values ($1, $2, 'ended')", [gameId, annaId]);
  await add('insert into public.notification_settings (game_id, user_id, on_start) values ($1, $2, false)', [gameId, annaId]);
  // Annas erste Reihe hat die Datenbank schon selbst vermerkt (#118); Tom kommt für die zweite Art von Zeile dazu.
  await add('insert into public.announced_bingos (game_id, user_id, is_winner) values ($1, $2, false)', [gameId, tomId]);
}

beforeAll(async () => {
  const [annaEmail, tomEmail] = [uniqueEmail('anna'), uniqueEmail('tom')];
  const tomId = await createAccount(tomEmail, 'Tom');
  const annaId = await createAccount(annaEmail, 'Anna');
  gameId = await createGameFor(tomId, { size: 3, title: 'Skiurlaub 2027' });
  await addTasks(gameId, fullBoard(3));
  await addPlayer(gameId, annaId);
  await startGame(gameId);
  const client = await signedInClient(annaEmail);
  const { data: tasks } = await client.from('board_cells').select('task_id').eq('user_id', annaId).eq('row_index', 0);
  for (const { task_id } of tasks as { task_id: string }[]) {
    const { error } = await client.rpc('check_cell', { task: task_id });
    if (error) throw error;
  }
  await addRareRows(annaId, tomId);
  const { data } = await client.auth.getSession();
  anna = { id: annaId, email: annaEmail, before: await whatSheSees(client, annaId), session: data.session! };
  const made = await backupFile();
  backup = made.backup;
  writeFileSync(file, made.file);
  empty = await startEmptySupabase();
  target = new pg.Client({ connectionString: empty.DB_URL });
  await target.connect();
});
afterAll(async () => {
  await target?.end();
  await empty?.stop();
  rmSync(folder, { recursive: true, force: true });
});

describe('abgelehnt, ohne etwas zu ändern', () => {
  it('G2 eine halbe, eine fremde oder gar keine Datei', async () => {
    const half = join(folder, 'halb.json.gz');
    writeFileSync(half, gzipSync(JSON.stringify(backup)).subarray(0, 500));
    for (const args of [[half], [variant('fremd.json.gz', { format: 99 })], [join(folder, 'fehlt.json.gz')], []]) expect(restore(args).exitCode).toBe(1);
    expect(await counts()).toEqual({ accounts: 0, games: 0 });
  });

  it('eine Sicherung aus einem echten Projekt kommt nicht in eine andere Datenbank', async () => {
    const run = restore([variant('echt.json.gz', { project: 'echteechteechteechte' })]);
    expect(run.exitCode).toBe(1);
    expect(run.output).toContain('gehört nicht');
    expect(await counts()).toEqual({ accounts: 0, games: 0 });
  });

  it('eine Sicherung, die neuer ist als der Stand der Datenbank', async () => {
    expect(restore([variant('neuer.json.gz', { migration: '29990101000000' })]).exitCode).toBe(1);
    expect(await counts()).toEqual({ accounts: 0, games: 0 });
  });

  it('bei einer unlesbaren Adresse oder einem falschen Passwort, und sagt, woran es liegt (Prüfung, Befund 3)', () => {
    const real = variant('echt2.json.gz', { project: 'echteechteechteechte' });
    const special = restore([real], 'postgresql://postgres.echteechteechteechte:a#b/c@aws-0-eu-central-1.pooler.supabase.com:5432/postgres');
    expect(special.exitCode).toBe(1);
    expect(special.output).toContain('Adresse');
    expect(special.output).not.toContain('gehört nicht');
    const password = restore([file], empty.DB_URL.replace(':postgres@', ':falsch@'));
    expect(password.exitCode).toBe(1);
    expect(password.output).toContain('Passwort');
  });

  it('reißt die Verbindung mittendrin ab, ist nichts geändert, und das steht verständlich da (Prüfung, Befund 1)', async () => {
    const run = await restoreCutAt('insert into auth.identities', [file]);
    expect(run.exitCode).toBe(1);
    expect(run.output).toContain('nichts geändert. Die Verbindung');
    expect(run.output).not.toContain('Unhandled');
    expect(await counts()).toEqual({ accounts: 0, games: 0 });
  });

  it('G156, V95 (#164) auch bei einer großen Sicherung heißt ein Abriss mittendrin Abriss, und kein Teil davon bleibt', async () => {
    const run = await restoreCutAt('insert into auth.identities', [largeBackup().path]);
    expect(run.exitCode).toBe(1);
    expect(run.output).toBe('Nicht zurückgespielt, an der Datenbank ist nichts geändert. Die Verbindung zur Datenbank riss ab.\n');
    expect(await counts()).toEqual({ accounts: 0, games: 0 });
  });

  it('G156 (#164) dasselbe, wenn die Verbindung gleich beim ersten Befehl abreißt', async () => {
    const run = await restoreCutAt('begin', [file]);
    expect(run.output).toContain('nichts geändert. Die Verbindung zur Datenbank riss ab.');
    expect(await counts()).toEqual({ accounts: 0, games: 0 });
  });

  it('G157 (#164) kommt die Verbindung gar nicht erst zustande, steht das da', async () => {
    const url = new URL(empty.DB_URL);
    url.port = '1';
    const off = restore([file], url.href);
    expect(off.exitCode).toBe(1);
    expect(off.output).toContain('nichts geändert. Keine Verbindung zur Datenbank (ECONNREFUSED).');
    // Auch wenn die Gegenseite zwar abnimmt, aber noch vor der Anmeldung auflegt: Da stand die Verbindung noch nie.
    const hungUp = await restoreCutAt('client_encoding', [file]);
    expect(hungUp.exitCode).toBe(1);
    expect(hungUp.output).toContain('nichts geändert. Keine Verbindung zur Datenbank (');
  });

  it('G174, V101 (#180) verstummt die Verbindung mittendrin, endet das Programm mit Auskunft, und nichts bleibt zurück', async () => {
    const run = await restoreSilentFrom('insert into auth.identities', [file]);
    expect(run.exitCode).toBe(1);
    expect(run.output).toBe('Nicht zurückgespielt, an der Datenbank ist nichts geändert. Die Verbindung zur Datenbank riss ab.\n');
    expect(await counts()).toEqual({ accounts: 0, games: 0 });
    // Die Datenbank weiß noch nichts vom Abbruch. Hielte sie die Tabellen weiter gesperrt, hinge auch der nächste Versuch.
    await vi.waitFor(async () => {
      const { rows } = await target.query("select pid from pg_stat_activity where state like 'idle in transaction%'");
      expect(rows).toEqual([]);
    }, 20_000);
    run.hangUp();
    expect(await counts()).toEqual({ accounts: 0, games: 0 });
  });

  it('G174 (#180) ist nur die eigentliche Verbindung tot, während neue durchkommen, endet es ebenso (Prüfung, Befund 1)', async () => {
    const run = await restoreSilentFrom('insert into auth.identities', [file], { onlyThisOne: true });
    run.hangUp();
    expect(run.exitCode).toBe(1);
    expect(run.output).toBe('Nicht zurückgespielt, an der Datenbank ist nichts geändert. Die Verbindung zur Datenbank riss ab.\n');
  });

  it('G174 (#180) verstummt sie mitten im Hochladen, hängt auch der nächste Versuch nicht ohne Meldung (Prüfung, Befund 2)', async () => {
    const large = largeBackup().path;
    const run = await restoreSilentFrom('insert into auth.users', [large], { onlyThisOne: true });
    expect(run.output).toBe('Nicht zurückgespielt, an der Datenbank ist nichts geändert. Die Verbindung zur Datenbank riss ab.\n');
    // Hier hält die Zwischenstelle die Sperre des ersten Versuchs fest; im Ernstfall merkt die Datenbank den Abriss vorher.
    const next = await startRestore([large], empty.DB_URL, TIME_LAPSE);
    run.hangUp();
    expect(next.exitCode).toBe(1);
    expect(next.output).toContain('Ein früherer Versuch ist dort noch nicht beendet. In ein paar Minuten noch einmal versuchen.');
    await vi.waitFor(async () => expect((await target.query("select pid from pg_stat_activity where wait_event = 'ClientRead' and query like 'insert into auth.users%' and state = 'active'")).rows).toEqual([]), 20_000);
    expect(await counts()).toEqual({ accounts: 0, games: 0 });
  });

  it('G176 (#180) nimmt die Datenbank die Verbindung an, antwortet aber nie, steht das da', async () => {
    const run = await restoreSilentFrom('client_encoding', [file]);
    run.hangUp();
    expect(run.exitCode).toBe(1);
    expect(run.output).toBe('Nicht zurückgespielt, an der Datenbank ist nichts geändert. Keine Verbindung zur Datenbank (keine Antwort).\n');
  });

  it('scheitert ein Teil, bleibt die Datenbank ganz, wie sie war', async () => {
    const orphan = { ...backup.tables.players![0], user_id: '00000000-0000-4000-8000-000000000000' };
    const broken = variant('kaputt.json.gz', { tables: { ...backup.tables, players: [...backup.tables.players!, orphan] } });
    const run = restore([broken]);
    expect(run.exitCode).toBe(1);
    expect(run.output).toContain('nichts geändert');
    expect(await counts()).toEqual({ accounts: 0, games: 0 });
  });
});

describe('zurückgespielt', () => {
  it('S2 Anna meldet sich mit derselben Adresse an und sieht ihre Spiele, ihr Brett und ihre Haken wie vorher', async () => {
    const run = restore([file]);
    expect(run.output).toContain(`${backup.accounts.length} Konten`);
    expect(run.exitCode).toBe(0);
    expect(run.output).not.toMatch(/@|Skiurlaub|Anna/);
    const { client, userId } = await signInThere(anna.email);
    expect(userId).toBe(anna.id);
    const after = await whatSheSees(client, userId);
    expect(after).toEqual(anna.before);
    expect(after[3]!.filter((cell) => (cell as { checked_at: string | null }).checked_at)).toHaveLength(3);
  });

  it('jede Tabelle ist Zeile für Zeile dieselbe', async () => {
    const { rows } = await target.query<{ again: Backup }>("select public.create_backup('lokal') as again");
    const sorted = (entries: unknown[]) => entries.map((entry) => JSON.stringify(entry)).sort();
    expect(sorted(rows[0]!.again.accounts)).toEqual(sorted(backup.accounts));
    for (const [name, entries] of Object.entries(backup.tables)) {
      expect(entries.length, `${name} ist nicht leer`).toBeGreaterThan(0);
      expect(sorted(rows[0]!.again.tables[name]!), name).toEqual(sorted(entries));
    }
  });

  it('G6 bisherige Anmeldungen gelten nicht mehr', async () => {
    const { data } = await clientFor().auth.refreshSession({ refresh_token: anna.session.refresh_token });
    expect(data.session).toBeNull();
    // Gegenprobe: In der ursprünglichen Datenbank gilt sie noch.
    expect((await anonymousClient().auth.refreshSession({ refresh_token: anna.session.refresh_token })).data.session).not.toBeNull();
  });

  it('danach wird normal weitergespielt: neues Spiel, nächster Haken, neues Konto', async () => {
    const { client, userId } = await signInThere(anna.email);
    const { data: open } = await client.from('board_cells').select('task_id').eq('user_id', userId).eq('game_id', gameId).is('checked_at', null).limit(1);
    expect((await client.rpc('check_cell', { task: (open as { task_id: string }[])[0]!.task_id })).error).toBeNull();
    const { data, error } = await client.from('games').insert({ title: 'Nach dem Zurückspielen', size: 3 }).select('id').single();
    expect(error).toBeNull();
    const { rowCount } = await target.query('select 1 from public.players where game_id = $1 and user_id = $2', [(data as { id: string }).id, userId]);
    expect(rowCount, 'die Datenbank trägt den Ersteller wieder selbst als Mitspieler ein').toBe(1);
    expect((await clientFor(true).auth.admin.createUser({ email: uniqueEmail('neu'), email_confirm: true })).error).toBeNull();
  });
});

describe('eine Datenbank, in der schon etwas steht', () => {
  it('bleibt ohne ausdrückliches Ersetzen unverändert', async () => {
    const before = await counts();
    const run = restore([file]);
    expect(run.exitCode).toBe(1);
    expect(run.output).toContain('--ersetzen');
    // Damit vorher auffällt, wenn es die falsche Datei ist (Prüfung, Befund 4).
    expect(run.output).toContain(`${backup.accounts.length} Konten, ${backup.tables.games!.length} Spiele`);
    expect(run.output).toContain(`${before.accounts} Konten, ${before.games} Spiele`);
    expect(await counts()).toEqual(before);
  });

  it('G6 mit „--ersetzen“ gilt genau der Stand der Sicherung, und alle melden sich neu an', async () => {
    const { client } = await signInThere(anna.email);
    const refreshToken = (await client.auth.getSession()).data.session!.refresh_token;
    expect(restore([file, '--ersetzen']).exitCode).toBe(0);
    expect(await counts()).toEqual({ accounts: backup.accounts.length, games: backup.tables.games!.length });
    expect((await clientFor().auth.refreshSession({ refresh_token: refreshToken })).data.session).toBeNull();
    const again = await signInThere(anna.email);
    expect(await whatSheSees(again.client, again.userId)).toEqual(anna.before);
  });

  it('G71 (#118) eine Sicherung von vor den gemeldeten Bingos: Alte Bingos gelten als gemeldet (Prüfung zu #118, Befund M3)', async () => {
    const tables = Object.fromEntries(Object.entries(backup.tables).filter(([name]) => name !== 'announced_bingos'));
    expect(restore([variant('aelter.json.gz', { tables }), '--ersetzen']).exitCode).toBe(0);
    const { rows } = await target.query('select user_id, is_winner from public.announced_bingos where game_id = $1', [gameId]);
    expect(rows).toEqual([{ user_id: anna.id, is_winner: true }]);
  });

  it('auch mehr Spiele und Aufgaben, als sich neu anlegen ließen, kommen zurück (#57)', async () => {
    const [game, task] = [backup.tables.games!.find((row) => row.id === gameId)!, backup.tables.tasks!.find((row) => row.game_id === gameId)!];
    const games = Array.from({ length: 60 }, () => ({ ...game, id: randomUUID() }));
    const tasks = Array.from({ length: 210 }, () => ({ ...task, id: randomUUID(), row_index: null, column_index: null }));
    const tables = { ...backup.tables, games: [...backup.tables.games!, ...games], tasks: [...backup.tables.tasks!, ...tasks] };
    const run = restore([variant('viele.json.gz', { tables }), '--ersetzen']);
    expect(run.exitCode, run.output).toBe(0);
    const { rows } = await target.query('select count(*)::int as count from public.tasks where game_id = $1', [gameId]);
    expect(rows[0].count).toBeGreaterThan(210);
    expect((await counts()).games).toBe(tables.games.length);
  });

  it('S154, V95 (#164) eine große Sicherung kommt ganz zurück; reißt sie vorher mittendrin ab, bleibt alles, was da war', async () => {
    const before = await counts();
    const large = largeBackup();
    const cut = await restoreCutAt('insert into auth.identities', [large.path, '--ersetzen']);
    expect(cut.output).toContain('nichts geändert. Die Verbindung zur Datenbank riss ab.');
    expect(await counts()).toEqual(before);
    const run = restore([large.path, '--ersetzen']);
    expect(run.exitCode, run.output).toBe(0);
    expect(run.output).toMatch(new RegExp(`^Zurückgespielt: Stand vom .+, ${large.accounts} Konten, ${backup.tables.games!.length} Spiele\\.\n$`));
    expect(await counts()).toEqual({ accounts: large.accounts, games: backup.tables.games!.length });
  });

  it('reißt die Verbindung ganz am Ende ab, behauptet das Programm nicht, es sei nichts geändert (Prüfung, Befund 1)', async () => {
    // Wie das Programm selbst: `delete` braucht je Spiel eine Sperre, dafür reicht der Platz bei sehr vielen nicht (Issue #178).
    await target.query('truncate public.games cascade');
    const run = await restoreCutAt('commit', [file, '--ersetzen']);
    expect(run.exitCode).toBe(1);
    expect(run.output).toContain('Unklar');
    expect(run.output).not.toMatch(/nichts geändert|Unhandled/);
    expect((await counts()).games).toBe(backup.tables.games!.length);
  });

  it.each([false, true])('G175 (#180) verstummt die Verbindung beim Abschließen, heißt es „Unklar“ (nur sie allein: %s)', async (onlyThisOne) => {
    const run = await restoreSilentFrom('commit', [file, '--ersetzen'], { onlyThisOne });
    run.hangUp();
    expect(run.exitCode).toBe(1);
    expect(run.output).toContain('Unklar, ob zurückgespielt ist');
    expect(run.output).not.toContain('nichts geändert');
  });

  it('S165 (#180) dauert ein Schritt länger als die Grenze, und die Datenbank antwortet noch, klappt es wie bisher', async () => {
    const blocker = new pg.Client({ connectionString: empty.DB_URL });
    await blocker.connect();
    try {
      // Supabase begrenzt womöglich, wie lange ein Befehl dauern darf; hier kürzer als der lange Schritt (Prüfung, Befund 4).
      await target.query("alter role postgres set statement_timeout = '5s'");
      await blocker.query('begin');
      await blocker.query('lock table public.games');
      const run = startRestore([file, '--ersetzen'], empty.DB_URL, TIME_LAPSE);
      // Im Zeitraffer gälten 12 Sekunden ohne Antwort als Abriss.
      await new Promise((resolve) => setTimeout(resolve, 20_000));
      await blocker.query('rollback');
      expect(await run).toMatchObject({ exitCode: 0, output: expect.stringMatching(/^Zurückgespielt: /) as string });
    } finally {
      await target.query('alter role postgres reset statement_timeout');
      await blocker.end();
    }
  });

  it('scheitert das Ersetzen, bleibt alles, was da war', async () => {
    const before = await counts();
    const twice = variant('doppelt.json.gz', { accounts: [...backup.accounts, backup.accounts[0]!] });
    expect(restore([twice, '--ersetzen']).exitCode).toBe(1);
    expect(await counts()).toEqual(before);
    expect((await signInThere(anna.email)).userId).toBe(anna.id);
  });
});

it('der Handgriff auf dem Mac: `npm run db:backup` legt eine Sicherung ab, die sich zurückspielen lässt', async () => {
  const made = spawnSync(process.execPath, ['scripts/local-backup.ts', folder], { encoding: 'utf8', env: { ...process.env, SUPABASE_DB_URL: localSupabase().DB_URL } });
  expect(made.stderr + made.stdout).toContain('.json.gz');
  expect(made.status).toBe(0);
  const path = /\S+\.json\.gz/.exec(made.stdout)![0];
  expect(restore([path, '--ersetzen']).exitCode).toBe(0);
});
