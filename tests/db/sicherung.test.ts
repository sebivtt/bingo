// Was das Sicherungsprogramm sichert, wer es starten darf und wann eine Sicherung gilt (Issue #23, Szenarien V1, V5, G2, G4, G5;
// Issue #116, Szenarien S1, V3, G1).
// Läuft gegen die lokale Supabase (`npm run db:start`) mit dem echten Programm (supabase/functions/create-backup) und einem
// nachgestellten Cloudflare (tests/support/backup.ts). Anna, Tom und alle Adressen sind erfunden.
import type { SupabaseClient } from '@supabase/supabase-js';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { backupFile, createBackup, R2, unpack, type Backup } from '../support/backup';
import {
  addPlayer,
  addTasks,
  adminClient,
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

vi.setConfig({ testTimeout: 60_000, hookTimeout: 30_000 });

/** Tabellen, die bewusst fehlen. Eine neue Tabelle gehört in `create_backup` oder mit Grund hierher. */
const LEFT_OUT: Record<string, string> = {
  invite_attempts: 'Fehlversuche mit Codes, zählen nur ein paar Minuten',
  job_runs: 'wann die Programme zuletzt liefen, gilt nur für die laufende Datenbank',
  last_visits: 'letzter Besuch, dient nur „Neu seit deinem letzten Besuch“ und gehört nicht zum Spielstand',
  notifications: 'Mitteilungen, die gerade hinausgehen, höchstens eine Stunde alt',
  push_devices: 'Zustelladressen der Handys, hängen an der Anmeldung; nach dem Zurückspielen melden sich alle neu an',
};

const db = new pg.Client({ connectionString: localSupabase().DB_URL });
let anna: { id: string; email: string; client: SupabaseClient };
let tom: { id: string; email: string };
let gameId: string;

beforeAll(async () => {
  await db.connect();
  const [annaEmail, tomEmail] = [uniqueEmail('anna'), uniqueEmail('tom')];
  tom = { email: tomEmail, id: await createAccount(tomEmail, 'Tom') };
  anna = { email: annaEmail, id: await createAccount(annaEmail, 'Anna'), client: await signedInClient(annaEmail) };
  gameId = await createGameFor(tom.id, { size: 3, title: 'Skiurlaub der Sicherung' });
  await addTasks(gameId, fullBoard(3));
  await addPlayer(gameId, anna.id);
  await startGame(gameId);
});
afterAll(() => db.end());

const ofGame = (backup: Backup, table: string) => backup.tables[table]!.filter((row) => (row.game_id ?? row.id) === gameId);
const lastRun = async () => (await anonymousClient().rpc('last_run', { job_name: 'backup' })).data as { ran_at: string; ok: boolean }[];
const tableNames = async () =>
  (await db.query<{ name: string }>("select relname as name from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p')")).rows.map((row) => row.name);

describe('was in der Sicherung steht', () => {
  it('Konten mit Mail-Adresse und Spielstände, alles in einer Datei', async () => {
    const { backup } = await backupFile();
    expect(backup).toMatchObject({ format: 1, project: 'lokal' });
    expect(Date.now() - Date.parse(backup.created_at)).toBeLessThan(60_000);
    expect(backup.accounts.find((account) => account.id === anna.id)).toEqual({ id: anna.id, email: anna.email, confirmed: true });
    expect(ofGame(backup, 'games')).toMatchObject([{ title: 'Skiurlaub der Sicherung', creator_id: tom.id }]);
    expect(ofGame(backup, 'players')).toHaveLength(2);
    expect(ofGame(backup, 'tasks')).toHaveLength(9);
    expect(ofGame(backup, 'board_cells')).toHaveLength(18);
    expect(ofGame(backup, 'game_invites')).toHaveLength(1);
  });

  it('nennt den Stand der Datenbank, zu dem sie passt', async () => {
    const { rows } = await db.query<{ version: string }>('select max(version) as version from supabase_migrations.schema_migrations');
    expect((await backupFile()).backup.migration).toBe(rows[0]!.version);
  });

  it('eine Datenbank ohne Spiele ergibt leere Listen, keine Lücken', async () => {
    await db.query('begin');
    try {
      await db.query('truncate public.profiles, public.games cascade');
      const { rows } = await db.query<{ backup: Backup }>("select public.create_backup('lokal') as backup");
      expect(new Set(Object.values(rows[0]!.backup.tables).map((entries) => JSON.stringify(entries)))).toEqual(new Set(['[]']));
    } finally {
      await db.query('rollback');
    }
  });

  it('V5 keine IP-Adresse, kein Browser, keine laufende Anmeldung und kein Code', async () => {
    // Anna ist angemeldet und hat dazu noch einen offenen Code.
    await runSql("update auth.sessions set ip = '203.0.113.77', user_agent = 'Erfundener Browser' where user_id = $1", [anna.id]);
    const { data } = await adminClient().auth.admin.generateLink({ type: 'magiclink', email: anna.email });
    const session = (await anna.client.auth.getSession()).data.session!;
    const { rows } = await db.query<{ value: string | null }>(
      `select s.id::text as value from auth.sessions s where s.user_id = $1
       union all select t.token from auth.refresh_tokens t where t.user_id = $1::text
       union all select t.token_hash from auth.one_time_tokens t where t.user_id = $1
       union all select u.recovery_token from auth.users u where u.id = $1`,
      [anna.id],
    );
    const secrets = [...rows.map((row) => row.value), session.access_token, session.refresh_token, data.properties!.hashed_token, '203.0.113.77', 'Erfundener Browser'].filter((value) => value);
    expect(secrets.length).toBeGreaterThanOrEqual(8);
    const { backup } = await backupFile();
    const text = JSON.stringify(backup);
    expect(text).toContain(anna.email);
    for (const secret of secrets) expect(text).not.toContain(secret);
    // Auch nichts, woran dieser Test nicht denkt: je Konto genau diese drei Angaben, sonst nur eigene Tabellen.
    expect(Object.keys(backup).sort()).toEqual(['accounts', 'created_at', 'format', 'migration', 'project', 'tables']);
    for (const account of backup.accounts) expect(Object.keys(account).sort()).toEqual(['confirmed', 'email', 'id']);
  });

  it('G5 jede Tabelle ist gesichert oder ausdrücklich ausgenommen', async () => {
    const saved = Object.keys((await backupFile()).backup.tables);
    expect([...saved, ...Object.keys(LEFT_OUT)].sort()).toEqual((await tableNames()).sort());
    // Gegenprobe: Eine neue Tabelle fiele auf.
    await db.query('begin');
    try {
      await db.query('create table public.backup_probe (id int)');
      expect(await tableNames()).toContain('backup_probe');
    } finally {
      await db.query('rollback');
    }
    expect(saved).not.toContain('backup_probe');
  });

  it('G4 hakt jemand während der Sicherung ab, zeigt sie überall den Stand davor, danach überall den neuen', async () => {
    const other = new pg.Client({ connectionString: localSupabase().DB_URL });
    await other.connect();
    const state = (backup: Backup) => ({
      name: backup.tables.profiles!.find((row) => row.id === anna.id)!.display_name,
      checked: ofGame(backup, 'board_cells').some((cell) => cell.user_id === anna.id && cell.checked_at),
    });
    try {
      // Die Sperre auf den Aufgaben hält die Sicherung mittendrin an: Namen stehen in ihr davor, Haken danach.
      await other.query('begin');
      await other.query('lock table public.tasks in access exclusive mode');
      const running = backupFile();
      await vi.waitFor(async () => {
        const { rowCount } = await db.query("select 1 from pg_locks where relation = 'public.tasks'::regclass and not granted");
        expect(rowCount).toBeGreaterThan(0);
      }, 5000);
      await other.query("update public.profiles set display_name = 'Anna neu' where id = $1", [anna.id]);
      await other.query('update public.board_cells set checked_at = now(), arrived_at = now() where game_id = $1 and user_id = $2 and row_index = 0 and column_index = 0', [gameId, anna.id]);
      await other.query('commit');
      expect(state((await running).backup)).toEqual({ name: 'Anna', checked: false });
    } finally {
      await other.end();
    }
    expect(state((await backupFile()).backup)).toEqual({ name: 'Anna neu', checked: true });
  });
});

describe('wer sichern darf', () => {
  it('V1 ohne das eigene Geheimnis startet niemand das Programm, auch nicht mit einem Schlüssel der App oder angemeldet', async () => {
    await createBackup();
    const before = await lastRun();
    const token = (await anna.client.auth.getSession()).data.session!.access_token;
    for (const secret of [null, '', 'falsch', localSupabase().PUBLISHABLE_KEY, localSupabase().SECRET_KEY, token]) {
      const run = await createBackup({ secret });
      expect(run.status).toBe(401);
      expect(run.files.size).toBe(0);
      expect(run.output).toBe('');
    }
    // Ist gar keins eingerichtet, kommt auch niemand mit einem leeren hinein.
    expect((await createBackup({ secret: '', env: { BACKUP_SECRET: '' } })).status).toBe(401);
    expect(await lastRun()).toEqual(before);
  });

  it('V1 niemand bekommt die Sicherung über die Schnittstelle, weder ohne Anmeldung noch als Spieler', async () => {
    for (const client of [anonymousClient(), anna.client]) {
      const { data, error } = await client.rpc('create_backup', { project: 'lokal' });
      expect(error?.code).toBe('42501');
      expect(data).toBeNull();
    }
  });
});

describe('wo die Sicherung liegt', () => {
  it('S1 bei Cloudflare, immer über die Adresse für Speicher in der EU', async () => {
    const run = await createBackup();
    expect(run.status).toBe(200);
    expect(run.requests.map((request) => request.method)).toEqual(['PUT', 'GET']);
    for (const request of run.requests) expect(request.url.startsWith(`${R2.store}bingo-`)).toBe(true);
  });

  it('V3 ohne gültigen Zugang nimmt Cloudflare nichts an, und die Sicherung gilt als gescheitert', async () => {
    const wrong: Record<string, string>[] = [{ R2_SECRET_ACCESS_KEY: 'falsch' }, { R2_ACCESS_KEY_ID: 'falsch' }];
    for (const env of wrong) {
      const run = await createBackup({ env });
      expect(run.status).toBe(500);
      expect(run.output).toContain('403');
      expect(run.files.size).toBe(0);
    }
  });

  it('ein mitkopierter Zeilenumbruch in den Angaben stört nicht', async () => {
    const env = { R2_ACCOUNT_ID: `${R2.account}\n`, R2_ACCESS_KEY_ID: `${R2.keyId}\n`, R2_SECRET_ACCESS_KEY: ` ${R2.secret}\n` };
    expect((await createBackup({ env })).status).toBe(200);
  });

  it('eine falsche Angabe zum Konto oder Speicher führt nie zu einer anderen Adresse', async () => {
    const wrong: Record<string, string>[] = [{ R2_ACCOUNT_ID: 'example.org/' }, { R2_ACCOUNT_ID: `${R2.account}.us` }, { R2_BUCKET: '../anderer' }, { R2_BUCKET: 'a/b' }];
    for (const env of wrong) {
      const run = await createBackup({ env });
      expect(run.status).toBe(500);
      expect(run.requests).toEqual([]);
    }
  });

  it('außerhalb von Frankfurt sichert das Programm nichts', async () => {
    const elsewhere = await createBackup({ env: { SB_REGION: 'us-east-1' } });
    expect(elsewhere.status).toBe(500);
    expect(elsewhere.output).toContain('Frankfurt');
    expect(elsewhere.requests).toEqual([]);
    expect((await createBackup({ env: { SB_REGION: 'eu-central-1' } })).status).toBe(200);
  });

  it('G1 ist Cloudflare nicht zu erreichen, gilt die Nacht als gescheitert, und ältere Sicherungen bleiben', async () => {
    const { files } = await createBackup();
    const [[address, older]] = [...files] as [[string, Buffer]];
    const run = await createBackup({ files, unreachable: true });
    expect(run.status).toBe(500);
    expect((await lastRun())[0]!.ok).toBe(false);
    expect([...files]).toEqual([[address, older]]);
  });
});

describe('wann eine Sicherung gilt', () => {
  it('erst wenn sie abgelegt, wieder gelesen und geprüft ist', async () => {
    const run = await createBackup();
    expect(run.status).toBe(200);
    expect([...run.files.keys()]).toEqual([expect.stringMatching(/\/bingo-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\dZ\.json\.gz$/)]);
    expect((await lastRun())[0]!.ok).toBe(true);
  });

  it.each([
    ['die Ablage bricht mittendrin ab', { store: () => null }],
    ['die Ablage merkt sich nur die Hälfte', { store: (file: Buffer) => file.subarray(0, file.length / 2) }],
    ['die Ablage verfälscht ein Zeichen', { store: (file: Buffer) => Buffer.from(file.map((byte, index) => (index === file.length >> 1 ? byte ^ 1 : byte))) }],
    ['die Ablage nimmt nichts an', { refuse: 'PUT' as const }],
    ['die Ablage gibt nichts wieder her', { refuse: 'GET' as const }],
    ['die Ablage ist nicht zu erreichen', { unreachable: true }],
    ['die Datenbank antwortet nicht', { env: { SUPABASE_URL: 'http://127.0.0.1:9' } }],
    ['der Zugang zur Datenbank fehlt', { env: { SUPABASE_SECRET_KEYS: '{}' } }],
    ['der Speicher fehlt in den Angaben', { env: { R2_BUCKET: '' } }],
    ['der Zugang zum Speicher fehlt', { env: { R2_SECRET_ACCESS_KEY: '' } }],
  ])('G2 gescheitert, wenn %s', async (_case, options) => {
    await createBackup();
    const before = (await lastRun())[0]!;
    const run = await createBackup(options);
    expect(run.status).toBe(500);
    const after = (await lastRun())[0]!;
    // Ohne Datenbank lässt sich das Scheitern nicht festhalten; dann bleibt der alte Zeitpunkt und wird zu alt.
    if ('env' in options && Object.keys(options.env).some((name) => name.startsWith('SUPABASE'))) expect(after).toEqual(before);
    else expect(after.ok).toBe(false);
  });

  it('G2 eine halbe Sicherung lässt sich auch später nicht mit einer ganzen verwechseln', async () => {
    const { files } = await createBackup({ store: (file) => file.subarray(0, file.length - 20) });
    expect(files.size).toBe(1);
    expect(() => unpack([...files.values()][0]!)).toThrow();
  });

  it('Protokoll und Antwort nennen keine Namen, Adressen, Spielinhalte, Kennungen und Schlüssel, auch nicht bei einem Fehler', async () => {
    const runs = [await createBackup(), await createBackup({ refuse: 'PUT' }), await createBackup({ store: (file) => file.subarray(0, 100) })];
    expect(runs.map((run) => run.status)).toEqual([200, 500, 500]);
    for (const { output } of runs) {
      expect(output).not.toBe('');
      for (const secret of ['@', 'Anna', 'Tom', 'Skiurlaub', 'Aufgabe', gameId, anna.id, 'erfunden', 'sb_secret', R2.account]) expect(output).not.toContain(secret);
    }
  });

  it('auch viele Spiele passen in eine Sicherung: mehr als die 1000 Zeilen, die eine Abfrage der App höchstens bekommt', async () => {
    const big = await createGameFor(tom.id, { size: 3 });
    await db.query('begin');
    await db.query('set local session_replication_role = replica');
    await db.query("insert into public.tasks (game_id, text, proof_types) select $1, 'Viele ' || n, '{none}' from generate_series(1, 1200) n", [big]);
    await db.query('commit');
    try {
      expect((await backupFile()).backup.tables.tasks!.filter((task) => task.game_id === big)).toHaveLength(1200);
    } finally {
      await db.query('delete from public.games where id = $1', [big]);
    }
  });
});
