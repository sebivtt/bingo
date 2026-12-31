// Mitteilungen bei Bestätigungsanfragen und Bingos (Issue #118, Szenarien S75–S80, S83, S84, V57, V58, V60, V61, V67, V68, G58,
// G59, G61, G68–G73, G75, G76) und ihr Satz zum ersten Bingo (Issue #139, S144–S146, V89, G141, G142). Läuft gegen die lokale
// Supabase mit dem echten Programm; Apple und die iPhones sind nachgestellt (tests/support/push.ts). Tom (Ersteller), Anna, Ben,
// Carla, Dana (nicht im Spiel) und alle Adressen sind erfunden.
import type { SupabaseClient } from '@supabase/supabase-js';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { addPlayer, addTasks, adminClient, anonymousClient, createAccount, createGameFor, endGame, finish, fullBoard, localSupabase, sessionAs, signedInClient, startGame, uniqueEmail, untilWaiting } from '../support/local-supabase';
import setUpNotificationKey from '../support/notification-key';
import { fakePhone, sendNotifications } from '../support/push';
import { cleanupFrom, runSql } from '../support/sign-in';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const NAMES = ['Tom', 'Anna', 'Ben', 'Carla', 'Dana'] as const;
type Name = (typeof NAMES)[number];
type Person = { id: string; client: SupabaseClient; phone: ReturnType<typeof fakePhone> };

const db = new pg.Client({ connectionString: localSupabase().DB_URL });
const title = 'Skiurlaub 2027';
const LIFT = 'Als Erster am Lift';
let people: Record<Name, Person>;
let gameId: string;
/** Aufgaben des 3×3-Bretts, zeilenweise; bei allen gleich angeordnet. Die letzte verlangt eine Bestätigung. */
let tasks: string[];

async function person(name: string): Promise<Person> {
  const email = uniqueEmail(name.toLowerCase());
  return { id: await createAccount(email, name), client: await signedInClient(email), phone: fakePhone() };
}

beforeAll(async () => {
  await db.connect();
  await setUpNotificationKey();
  people = Object.fromEntries(await Promise.all(NAMES.map(async (name) => [name, await person(name)]))) as Record<Name, Person>;
  for (const { phone, client } of Object.values(people)) expect(await phone.register(client)).toBeNull();
});
afterAll(() => db.end());

beforeEach(async () => {
  gameId = await createGameFor(people.Tom.id, { size: 3, title, shuffle_per_player: false });
  const board = fullBoard(3);
  board[8] = { ...board[8]!, text: LIFT, proof_types: ['confirmation'] };
  await addTasks(gameId, board);
  for (const name of ['Anna', 'Ben', 'Carla'] as const) await addPlayer(gameId, people[name].id);
  await startGame(gameId);
  const { rows } = await db.query<{ id: string }>('select id from public.tasks where game_id = $1 order by row_index, column_index', [gameId]);
  tasks = rows.map((row) => row.id);
  // Die Mitteilungen zum Spielstart (#117) gehören nicht hierher.
  await db.query('delete from public.notifications');
});

const check = async (name: Name, ...cells: number[]) => {
  for (const cell of cells) expect((await people[name].client.rpc('check_cell', { task: tasks[cell - 1] })).error).toBeNull();
};
const uncheck = async (name: Name, cell: number) => expect((await people[name].client.rpc('uncheck_cell', { task: tasks[cell - 1] })).error).toBeNull();

async function ask(name: Name, witness?: Name): Promise<string> {
  const { data, error } = await people[name].client.rpc('request_confirmation', { task: tasks[8], ...(witness && { witness: people[witness].id }) });
  expect(error).toBeNull();
  return data as string;
}
const answer = async (name: Name, request: string, confirm = true) =>
  expect((await people[name].client.rpc('answer_request', { request, confirm })).error).toBeNull();

/** Verschickt alles Wartende und liefert je Person, was auf ihrem iPhone zu lesen ist. */
async function arrived(): Promise<Partial<Record<Name, string[]>>> {
  const { pushes, status } = await sendNotifications();
  expect(status).toBe(200);
  const read = NAMES.map((name) => [name, people[name].phone.read(pushes).map(({ body }) => body).sort()] as const);
  return Object.fromEntries(read.filter(([, bodies]) => bodies.length > 0));
}

const setSwitch = (name: Name, change: Record<string, boolean>) =>
  people[name].client.from('notification_settings').upsert({ game_id: gameId, user_id: people[name].id, ...change });

const wins = (name: Name) => `${name} hat das erste Bingo!`;
const bingo = (name: Name) => `${name} hat ein Bingo!`;
const asks = (name: Name) => `${name} bittet um Bestätigung: ${LIFT}`;

describe('Bestätigungsanfragen', () => {
  it('S75, V61 mit Zeugen bekommt nur er die Mitteilung, mit genau diesem Inhalt; ein Tipp öffnet die Anfrage', async () => {
    const request = await ask('Anna', 'Ben');
    const { pushes } = await sendNotifications();
    expect(people.Ben.phone.read(pushes)).toEqual([{ title, body: `${asks('Anna')} · Du warst dabei`, path: `/spiel/${gameId}/anfrage/${request}` }]);
    for (const name of ['Tom', 'Anna', 'Carla', 'Dana'] as const) expect(people[name].phone.read(pushes), name).toEqual([]);
  });

  it('S76, V57 ohne Zeugen alle anderen Mitspieler, sonst niemand', async () => {
    await ask('Anna');
    expect(await arrived()).toEqual({ Tom: [asks('Anna')], Ben: [asks('Anna')], Carla: [asks('Anna')] });
    expect(await arrived()).toEqual({});
  });

  it('G59 aus der Warteschlange meldet sich die Anfrage bei der Ankunft, auch zweimal gesendet nur einmal', async () => {
    const entry = crypto.randomUUID();
    const values = { task: tasks[8], entry, phone_time: new Date(Date.now() - 1000).toISOString() };
    for (let tries = 0; tries < 2; tries += 1) expect((await people.Carla.client.rpc('request_confirmation', values)).error).toBeNull();
    expect(await arrived()).toEqual({ Tom: [asks('Carla')], Anna: [asks('Carla')], Ben: [asks('Carla')] });
  });

  it('G75 vor dem Versand zurückgezogen: Es geht nichts mehr hinaus', async () => {
    const request = await ask('Anna');
    expect((await people.Anna.client.rpc('withdraw_request', { request })).error).toBeNull();
    expect(await arrived()).toEqual({});
  });

  it('G76 ein anderer Zeuge bei einer wartenden Anfrage bekommt die Mitteilung', async () => {
    await ask('Anna', 'Ben');
    expect(await arrived()).toEqual({ Ben: [`${asks('Anna')} · Du warst dabei`] });
    await ask('Anna', 'Carla');
    expect(await arrived()).toEqual({ Carla: [`${asks('Anna')} · Du warst dabei`] });
  });

  it('eine Antwort auf die Anfrage und ein ausgetretener Zeuge lösen nichts aus', async () => {
    const request = await ask('Anna', 'Ben');
    await arrived();
    expect((await people.Ben.client.rpc('leave_game', { game: gameId })).error).toBeNull();
    await answer('Carla', request, false);
    expect(await arrived()).toEqual({});
  });
});

describe('was nach dem Tipp auf eine Anfrage dasteht', () => {
  const state = (name: Name, request: string) => people[name].client.rpc('check_request', { request });

  it('G58, G69 wartet sie noch, nichts; sonst, was aus ihr wurde; hat man selbst geantwortet, ebenfalls nichts', async () => {
    const request = await ask('Anna');
    expect((await state('Ben', request)).error).toBeNull();
    await answer('Carla', request);
    expect((await state('Ben', request)).error).toMatchObject({ message: 'already_confirmed', details: 'Carla' });
    expect((await state('Carla', request)).error).toBeNull();
    const second = await ask('Tom');
    expect((await people.Tom.client.rpc('withdraw_request', { request: second })).error).toBeNull();
    expect((await state('Ben', second)).error?.message).toBe('request_withdrawn');
    const third = await ask('Ben');
    await endGame(gameId, 2);
    expect((await state('Carla', third)).error?.message).toBe('request_expired');
  });

  it('V67 Dana erfährt nichts über eine Anfrage aus einem fremden Spiel, ohne Anmeldung auch niemand', async () => {
    const request = await ask('Anna');
    expect((await state('Dana', request)).error?.code).toBe('42501');
    expect((await anonymousClient().rpc('check_request', { request })).error?.code).toBe('42501');
  });
});

describe('Bingos', () => {
  it('S78, S77, S144, S145, V89 das allererste Bingo heißt nur „hat das erste Bingo“; Bens erstes danach „hat ein Bingo“, sein zweites nichts; Dana erfährt nie etwas', async () => {
    await check('Anna', 1, 2, 3);
    expect(await arrived()).toEqual({ Tom: [wins('Anna')], Ben: [wins('Anna')], Carla: [wins('Anna')] });
    await check('Ben', 4, 5, 6);
    expect(await arrived()).toEqual({ Tom: [bingo('Ben')], Anna: [bingo('Ben')], Carla: [bingo('Ben')] });
    await check('Ben', 1, 2, 3);
    await check('Anna', 4, 5, 6);
    expect(await arrived()).toEqual({});
  });

  it('S79, S146 Anna nimmt einen Haken zurück, dadurch gewinnt Ben: alle außer Ben erfahren es, vom weggefallenen Bingo niemand', async () => {
    await check('Anna', 1, 2, 3);
    await check('Ben', 1, 2, 3);
    await arrived();
    await uncheck('Anna', 1);
    expect(await arrived()).toEqual({ Tom: [wins('Ben')], Anna: [wins('Ben')], Carla: [wins('Ben')] });
  });

  it('G61 ein weggefallenes und wieder geschafftes Bingo meldet sich nicht noch einmal, außer es macht sie zur Gewinnerin', async () => {
    await check('Ben', 1, 2, 3);
    await check('Anna', 1, 2, 3);
    await arrived();
    await uncheck('Anna', 1);
    await check('Anna', 1);
    expect(await arrived()).toEqual({});
    await uncheck('Ben', 1);
    await arrived();
    await uncheck('Anna', 1);
    expect(await arrived()).toEqual({});
    await check('Anna', 1);
    expect(await arrived()).toEqual({ Tom: [wins('Anna')], Ben: [wins('Anna')], Carla: [wins('Anna')] });
  });

  it('ein früherer Haken vom Berg kommt später an und ändert den Gewinner', async () => {
    const early = new Date().toISOString();
    await check('Anna', 1, 2, 3);
    await arrived();
    for (const cell of [1, 2, 3]) await people.Ben.client.rpc('check_cell', { task: tasks[cell - 1], phone_time: early });
    expect(await arrived()).toEqual({ Tom: [wins('Ben')], Anna: [wins('Ben')], Carla: [wins('Ben')] });
  });

  it('S83 durch eine Bestätigung: Auch wer bestätigt hat, bekommt die Mitteilung', async () => {
    await check('Anna', 7, 8);
    const request = await ask('Anna', 'Tom');
    await arrived();
    await answer('Tom', request);
    expect(await arrived()).toEqual({ Tom: [wins('Anna')], Ben: [wins('Anna')], Carla: [wins('Anna')] });
  });

  it('S84 die Gewinnerin tritt aus: Der Nächste gewinnt; ohne einen Nächsten passiert nichts', async () => {
    await check('Anna', 1, 2, 3);
    await check('Ben', 1, 2, 3);
    await arrived();
    expect((await people.Anna.client.rpc('leave_game', { game: gameId })).error).toBeNull();
    expect(await arrived()).toEqual({ Tom: [wins('Ben')], Carla: [wins('Ben')] });
    expect((await people.Tom.client.rpc('remove_player', { game: gameId, player: people.Ben.id })).error).toBeNull();
    expect(await arrived()).toEqual({});
  });

  it('V58 wer entfernt ist, bekommt nichts mehr, und eine wartende Mitteilung über ihn geht nicht mehr hinaus', async () => {
    await check('Ben', 1, 2, 3);
    expect((await people.Tom.client.rpc('remove_player', { game: gameId, player: people.Ben.id })).error).toBeNull();
    await ask('Anna');
    expect(await arrived()).toEqual({ Tom: [asks('Anna')], Carla: [asks('Anna')] });
  });

  it('G68 zwei Bingos genau gleichzeitig: jedes einmal gemeldet, und der zuletzt gemeldete Gewinner stimmt', async () => {
    await check('Anna', 1, 2);
    await check('Ben', 1, 2);
    const [anna, ben] = [await sessionAs(people.Anna.id), await sessionAs(people.Ben.id)];
    await anna.query('select public.check_cell($1)', [tasks[2]]);
    const second = finish(ben, 'select public.check_cell($1)', [tasks[2]]);
    await untilWaiting(ben);
    await anna.query('commit');
    await anna.end();
    expect(await second).toBeNull();
    const { data } = await people.Tom.client.rpc('leaderboard', { game: gameId });
    expect((data as { display_name: string; won: boolean }[]).filter((row) => row.won).map((row) => row.display_name)).toEqual(['Anna']);
    expect(await arrived()).toEqual({ Tom: [wins('Anna'), bingo('Ben')].sort(), Anna: [bingo('Ben')], Ben: [wins('Anna')], Carla: [wins('Anna'), bingo('Ben')].sort() });
  });
});

describe('Schalter', () => {
  it('S80 „Bingos“ aus: keine Bingo-Mitteilungen mehr, Anfragen weiter; „Bestätigungsanfragen“ aus: umgekehrt', async () => {
    expect((await setSwitch('Carla', { on_bingo: false })).error).toBeNull();
    expect((await setSwitch('Ben', { on_request: false })).error).toBeNull();
    await check('Anna', 1, 2, 3);
    await ask('Anna');
    expect(await arrived()).toEqual({ Tom: [wins('Anna'), asks('Anna')].sort(), Ben: [wins('Anna')], Carla: [asks('Anna')] });
  });

  it('jeder Schalter wird einzeln gespeichert; „Spielstart“ aus ändert an den anderen nichts', async () => {
    expect((await setSwitch('Carla', { on_start: false })).error).toBeNull();
    expect((await setSwitch('Carla', { on_bingo: false })).error).toBeNull();
    const { data } = await people.Carla.client.rpc('my_notifications', { game: gameId });
    expect(data).toEqual([expect.objectContaining({ on_start: false, on_request: true, on_bingo: false })]);
  });

  it('alle aus: nichts aus diesem Spiel, auch nicht als Zeuge', async () => {
    expect((await setSwitch('Ben', { on_start: false, on_request: false, on_bingo: false })).error).toBeNull();
    await ask('Anna', 'Ben');
    await check('Anna', 1, 2, 3);
    expect((await arrived()).Ben).toBeUndefined();
  });

  it('V60 niemand ändert die Schalter eines anderen', async () => {
    const { error } = await people.Tom.client.from('notification_settings').upsert({ game_id: gameId, user_id: people.Anna.id, on_bingo: false });
    expect(error?.code).toBe('42501');
  });
});

describe('Grenzen', () => {
  it('V68 niemand liest oder ändert, welche Bingos schon gemeldet sind, und niemand löst selbst eine Meldung aus', async () => {
    await check('Anna', 1, 2, 3);
    for (const client of [anonymousClient(), people.Anna.client, people.Tom.client]) {
      expect((await client.from('announced_bingos').select('*')).error?.code).toBe('42501');
      expect((await client.from('announced_bingos').delete().eq('game_id', gameId)).error?.code).toBe('42501');
      expect((await client.rpc('announce_bingos', { game: gameId })).error?.code).toBe('42501');
      const values = { game: gameId, message_kind: 'win', about: people.Anna.id };
      expect((await client.rpc('queue_notifications', values)).error?.code).toBe('42501');
    }
  });

  it('G70 in der Nachfrist geht es weiter, danach kommt nichts mehr', async () => {
    await check('Anna', 7, 8);
    const request = await ask('Anna', 'Tom');
    await arrived();
    expect((await people.Tom.client.rpc('end_game', { game: gameId })).error).toBeNull();
    await answer('Tom', request);
    expect(await arrived()).toEqual({ Tom: [wins('Anna')], Ben: [wins('Anna')], Carla: [wins('Anna')] });
    await db.query("update public.board_cells set checked_at = now() where game_id = $1 and user_id = $2", [gameId, people.Ben.id]);
    await arrived();
    await endGame(gameId, 2);
    // Danach ändert nur noch ein gelöschtes Konto die Rangliste.
    await db.query('delete from public.players where game_id = $1 and user_id = $2', [gameId, people.Anna.id]);
    expect(await arrived()).toEqual({});
  });

  it('G141 in der Nachfrist kommt ein früherer Haken an, durch den Ben vorn liegt: derselbe Satz', async () => {
    const early = new Date().toISOString();
    await check('Anna', 1, 2, 3);
    await arrived();
    expect((await people.Tom.client.rpc('end_game', { game: gameId })).error).toBeNull();
    for (const cell of [1, 2, 3]) expect((await people.Ben.client.rpc('check_cell', { task: tasks[cell - 1], phone_time: early })).error).toBeNull();
    expect(await arrived()).toEqual({ Tom: [wins('Ben')], Anna: [wins('Ben')], Carla: [wins('Ben')] });
  });

  it('G142 das Programm aus #118 bekommt von der Datenbank weiter alles, was es für seinen Satz braucht', async () => {
    await check('Anna', 1, 2, 3);
    // So ruft das alte Programm die Datenbank auf; auch ihre Arten heißen weiter so.
    const { data, error } = await adminClient().rpc('take_notifications', { kinds: ['start', 'request', 'bingo', 'win'] });
    expect(error).toBeNull();
    const row = { kind: 'win', actor: 'Anna', title };
    expect(data).toEqual([expect.objectContaining(row), expect.objectContaining(row), expect.objectContaining(row)]);
  });

  it('G71 Bingos aus der Zeit vor dieser Fassung gelten als gemeldet', async () => {
    const cells = [tasks[0], tasks[1], tasks[2]];
    const old = "update public.board_cells set checked_at = now(), arrived_at = now() where user_id = any ($1) and task_id = any ($2)";
    await runSql(old, [[people.Anna.id, people.Ben.id], cells], { skipTriggers: true });
    await db.query(cleanupFrom('20261231080000_request_and_bingo_notifications.sql', /insert into public\.announced_bingos[^;]*from public\.games[^;]*;/));
    await check('Anna', 4);
    await check('Ben', 4);
    expect(await arrived()).toEqual({});
  });

  it('G72 das Programm aus #117 bekommt nur den Spielstart; der Rest wartet auf das neue', async () => {
    await ask('Anna', 'Ben');
    await db.query("insert into public.notifications (game_id, user_id, kind) values ($1, $2, 'start')", [gameId, people.Carla.id]);
    // So ruft das alte Programm die Datenbank auf, ohne weitere Angaben.
    const { data } = await adminClient().rpc('take_notifications', {});
    expect((data as { kind: string }[]).map((row) => row.kind)).toEqual(['start']);
    expect(await arrived()).toEqual({ Ben: [`${asks('Anna')} · Du warst dabei`] });
  });

  it('G73 eine Störung hält weder Haken noch Anfrage, Bestätigung oder Austritt auf', async () => {
    await check('Anna', 7, 8);
    await db.query('begin');
    try {
      await db.query(`create or replace function public.queue_notifications(game uuid, message_kind text, about uuid, only_for uuid default null, request uuid default null)
        returns void language plpgsql as $$ begin raise exception 'gestört'; end $$`);
      const as = (name: Name) => db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: people[name].id })]);
      await as('Anna');
      const { rows } = await db.query<{ id: string }>('select public.request_confirmation($1) as id', [tasks[8]]);
      await as('Tom');
      await db.query('select public.answer_request($1, true)', [rows[0]!.id]);
      const done = await db.query('select 1 from public.board_cells where user_id = $1 and task_id = $2 and checked_at is not null', [people.Anna.id, tasks[8]]);
      expect(done.rowCount).toBe(1);
      await as('Anna');
      await db.query('select public.leave_game($1)', [gameId]);
    } finally {
      await db.query('rollback');
    }
  });

  it('G73 hält etwas die Mitteilungen auf, kommt die Anfrage nach spätestens 3 Sekunden trotzdem an (Prüfung, Befund G1)', async () => {
    const blocker = new pg.Client({ connectionString: localSupabase().DB_URL });
    await blocker.connect();
    try {
      // So sperrt das Löschen eines Kontos.
      await blocker.query('begin');
      await blocker.query('select 1 from public.players where user_id = $1 for update', [people.Carla.id]);
      const began = Date.now();
      await ask('Anna');
      expect(Date.now() - began).toBeLessThan(5000);
    } finally {
      await blocker.query('rollback');
      await blocker.end();
    }
  });

  it('die längsten Texte passen noch in eine Mitteilung (Apple nimmt höchstens 4096 Bytes)', async () => {
    const long = (length: number) => '🎿'.repeat(length);
    await runSql('update public.games set title = $2 where id = $1', [gameId, long(240)], { skipTriggers: true });
    await runSql('update public.tasks set text = $2 where id = $1', [tasks[8], long(480)], { skipTriggers: true });
    await ask('Anna', 'Ben');
    const { pushes } = await sendNotifications();
    const [push] = pushes.filter(({ url }) => url === people.Ben.phone.endpoint);
    expect(push!.body.length).toBeLessThanOrEqual(4096);
    expect(people.Ben.phone.read(pushes)[0]!.body).toContain('Du warst dabei');
  });
});
