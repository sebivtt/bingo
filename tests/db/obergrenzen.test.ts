// Obergrenzen für Spiele und Aufgaben über die Datenbank-Schnittstelle (Issue #57, Szenarien S135–S138, V84, V85, G135,
// G136). Läuft gegen die lokale Supabase (`npm run db:start`); alle Personen sind erfunden.
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  addTasks,
  adminClient,
  createAccount,
  createGameFor,
  finish,
  fullBoard,
  sessionAs,
  signedInClient,
  uniqueEmail,
  untilWaiting,
  type TaskRow,
} from '../support/local-supabase';
import { runSql } from '../support/sign-in';

const MAX_GAMES = 50;
const MAX_TASKS = 200;
const INSERT_GAME = "insert into public.games (id, title) values ($1, 'Noch eins')";
const INSERT_TASK = "insert into public.tasks (game_id, text, proof_types) values ($1, 'Noch eine', '{none}')";

type Person = { id: string; client: SupabaseClient };
let tom: Person;

async function person(name: string): Promise<Person> {
  const email = uniqueEmail(name.toLowerCase());
  const id = await createAccount(email, name);
  return { id, client: await signedInClient(email) };
}

// Je Test ein eigener Tom, weil jeder von einer bestimmten Zahl an Spielen ausgeht.
beforeEach(async () => {
  tom = await person('Tom');
});

/** Legt für Tom `count` Spiele an, als hätte er sie nach und nach angelegt; liefert ihre Kennungen. */
async function gamesOfTom(count: number): Promise<string[]> {
  const rows = Array.from({ length: count }, (_, index) => ({ id: randomUUID(), creator_id: tom.id, title: `Spiel ${index + 1}` }));
  const { error } = await adminClient().from('games').insert(rows);
  if (error) throw error;
  return rows.map((row) => row.id);
}

/** Aufgaben unter „Nicht mehr auf dem Brett“. */
const parked = (count: number): TaskRow[] =>
  Array.from({ length: count }, (_, index) => ({ row_index: null, column_index: null, text: `Daneben ${index + 1}` }));

const asSent = (gameId: string, tasks: TaskRow[]) => tasks.map((task) => ({ proof_types: ['none'], ...task, game_id: gameId }));

const newGame = (id: string = randomUUID()) => tom.client.from('games').insert({ id, title: 'Noch eins' });

async function gameCount(): Promise<number | null> {
  const { count } = await adminClient().from('games').select('id', { count: 'exact', head: true }).eq('creator_id', tom.id);
  return count;
}

async function taskCount(gameId: string): Promise<number | null> {
  const { count } = await adminClient().from('tasks').select('id', { count: 'exact', head: true }).eq('game_id', gameId);
  return count;
}

describe('erlaubt', () => {
  it('S135 mit 49 eigenen Spielen geht das 50.', async () => {
    await gamesOfTom(MAX_GAMES - 1);
    expect((await newGame()).error).toBeNull();
    expect(await gameCount()).toBe(MAX_GAMES);
  });

  it('S136 ein volles 7×7-Brett mit 30 Aufgaben unter „Nicht mehr auf dem Brett“ geht, auch als Kopie', async () => {
    const game = await createGameFor(tom.id, { size: 7 });
    expect((await tom.client.from('tasks').insert(asSent(game, [...parked(30), ...fullBoard(7)]))).error).toBeNull();
    expect(await taskCount(game)).toBe(79);
    const copy = randomUUID();
    expect((await tom.client.rpc('copy_game', { game, copy, new_title: 'Kopie' })).error).toBeNull();
    expect(await taskCount(copy)).toBe(79);
  });

  it('S137 mit 50 eigenen Spielen tritt Tom Annas Spiel bei', async () => {
    await gamesOfTom(MAX_GAMES);
    const game = await createGameFor((await person('Anna')).id);
    const { data } = await adminClient().from('game_invites').select('code').eq('game_id', game).single();
    expect((await tom.client.rpc('join_game', { invite_code: data!.code })).error).toBeNull();
    expect((await tom.client.from('games').select('id').eq('id', game)).data).toHaveLength(1);
  });

  it('Spiele, in denen Tom nur mitspielt, zählen nicht zu seinen 50', async () => {
    await gamesOfTom(MAX_GAMES - 1);
    const game = await createGameFor((await person('Anna')).id);
    await adminClient().from('players').insert({ game_id: game, user_id: tom.id });
    expect((await newGame()).error).toBeNull();
  });

  it('S138 Tom löscht eins von 50 und legt ein neues an', async () => {
    const [first] = await gamesOfTom(MAX_GAMES);
    expect((await tom.client.from('games').delete().eq('id', first!).select('id')).data).toHaveLength(1);
    expect((await newGame()).error).toBeNull();
    expect(await gameCount()).toBe(MAX_GAMES);
  });

  it('die 200. Aufgabe geht, und nach dem Leeren eines Felds wieder eine neue', async () => {
    const game = await createGameFor(tom.id);
    await addTasks(game, parked(MAX_TASKS - 1));
    expect((await tom.client.from('tasks').insert(asSent(game, fullBoard(5).slice(0, 1)))).error).toBeNull();
    expect((await tom.client.from('tasks').delete().eq('game_id', game).eq('text', 'Aufgabe 1').select('id')).data).toHaveLength(1);
    expect((await tom.client.from('tasks').insert(asSent(game, fullBoard(5).slice(0, 1)))).error).toBeNull();
    expect(await taskCount(game)).toBe(MAX_TASKS);
  });
});

describe('verboten', () => {
  it('V84 das 51. Spiel wird abgelehnt, neu angelegt und kopiert', async () => {
    const [first] = await gamesOfTom(MAX_GAMES);
    expect((await newGame()).error?.message).toBe('too_many_games');
    const copied = await tom.client.rpc('copy_game', { game: first, copy: randomUUID(), new_title: 'Kopie' });
    expect(copied.error?.message).toBe('too_many_games');
    expect(await gameCount()).toBe(MAX_GAMES);
  });

  it('V84 beendete Spiele zählen mit', async () => {
    const ids = await gamesOfTom(MAX_GAMES);
    await runSql("update public.games set started_at = now(), ended_at = now() where id = any($1::uuid[])", [ids], { skipTriggers: true });
    expect((await newGame()).error?.message).toBe('too_many_games');
  });

  it('V84 von 300 Spielen in einer Anfrage wird keins gespeichert', async () => {
    const rows = Array.from({ length: 300 }, (_, index) => ({ title: `Spiel ${index}` }));
    expect((await tom.client.from('games').insert(rows)).error?.message).toBe('too_many_games');
    expect(await gameCount()).toBe(0);
  });

  it('V85 die 201. Aufgabe wird abgelehnt, auch wenn sie auf einem leeren Feld steht', async () => {
    const game = await createGameFor(tom.id);
    await addTasks(game, parked(MAX_TASKS));
    for (const task of [...parked(1), ...fullBoard(5).slice(0, 1)]) {
      expect((await tom.client.from('tasks').insert(asSent(game, [task]))).error?.message).toBe('too_many_tasks');
    }
    expect(await taskCount(game)).toBe(MAX_TASKS);
  });

  it('V85 von 2000 Aufgaben in einer Anfrage wird keine gespeichert', async () => {
    const game = await createGameFor(tom.id);
    expect((await tom.client.from('tasks').insert(asSent(game, parked(2000)))).error?.message).toBe('too_many_tasks');
    expect(await taskCount(game)).toBe(0);
  });

  it('Fremde erfahren nicht, dass ein Spiel voll ist', async () => {
    const game = await createGameFor(tom.id);
    await addTasks(game, parked(MAX_TASKS));
    const { client } = await person('Dana');
    expect((await client.from('tasks').insert(asSent(game, parked(1)))).error?.code).toBe('42501');
  });
});

describe('Grenzfälle', () => {
  it('G135 zwei Geräte legen gleichzeitig das 50. und 51. Spiel an: Genau eins gelingt', async () => {
    await gamesOfTom(MAX_GAMES - 1);
    const [phone, tablet] = [await sessionAs(tom.id), await sessionAs(tom.id)];
    await phone.query(INSERT_GAME, [randomUUID()]);
    const second = finish(tablet, INSERT_GAME, [randomUUID()]);
    await untilWaiting(tablet);
    expect(await finish(phone, 'select 1')).toBeNull();
    expect(await second).toBe('too_many_games');
    expect(await gameCount()).toBe(MAX_GAMES);
  });

  it('G135 zwei Geräte tragen gleichzeitig die 200. und 201. Aufgabe ein: Genau eine gelingt', async () => {
    const game = await createGameFor(tom.id);
    await addTasks(game, parked(MAX_TASKS - 1));
    const [phone, tablet] = [await sessionAs(tom.id), await sessionAs(tom.id)];
    await phone.query(INSERT_TASK, [game]);
    const second = finish(tablet, INSERT_TASK, [game]);
    await untilWaiting(tablet);
    expect(await finish(phone, 'select 1')).toBeNull();
    expect(await second).toBe('too_many_tasks');
    expect(await taskCount(game)).toBe(MAX_TASKS);
  });

  it('G135 über die Schnittstelle: Von zehn gleichzeitigen Anfragen gelingt genau die eine, für die noch Platz ist', async () => {
    const [game] = await gamesOfTom(MAX_GAMES - 1);
    await addTasks(game!, parked(MAX_TASKS - 1));
    const ten = Array.from({ length: 10 });
    const games = await Promise.all(ten.map(() => newGame()));
    const tasks = await Promise.all(ten.map(() => tom.client.from('tasks').insert(asSent(game!, parked(1)))));
    expect(games.filter(({ error }) => !error)).toHaveLength(1);
    expect(tasks.filter(({ error }) => !error)).toHaveLength(1);
    expect([await gameCount(), await taskCount(game!)]).toEqual([MAX_GAMES, MAX_TASKS]);
  });

  it('was schon über der Grenze liegt, bleibt und lässt sich ändern und leeren; nur Neues geht nicht', async () => {
    const game = await createGameFor(tom.id);
    await runSql(
      "insert into public.tasks (game_id, text, proof_types) select $1, 'Alt ' || n, '{none}' from generate_series(1, 205) n",
      [game],
      { skipTriggers: true },
    );
    expect((await tom.client.from('tasks').update({ text: 'Neu' }).eq('game_id', game).eq('text', 'Alt 1').select('id')).data).toHaveLength(1);
    expect((await tom.client.from('tasks').insert(asSent(game, parked(1)))).error?.message).toBe('too_many_tasks');
    expect((await tom.client.from('tasks').delete().eq('game_id', game).eq('text', 'Alt 2').select('id')).data).toHaveLength(1);
    expect(await taskCount(game)).toBe(204);
  });
});
