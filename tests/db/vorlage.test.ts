// Ein Brett als Vorlage kopieren über die Datenbank-Schnittstelle (Issue #13, Szenarien S68–S73, S82, V54–V56, V62, V63,
// G53, G54). Läuft gegen die lokale Supabase (`npm run db:start`); alle Personen sind erfunden.
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  addPlayer,
  addTasks,
  adminClient,
  anonymousClient,
  createAccount,
  createGameFor,
  endGame,
  finish,
  fullBoard,
  sessionAs,
  signedInClient,
  startGame,
  uniqueEmail,
  untilWaiting,
} from '../support/local-supabase';
import { runSql } from '../support/sign-in';

type Person = { id: string; client: SupabaseClient };
let tom: Person;
let anna: Person;
let ben: Person;
let dana: Person;

async function person(name: string): Promise<Person> {
  const email = uniqueEmail(name.toLowerCase());
  const id = await createAccount(email, name);
  return { id, client: await signedInClient(email) };
}

beforeAll(async () => {
  [tom, anna, ben, dana] = await Promise.all([person('Tom'), person('Anna'), person('Ben'), person('Dana')]);
});

const TITLE = 'Skiurlaub 2027 (Kopie)';
const PARKED = [
  { row_index: null, column_index: null, text: 'Aussortiert A', keyword: 'Weg A', proof_types: ['photo'] },
  { row_index: null, column_index: null, text: 'Aussortiert B', keyword: null },
];

/** Ein Spiel von Tom mit Anna; jede Aufgabe hat einen anderen Nachweis als die Voreinstellung. */
async function tomsGame(fields: Record<string, unknown> = {}, tasks = fullBoard(5)) {
  const id = await createGameFor(tom.id, fields);
  await addPlayer(id, anna.id);
  await addTasks(id, tasks.map((task, index) => ({ proof_types: index % 2 ? ['photo', 'confirmation'] : ['none'], ...task })));
  return id;
}

async function copy(who: { client: SupabaseClient }, game: string, id: string = randomUUID()) {
  const { error } = await who.client.rpc('copy_game', { game, copy: id, new_title: TITLE });
  return { id, error };
}

/** Kopiert und erwartet, dass es klappt. */
async function copied(who: { client: SupabaseClient }, game: string): Promise<string> {
  const { id, error } = await copy(who, game);
  expect(error).toBeNull();
  return id;
}

async function gameInDatabase(id: string) {
  const { data, error } = await adminClient().from('games').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  return data as Record<string, unknown> | null;
}

/** Aufgaben eines Spiels ohne Kennung und Anlegezeit, sortiert, damit sich Original und Kopie vergleichen lassen. */
async function tasksOf(id: string) {
  const { data, error } = await adminClient().from('tasks').select('row_index, column_index, text, keyword, proof_types').eq('game_id', id);
  if (error) throw error;
  return data.sort((a, b) => a.text.localeCompare(b.text));
}

async function rowsOf(table: string, gameId: string) {
  const { data, error } = await adminClient().from(table).select('*').eq('game_id', gameId);
  if (error) throw error;
  return data;
}

/** Ein Foto von Tom zu Aufgabe 1, oder was davon nach 30 Tagen übrig bleibt. */
async function addEvidence(gameId: string, { expired = false } = {}) {
  await runSql(
    `insert into public.evidence (game_id, user_id, task_id, path, expired)
     select t.game_id, $2::uuid, t.id, case when not $3::boolean then concat_ws('/', t.game_id, $2::uuid, t.id, 'foto.jpg') end, $3::boolean
     from public.tasks t where t.game_id = $1::uuid and t.text = 'Aufgabe 1'`,
    [gameId, tom.id, expired],
  );
  expect(await rowsOf('evidence', gameId)).toHaveLength(1);
}

async function expectRefused(who: { client: SupabaseClient }, game: string) {
  const { id, error } = await copy(who, game);
  expect(error?.code).toBe('42501');
  expect(await gameInDatabase(id)).toBeNull();
}

describe('erlaubt', () => {
  it('S68 Tom kopiert: Einstellungen und Aufgaben sind gleich, das neue Spiel ist in Vorbereitung und gehört ihm allein', async () => {
    const settings = {
      size: 5,
      free_cell: true,
      shuffle_per_player: false,
      tasks_visible_before_start: true,
      default_proof_types: ['photo', 'video'],
    };
    const source = await tomsGame({ ...settings, ends_on: '2099-03-12' }, fullBoard(5, { freeCell: true }));
    await startGame(source);
    const id = await copied(tom, source);
    expect(await gameInDatabase(id)).toMatchObject({
      ...settings, title: TITLE, creator_id: tom.id, started_at: null, ended_at: null, ends_on: null,
    });
    expect(await tasksOf(id)).toEqual(await tasksOf(source));
    expect((await rowsOf('players', id)).map((row) => row.user_id)).toEqual([tom.id]);
  });

  it('S69 Anna kopiert das laufende Spiel: Sie leitet die Kopie, Tom sieht sie nicht', async () => {
    const source = await tomsGame();
    await startGame(source);
    const id = await copied(anna, source);
    expect(await gameInDatabase(id)).toMatchObject({ creator_id: anna.id });
    expect((await rowsOf('players', id)).map((row) => row.user_id)).toEqual([anna.id]);
    expect((await anna.client.from('tasks').select('id').eq('game_id', id)).data).toHaveLength(25);
    expect((await tom.client.from('games').select('id').eq('id', id)).data).toEqual([]);
    expect((await tom.client.from('tasks').select('id').eq('game_id', id)).data).toEqual([]);
  });

  it('S69 Anna darf auch vor dem Start kopieren, wenn Mitspieler die Aufgaben schon sehen', async () => {
    const source = await tomsGame({ tasks_visible_before_start: true });
    expect(await tasksOf(await copied(anna, source))).toEqual(await tasksOf(source));
  });

  it('S70 Anna bekommt das Brett, wie Tom es gefüllt hat, nicht ihre gemischte Anordnung', async () => {
    const source = await tomsGame({ shuffle_per_player: true });
    await startGame(source);
    const id = await copied(anna, source);
    expect(await tasksOf(id)).toEqual(await tasksOf(source));
    expect((await tasksOf(id)).find((task) => task.text === 'Aufgabe 8')).toMatchObject({ row_index: 1, column_index: 2 });
  });

  it('S71 die Kopie hat den nach dem Start korrigierten Text', async () => {
    const source = await tomsGame();
    await startGame(source);
    const { error } = await tom.client.from('tasks').update({ text: 'Korrigiert' }).eq('game_id', source).eq('text', 'Aufgabe 1');
    expect(error).toBeNull();
    const texts = (await tasksOf(await copied(tom, source))).map((task) => task.text);
    expect(texts).toContain('Korrigiert');
    expect(texts).not.toContain('Aufgabe 1');
  });

  it('S72 Tom kopiert ein vor einem Jahr beendetes Spiel, dessen Fotos schon gelöscht sind, beliebig oft', async () => {
    const source = await tomsGame();
    await startGame(source);
    await addEvidence(source, { expired: true });
    await endGame(source, 365);
    const [first, second] = [await copied(tom, source), await copied(tom, source)];
    expect(first).not.toBe(second);
    expect(await tasksOf(first)).toEqual(await tasksOf(source));
    expect(await tasksOf(second)).toEqual(await tasksOf(source));
  });

  it('S73 was Tom in der Kopie ändert, ändert das Original nicht', async () => {
    const source = await tomsGame();
    await startGame(source);
    const [game, tasks, players] = [await gameInDatabase(source), await rowsOf('tasks', source), await rowsOf('players', source)];
    const id = await copied(tom, source);
    expect((await tom.client.from('games').update({ title: 'Skiurlaub 2028', size: 4, ends_on: '2099-03-12' }).eq('id', id)).error).toBeNull();
    expect((await tom.client.from('tasks').update({ text: 'Neu' }).eq('game_id', id).eq('text', 'Aufgabe 1')).error).toBeNull();
    expect((await tom.client.from('tasks').delete().eq('game_id', id).eq('text', 'Aufgabe 2')).error).toBeNull();
    expect(await gameInDatabase(source)).toEqual(game);
    expect(await rowsOf('tasks', source)).toEqual(tasks);
    expect(await rowsOf('players', source)).toEqual(players);
  });

  it('S82 Tom kopiert nach dem Start: „Nicht mehr auf dem Brett“ kommt mit', async () => {
    const source = await tomsGame({}, [...fullBoard(5), ...PARKED]);
    await startGame(source);
    const id = await copied(tom, source);
    expect((await tasksOf(id)).filter((task) => task.row_index === null)).toMatchObject(PARKED);
  });
});

describe('verboten', () => {
  it('V54 Dana, der entfernte Ben und die ausgetretene Anna kopieren nicht', async () => {
    const source = await tomsGame({ tasks_visible_before_start: true });
    await addPlayer(source, ben.id);
    await startGame(source);
    await copied(ben, source);
    expect((await tom.client.rpc('remove_player', { game: source, player: ben.id })).error).toBeNull();
    expect((await anna.client.rpc('leave_game', { game: source })).error).toBeNull();
    await expectRefused(dana, source);
    await expectRefused(ben, source);
    await expectRefused(anna, source);
    await expectRefused(dana, randomUUID());
  });

  it('V55 vor dem Start mit ausgeschaltetem Schalter kopiert Anna nicht, Tom schon', async () => {
    const source = await tomsGame();
    await expectRefused(anna, source);
    await copied(tom, source);
  });

  it('V56 die Kopie enthält nichts aus dem Spielgeschehen und einen eigenen Einladungscode', async () => {
    const source = await tomsGame();
    await startGame(source);
    const { data: task } = await adminClient().from('tasks').select('id').eq('game_id', source).eq('text', 'Aufgabe 1').single();
    const checked = await anna.client.rpc('check_cell', { task: task!.id, phone_time: new Date().toISOString(), entry: randomUUID() });
    expect(checked.error).toBeNull();
    const { data: asked } = await adminClient().from('tasks').select('id').eq('game_id', source).eq('text', 'Aufgabe 2').single();
    expect((await anna.client.rpc('request_confirmation', { task: asked!.id })).error).toBeNull();
    await addEvidence(source);
    await adminClient().from('removed_players').insert({ game_id: source, user_id: ben.id });

    const id = await copied(tom, source);
    for (const table of ['board_cells', 'confirmation_requests', 'evidence', 'removed_players']) {
      expect(await rowsOf(table, id), table).toEqual([]);
    }
    const [own] = await rowsOf('game_invites', id);
    const [original] = await rowsOf('game_invites', source);
    expect(own!.code).toMatch(/^\w{6}$/);
    expect(own!.code).not.toBe(original!.code);
  });

  it('V62 Anna bekommt die Aufgaben unter „Nicht mehr auf dem Brett“ nicht, weder vor noch nach dem Start', async () => {
    const source = await tomsGame({ tasks_visible_before_start: true }, [...fullBoard(5), ...PARKED]);
    const before = await copied(anna, source);
    await startGame(source);
    const after = await copied(anna, source);
    for (const id of [before, after]) {
      expect(await tasksOf(id)).toHaveLength(25);
      expect((await tasksOf(id)).filter((task) => task.row_index === null)).toEqual([]);
    }
  });

  it('V63 ohne Anmeldung kopiert niemand', async () => {
    const source = await tomsGame({ tasks_visible_before_start: true });
    await expectRefused({ client: anonymousClient() }, source);
  });

  it('V63 eine schon vergebene Kennung überschreibt kein fremdes Spiel', async () => {
    const [source, other] = [await tomsGame({ tasks_visible_before_start: true }), await tomsGame()];
    const before = await tasksOf(other);
    expect((await copy(anna, source, other)).error?.code).toBe('23505');
    expect(await gameInDatabase(other)).toMatchObject({ creator_id: tom.id, title: 'Skiurlaub 2027' });
    expect(await tasksOf(other)).toEqual(before);
  });
});

describe('Grenzfälle', () => {
  it('G53 drei leere Felder und zwei Aufgaben unter „Nicht mehr auf dem Brett“ kommen genauso mit', async () => {
    const source = await tomsGame({}, [...fullBoard(5).slice(3), ...PARKED]);
    const tasks = await tasksOf(await copied(tom, source));
    expect(tasks).toHaveLength(24);
    expect(tasks).toEqual(await tasksOf(source));
  });

  it('G54 zweimal gleichzeitig mit derselben Kennung ergibt genau eine vollständige Kopie', async () => {
    const source = await tomsGame();
    const id = randomUUID();
    const results = await Promise.all([copy(tom, source, id), copy(tom, source, id)]);
    expect(results.map((result) => result.error?.code ?? 'ok').sort()).toEqual(['23505', 'ok']);
    expect(await tasksOf(id)).toEqual(await tasksOf(source));
  });

  it('G54 scheitert das Kopieren, bleibt kein halbes Spiel', async () => {
    const source = await tomsGame();
    const id = randomUUID();
    const { error } = await tom.client.rpc('copy_game', { game: source, copy: id, new_title: '' });
    expect(error?.code).toBe('23514');
    expect(await gameInDatabase(id)).toBeNull();
    expect(await tasksOf(id)).toEqual([]);
  });

  it('gleichzeitig verkleinert: Die Kopie wartet und passt dann ganz zum neuen Stand', async () => {
    const source = await tomsGame();
    const [shrinking, copying] = [await sessionAs(tom.id), await sessionAs(tom.id)];
    await shrinking.query('update public.games set size = 4 where id = $1', [source]);
    const id = randomUUID();
    const result = finish(copying, 'select public.copy_game($1, $2, $3)', [source, id, TITLE]);
    await untilWaiting(copying);
    expect(await finish(shrinking, 'select 1')).toBeNull();
    expect(await result).toBeNull();
    expect(await gameInDatabase(id)).toMatchObject({ size: 4 });
    expect((await tasksOf(id)).filter((task) => task.row_index === null)).toHaveLength(9);
  });

  it('gleichzeitig entfernt: Ben wartet und kopiert dann nicht mehr', async () => {
    const source = await tomsGame();
    await addPlayer(source, ben.id);
    await startGame(source);
    const [removing, copying] = [await sessionAs(tom.id), await sessionAs(ben.id)];
    await removing.query('select public.remove_player($1, $2)', [source, ben.id]);
    const id = randomUUID();
    const result = finish(copying, 'select public.copy_game($1, $2, $3)', [source, id, TITLE]);
    await untilWaiting(copying);
    expect(await finish(removing, 'select 1')).toBeNull();
    expect(await result).toBe('not_allowed');
    expect(await gameInDatabase(id)).toBeNull();
  });
});
