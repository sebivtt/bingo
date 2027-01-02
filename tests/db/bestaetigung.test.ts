// Bestätigung durch einen Mitspieler über die Datenbank-Schnittstelle (Issue #8, Szenarien S21–S34, V26–V35, G15–G20).
// Läuft gegen die lokale Supabase (`npm run db:start`); Tom (Ersteller), Anna, Ben, Carla, Dana (nicht im Spiel) und
// alle Adressen sind erfunden. 3×3 ohne eigene Anordnung: „Aufgabe 1“ bis „Aufgabe 3“ sind die erste Zeile.
// „Aufgabe 1“ bis „Aufgabe 3“ verlangen eine Bestätigung, 4 ein Foto, 5 ein Video, 6 Foto oder Bestätigung, der Rest nichts.
import type { SupabaseClient } from '@supabase/supabase-js';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addPlayer,
  addTasks,
  adminClient,
  anonymousClient,
  createAccount,
  createGameFor,
  endGame,
  fullBoard,
  localSupabase,
  signedInClient,
  startGame,
  uniqueEmail,
  untilBlocked,
} from '../support/local-supabase';
import { reason } from '../support/refusal';

type Name = 'Tom' | 'Anna' | 'Ben' | 'Carla' | 'Dana';
type Person = { client: SupabaseClient; id: string };
type People = Record<Name, Person>;
type OpenRow = { id: string; game_id: string; game_title: string; player_name: string; task_text: string; i_am_witness: boolean };
type BoardRow = {
  task_id: string;
  request_id: string;
  status: string;
  witness_name: string | null;
  answered_by_name: string | null;
  reason: string | null;
};
type Visit = { since: string | null; until: string; bingos: { game_id: string; game_title: string; user_id: string; player_name: string }[] };

let people: People;
const db = new pg.Client({ connectionString: localSupabase().DB_URL });

/** Fünf frische Konten; Tests, die die ganze Startseite prüfen, nehmen eigene, damit andere Spiele nicht stören. */
async function newPeople(): Promise<People> {
  const entries = await Promise.all(
    (['Tom', 'Anna', 'Ben', 'Carla', 'Dana'] as const).map(async (name) => {
      const email = uniqueEmail(name.toLowerCase());
      const id = await createAccount(email, name);
      return [name, { client: await signedInClient(email), id }] as const;
    }),
  );
  return Object.fromEntries(entries) as People;
}

beforeAll(async () => {
  await db.connect();
  people = await newPeople();
});

afterAll(() => db.end());

/** Zeitpunkt vor so vielen Minuten. */
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

const PROOFS = [['confirmation'], ['confirmation'], ['confirmation'], ['photo'], ['video'], ['photo', 'confirmation']];

/** Spiel von Tom mit Anna, Ben und Carla, noch nicht gestartet. */
async function preparedGame(who = people, title = 'Skiurlaub 2027'): Promise<string> {
  const gameId = await createGameFor(who.Tom.id, { size: 3, shuffle_per_player: false, title });
  await addTasks(gameId, fullBoard(3).map((task, index) => ({ ...task, proof_types: PROOFS[index] ?? ['none'] })));
  for (const name of ['Anna', 'Ben', 'Carla'] as const) await addPlayer(gameId, who[name].id);
  return gameId;
}

/** Dasselbe Spiel, vor zwei Tagen gestartet, damit Handy-Zeitpunkte davor liegen können. */
async function runningGame(who = people, title?: string): Promise<string> {
  const gameId = await preparedGame(who, title);
  const { error } = await adminClient().from('games').update({ started_at: ago(48 * 60) }).eq('id', gameId);
  if (error) throw error;
  return gameId;
}

async function taskId(gameId: string, cell: number): Promise<string> {
  const { data, error } = await adminClient().from('tasks').select('id').eq('game_id', gameId).eq('text', `Aufgabe ${cell}`).single();
  if (error) throw error;
  return (data as { id: string }).id;
}

type AskOptions = { witness?: string; phoneTime?: string };

/** „Um Bestätigung bitten“, mit allem, was die Datenbank antwortet. */
async function tryAsk(person: Person, gameId: string, cell = 1, { witness, phoneTime }: AskOptions = {}) {
  return person.client.rpc('request_confirmation', {
    task: await taskId(gameId, cell),
    ...(witness ? { witness } : {}),
    ...(phoneTime ? { phone_time: phoneTime } : {}),
  });
}

/** „Um Bestätigung bitten“, das klappen muss; liefert die Kennung der Anfrage. */
async function ask(person: Person, gameId: string, cell = 1, options: AskOptions = {}): Promise<string> {
  const { data, error } = await tryAsk(person, gameId, cell, options);
  expect(error).toBeNull();
  return data as string;
}

const confirm = (person: Person, request: string) => person.client.rpc('answer_request', { request, confirm: true });
const reject = (person: Person, request: string, reason?: string) =>
  person.client.rpc('answer_request', { request, confirm: false, ...(reason === undefined ? {} : { rejection_reason: reason }) });
const withdraw = (person: Person, request: string) => person.client.rpc('withdraw_request', { request });
const uncheck = async (person: Person, gameId: string, cell = 1) => person.client.rpc('uncheck_cell', { task: await taskId(gameId, cell) });

/** Offene Anfragen an diese Person in einem Spiel, wie „Bitte bestätigen“ sie zeigt. */
async function openFor(person: Person, gameId?: string): Promise<OpenRow[]> {
  const { data, error } = await person.client.rpc('open_requests', gameId ? { game: gameId } : {});
  if (error) throw error;
  return data as OpenRow[];
}

/** Anfragen auf dem Brett von `owner`, wie `viewer` sie sieht. */
async function onBoard(viewer: Person, gameId: string, owner = viewer): Promise<BoardRow[]> {
  const { data, error } = await viewer.client.rpc('board_confirmations', { game: gameId, player: owner.id });
  if (error) throw error;
  return data as BoardRow[];
}

async function cellRow(gameId: string, person: Person, cell = 1) {
  const { data } = await adminClient()
    .from('board_cells')
    .select('checked_at, arrived_at')
    .eq('user_id', person.id)
    .eq('task_id', await taskId(gameId, cell))
    .single();
  return data as { checked_at: string | null; arrived_at: string | null };
}

const isDone = async (gameId: string, person: Person, cell = 1) => (await cellRow(gameId, person, cell)).checked_at !== null;

/** Trägt Haken direkt ein, als wären sie vor `minutes` Minuten gemacht und angekommen. */
async function checked(gameId: string, person: Person, cells: number[], minutes: number, arrived = minutes) {
  const result = await db.query(
    `update public.board_cells b set checked_at = $3, arrived_at = $4 from public.tasks t
     where t.id = b.task_id and b.game_id = $1 and b.user_id = $2 and t.text = any ($5)`,
    [gameId, person.id, ago(minutes), ago(arrived), cells.map((cell) => `Aufgabe ${cell}`)],
  );
  expect(result.rowCount).toBe(cells.length);
}

async function leaderboard(gameId: string): Promise<{ display_name: string; bingos: number; done: number; won: boolean }[]> {
  const { data, error } = await people.Tom.client.rpc('leaderboard', { game: gameId });
  if (error) throw error;
  return data as { display_name: string; bingos: number; done: number; won: boolean }[];
}

const winner = async (gameId: string) => (await leaderboard(gameId)).find((row) => row.won)?.display_name ?? null;

describe('anfragen und antworten', () => {
  it('S21 Anna fragt mit Ben als Zeugen: Feld wartet; Ben, Tom und Carla sehen die Anfrage, nur Ben mit „Du warst dabei“', async () => {
    const { Tom, Anna, Ben, Carla } = people;
    const gameId = await runningGame();
    const request = await ask(Anna, gameId, 1, { witness: Ben.id });
    expect(await isDone(gameId, Anna)).toBe(false);
    expect(await onBoard(Anna, gameId)).toEqual([
      { task_id: await taskId(gameId, 1), request_id: request, status: 'open', witness_name: 'Ben', answered_by_name: null, reason: null },
    ]);
    const row = { id: request, game_id: gameId, game_title: 'Skiurlaub 2027', player_name: 'Anna', task_text: 'Aufgabe 1' };
    expect(await openFor(Ben, gameId)).toEqual([{ ...row, i_am_witness: true }]);
    expect(await openFor(Ben)).toContainEqual({ ...row, i_am_witness: true });
    for (const person of [Tom, Carla]) expect(await openFor(person, gameId)).toEqual([{ ...row, i_am_witness: false }]);
    expect(await openFor(Anna, gameId)).toEqual([]);
  });

  it('S22 Carla bestätigt (ohne Zeugin zu sein): erledigt, „Bestätigt von Carla“; es zählt der Zeitpunkt der Anfrage', async () => {
    const { Anna, Carla } = people;
    const gameId = await runningGame();
    const asked = ago(90);
    const request = await ask(Anna, gameId, 1, { phoneTime: asked });
    expect((await confirm(Carla, request)).error).toBeNull();
    const cell = await cellRow(gameId, Anna);
    expect(new Date(cell.checked_at!).toISOString()).toBe(asked);
    expect(Math.abs(Date.now() - Date.parse(cell.arrived_at!))).toBeLessThan(60_000);
    expect(await onBoard(Anna, gameId)).toMatchObject([{ status: 'confirmed', answered_by_name: 'Carla', reason: null }]);
    expect(await openFor(people.Ben, gameId)).toEqual([]);
  });

  it('auch der Ersteller bestätigt', async () => {
    const gameId = await runningGame();
    expect((await confirm(people.Tom, await ask(people.Anna, gameId))).error).toBeNull();
    expect(await isDone(gameId, people.Anna)).toBe(true);
  });

  it('ein Handy-Zeitpunkt vor dem Start oder in der Zukunft: Es zählt die Ankunft der Anfrage (wie #7, V24)', async () => {
    const gameId = await runningGame();
    for (const [cell, phoneTime] of [[1, ago(49 * 60)], [2, ago(-60)]] as const) {
      await confirm(people.Ben, await ask(people.Anna, gameId, cell, { phoneTime }));
      const row = await cellRow(gameId, people.Anna, cell);
      expect(row.checked_at).toBe(row.arrived_at);
      expect(Math.abs(Date.now() - Date.parse(row.checked_at!))).toBeLessThan(60_000);
    }
  });

  it('S23, S30 Ben lehnt mit Grund ab: Feld offen, Anna sieht Name und Grund und kann erneut anfragen', async () => {
    const { Anna, Ben, Carla } = people;
    const gameId = await runningGame();
    const first = await ask(Anna, gameId, 1, { witness: Ben.id });
    expect((await reject(Ben, first, ' zweiter am Lift ')).error).toBeNull();
    expect(await isDone(gameId, Anna)).toBe(false);
    expect(await onBoard(Anna, gameId)).toMatchObject([{ status: 'rejected', answered_by_name: 'Ben', reason: 'zweiter am Lift' }]);
    expect(await openFor(Carla, gameId)).toEqual([]);
    const second = await ask(Anna, gameId);
    expect(second).not.toBe(first);
    // Hinweis und Grund sind mit der neuen Anfrage weg.
    expect(await onBoard(Anna, gameId)).toMatchObject([{ status: 'open', witness_name: null, answered_by_name: null, reason: null }]);
    expect((await confirm(Carla, second)).error).toBeNull();
    expect(await isDone(gameId, Anna)).toBe(true);
  });

  it('S23 ohne Grund, auch nur Leerzeichen, steht keiner da', async () => {
    const gameId = await runningGame();
    await reject(people.Ben, await ask(people.Anna, gameId, 1));
    await reject(people.Ben, await ask(people.Anna, gameId, 2), '   ');
    expect((await onBoard(people.Anna, gameId)).map((row) => row.reason)).toEqual([null, null]);
  });

  it('S24 Anna zieht zurück: Feld offen, die Anfrage ist bei allen weg', async () => {
    const gameId = await runningGame();
    const request = await ask(people.Anna, gameId);
    expect((await withdraw(people.Anna, request)).error).toBeNull();
    expect(await onBoard(people.Anna, gameId)).toEqual([]);
    expect(await openFor(people.Ben, gameId)).toEqual([]);
    expect((await confirm(people.Ben, request)).error?.message).toBe('request_withdrawn');
    expect(await isDone(gameId, people.Anna)).toBe(false);
  });

  it('S25 „Doch nicht erledigt“ öffnet ein bestätigtes Feld: das Bingo fällt weg, Gewinner ist der Nächste, neue Anfrage nötig', async () => {
    const { Anna, Ben } = people;
    const gameId = await runningGame();
    await checked(gameId, Anna, [2, 3], 120);
    await checked(gameId, Ben, [1, 2, 3], 60);
    await confirm(Ben, await ask(Anna, gameId, 1, { phoneTime: ago(90) }));
    expect(await winner(gameId)).toBe('Anna');
    expect((await uncheck(Anna, gameId)).error).toBeNull();
    expect(await cellRow(gameId, Anna)).toEqual({ checked_at: null, arrived_at: null });
    expect(await onBoard(Anna, gameId)).toEqual([]);
    expect(await winner(gameId)).toBe('Ben');
    await ask(Anna, gameId);
    expect(await isDone(gameId, Anna)).toBe(false);
  });

  it('S26 eine spät bestätigte Anfrage zählt ab der Anfrage: Anna wird nachträglich Gewinnerin', async () => {
    const { Anna, Ben } = people;
    const gameId = await runningGame();
    await checked(gameId, Anna, [2, 3], 600);
    const request = await ask(Anna, gameId, 1, { phoneTime: ago(480) });
    await checked(gameId, Ben, [7, 8, 9], 240);
    expect(await winner(gameId)).toBe('Ben');
    await confirm(Ben, request);
    expect(await winner(gameId)).toBe('Anna');
  });

  it('S29, S32, G20 Ben hat bestätigt und wird entfernt oder tritt aus: Annas Feld bleibt erledigt, aber ohne seinen Namen', async () => {
    const ways = [
      (gameId: string) => people.Tom.client.rpc('remove_player', { game: gameId, player: people.Ben.id }),
      (gameId: string) => people.Ben.client.rpc('leave_game', { game: gameId }),
    ];
    for (const goes of ways) {
      const gameId = await runningGame();
      const own = await ask(people.Anna, gameId, 1);
      await confirm(people.Ben, own);
      await confirm(people.Carla, await ask(people.Anna, gameId, 2));
      const names = async () =>
        Object.fromEntries((await onBoard(people.Anna, gameId)).map((row) => [row.request_id === own ? 'von Ben' : 'von Carla', row.answered_by_name]));
      // Gegenprobe: Solange Ben mitspielt, steht sein Name da.
      expect(await names()).toEqual({ 'von Ben': 'Ben', 'von Carla': 'Carla' });
      expect((await goes(gameId)).error).toBeNull();
      expect(await isDone(gameId, people.Anna)).toBe(true);
      expect(await names()).toEqual({ 'von Ben': null, 'von Carla': 'Carla' });
      // Auch die Meldung bei einer erneuten Anfrage nennt ihn nicht, und gespeichert ist er dort nicht mehr.
      expect((await tryAsk(people.Anna, gameId)).error).toMatchObject({ message: 'already_confirmed', details: '' });
      const { data } = await adminClient().from('confirmation_requests').select('answered_by').eq('id', own).single();
      expect(data).toEqual({ answered_by: null });
      // Spielt er wieder mit, kommt der Name nicht zurück.
      await db.query('delete from public.removed_players where game_id = $1', [gameId]);
      await addPlayer(gameId, people.Ben.id);
      expect((await names())['von Ben']).toBeNull();
    }
  });

  it('S33, S34, G20, V35 Ben hat abgelehnt oder ist Zeuge und geht: sein Name ist weg, der Grund bleibt für Anna, die Anfrage läuft weiter', async () => {
    const ways = [
      (gameId: string) => people.Tom.client.rpc('remove_player', { game: gameId, player: people.Ben.id }),
      (gameId: string) => people.Ben.client.rpc('leave_game', { game: gameId }),
    ];
    for (const goes of ways) {
      const gameId = await runningGame();
      await reject(people.Ben, await ask(people.Anna, gameId, 1, { witness: people.Carla.id }), 'zweiter am Lift');
      const waiting = await ask(people.Anna, gameId, 2, { witness: people.Ben.id });
      const rows = async () => (await onBoard(people.Anna, gameId)).sort((a, b) => b.status.localeCompare(a.status));
      // Gegenprobe: Solange Ben mitspielt, steht sein Name da.
      expect(await rows()).toMatchObject([
        { status: 'rejected', answered_by_name: 'Ben', witness_name: 'Carla', reason: 'zweiter am Lift' },
        { status: 'open', witness_name: 'Ben' },
      ]);
      expect((await goes(gameId)).error).toBeNull();
      const without = [
        { status: 'rejected', answered_by_name: null, witness_name: 'Carla', reason: 'zweiter am Lift' },
        { status: 'open', witness_name: null },
      ];
      expect(await rows()).toMatchObject(without);
      const { data } = await adminClient().from('confirmation_requests').select('id').eq('game_id', gameId)
        .or(`answered_by.eq.${people.Ben.id},witness_id.eq.${people.Ben.id}`);
      expect(data).toEqual([]);
      expect((await onBoard(people.Carla, gameId, people.Anna)).map((row) => row.reason)).toEqual([null]);
      await db.query('delete from public.removed_players where game_id = $1', [gameId]);
      await addPlayer(gameId, people.Ben.id);
      expect(await rows()).toMatchObject(without);
      expect((await confirm(people.Carla, waiting)).error).toBeNull();
      expect(await isDone(gameId, people.Anna, 2)).toBe(true);
    }
  });

  it('S29 löscht jemand sein Konto, bleibt das von ihm bestätigte Feld erledigt, ohne Namen', async () => {
    const gameId = await runningGame();
    const email = uniqueEmail('gast');
    const guest = { id: await createAccount(email, 'Gast'), client: await signedInClient(email) };
    await addPlayer(gameId, guest.id);
    await confirm(guest, await ask(people.Anna, gameId, 1, { witness: guest.id }));
    expect((await adminClient().auth.admin.deleteUser(guest.id)).error).toBeNull();
    expect(await isDone(gameId, people.Anna)).toBe(true);
    expect(await onBoard(people.Anna, gameId)).toMatchObject([{ status: 'confirmed', answered_by_name: null, witness_name: null }]);
  });

  it('„Bitte bestätigen“: zuerst wo ich Zeuge bin, dann die ältesten, aus allen Spielen', async () => {
    const own = await newPeople();
    const first = await runningGame(own, 'Skiurlaub 2027');
    const second = await runningGame(own, 'Hüttenabend');
    await ask(own.Anna, first, 1, { phoneTime: ago(30) });
    await ask(own.Carla, second, 2, { phoneTime: ago(300) });
    await ask(own.Tom, first, 3, { phoneTime: ago(10), witness: own.Ben.id });
    await ask(own.Anna, second, 1, { phoneTime: ago(60), witness: own.Ben.id });
    expect((await openFor(own.Ben)).map((row) => `${row.player_name} ${row.game_title} ${row.i_am_witness}`)).toEqual([
      'Anna Hüttenabend true',
      'Tom Skiurlaub 2027 true',
      'Carla Hüttenabend false',
      'Anna Skiurlaub 2027 false',
    ]);
  });
});

describe('Konto löschen, wenn Anfragen einen Zeugen haben (#126)', () => {
  const deleteAccount = async (person: Person) => expect((await adminClient().auth.admin.deleteUser(person.id)).error).toBeNull();

  /** Was von einem Spiel und seinem Ersteller noch in der Datenbank steht. */
  async function leftOf(gameId: string, creator: Person) {
    const { rows } = await db.query(
      `select (select count(*)::int from auth.users where id = $2) as accounts,
        (select count(*)::int from public.games where id = $1) as games,
        (select count(*)::int from public.players where game_id = $1) as players,
        (select count(*)::int from public.confirmation_requests where game_id = $1) as requests`,
      [gameId, creator.id],
    );
    return rows[0] as Record<'accounts' | 'games' | 'players' | 'requests', number>;
  }
  const nothing = { accounts: 0, games: 0, players: 0, requests: 0 };

  /** Zeuge und Antwortende, wie gespeichert. */
  async function stored(request: string) {
    const { data, error } = await adminClient().from('confirmation_requests').select('status, witness_id, answered_by').eq('id', request).single();
    if (error) throw error;
    return data;
  }

  it('S85 Ben ist Zeuge, Carla bestätigt: Toms Konto lässt sich löschen, Spiel und Anfrage sind weg', async () => {
    const own = await newPeople();
    const gameId = await runningGame(own);
    expect((await confirm(own.Carla, await ask(own.Anna, gameId, 1, { witness: own.Ben.id }))).error).toBeNull();
    expect(await leftOf(gameId, own.Tom)).toEqual({ accounts: 1, games: 1, players: 4, requests: 1 });
    await deleteAccount(own.Tom);
    expect(await leftOf(gameId, own.Tom)).toEqual(nothing);
  });

  it('S86 dazu eine offene, eine vom Zeugen bestätigte und eine von jemand anderem abgelehnte Anfrage: alles ist weg', async () => {
    const own = await newPeople();
    const gameId = await runningGame(own);
    await ask(own.Anna, gameId, 1, { witness: own.Ben.id });
    expect((await confirm(own.Ben, await ask(own.Anna, gameId, 2, { witness: own.Ben.id }))).error).toBeNull();
    expect((await reject(own.Carla, await ask(own.Anna, gameId, 3, { witness: own.Ben.id }), 'zweiter am Lift')).error).toBeNull();
    expect((await confirm(own.Ben, await ask(own.Carla, gameId, 1, { witness: own.Anna.id }))).error).toBeNull();
    expect((await leftOf(gameId, own.Tom)).requests).toBe(4);
    await deleteAccount(own.Tom);
    expect(await leftOf(gameId, own.Tom)).toEqual(nothing);
  });

  it('S86 auch wenn Tom selbst Zeuge war, geantwortet oder gefragt hat', async () => {
    const own = await newPeople();
    const gameId = await runningGame(own);
    expect((await confirm(own.Tom, await ask(own.Anna, gameId, 1, { witness: own.Tom.id }))).error).toBeNull();
    expect((await confirm(own.Carla, await ask(own.Anna, gameId, 2, { witness: own.Tom.id }))).error).toBeNull();
    expect((await reject(own.Tom, await ask(own.Anna, gameId, 3, { witness: own.Ben.id }))).error).toBeNull();
    expect((await confirm(own.Carla, await ask(own.Tom, gameId, 1, { witness: own.Ben.id }))).error).toBeNull();
    await deleteAccount(own.Tom);
    expect(await leftOf(gameId, own.Tom)).toEqual(nothing);
  });

  it('G77 tritt erst Carla aus, dann Ben, verschwindet jeweils nur der eigene Name; Annas Feld bleibt erledigt', async () => {
    const gameId = await runningGame();
    const request = await ask(people.Anna, gameId, 1, { witness: people.Ben.id });
    await confirm(people.Carla, request);
    expect(await stored(request)).toEqual({ status: 'confirmed', witness_id: people.Ben.id, answered_by: people.Carla.id });
    expect((await people.Carla.client.rpc('leave_game', { game: gameId })).error).toBeNull();
    expect(await stored(request)).toEqual({ status: 'confirmed', witness_id: people.Ben.id, answered_by: null });
    expect((await people.Ben.client.rpc('leave_game', { game: gameId })).error).toBeNull();
    expect(await stored(request)).toEqual({ status: 'confirmed', witness_id: null, answered_by: null });
    expect(await isDone(gameId, people.Anna)).toBe(true);
  });

  it('G78 wird Carlas Konto gelöscht, bleibt das Spiel, ihr Name verschwindet und Annas Feld bleibt erledigt', async () => {
    const own = await newPeople();
    const gameId = await runningGame(own);
    const request = await ask(own.Anna, gameId, 1, { witness: own.Ben.id });
    await confirm(own.Carla, request);
    await deleteAccount(own.Carla);
    expect(await leftOf(gameId, own.Tom)).toEqual({ accounts: 1, games: 1, players: 3, requests: 1 });
    expect(await stored(request)).toEqual({ status: 'confirmed', witness_id: own.Ben.id, answered_by: null });
    expect(await isDone(gameId, own.Anna)).toBe(true);
  });

  it('G79 Tom hat auch in Bens Spiel geantwortet: Bens Spiel bleibt, dort verschwindet nur Toms Name, das Feld bleibt erledigt', async () => {
    const own = await newPeople();
    const toms = await runningGame(own);
    await confirm(own.Carla, await ask(own.Anna, toms, 1, { witness: own.Ben.id }));
    const bens = await runningGame({ ...own, Tom: own.Ben, Ben: own.Tom }, 'Bens Spiel');
    const request = await ask(own.Anna, bens, 1, { witness: own.Carla.id });
    await confirm(own.Tom, request);
    expect(await stored(request)).toEqual({ status: 'confirmed', witness_id: own.Carla.id, answered_by: own.Tom.id });
    await deleteAccount(own.Tom);
    expect(await leftOf(toms, own.Tom)).toEqual(nothing);
    expect(await leftOf(bens, own.Ben)).toEqual({ accounts: 1, games: 1, players: 3, requests: 1 });
    expect(await stored(request)).toEqual({ status: 'confirmed', witness_id: own.Carla.id, answered_by: null });
    expect(await isDone(bens, own.Anna)).toBe(true);
  });
});

describe('verboten', () => {
  it('V26 Anna beantwortet ihre eigene Anfrage nicht und nennt sich nicht selbst als Zeugin', async () => {
    const gameId = await runningGame();
    const request = await ask(people.Anna, gameId);
    expect((await confirm(people.Anna, request)).error?.message).toBe('not_allowed');
    expect((await reject(people.Anna, request)).error?.message).toBe('not_allowed');
    expect(await isDone(gameId, people.Anna)).toBe(false);
    expect((await tryAsk(people.Anna, gameId, 2, { witness: people.Anna.id })).error?.message).toBe('witness_not_player');
    // Gegenprobe: Ben darf.
    expect((await confirm(people.Ben, request)).error).toBeNull();
  });

  it('V27 Dana, ein entfernter Ben und Unangemeldete sehen keine Anfragen und beantworten nichts', async () => {
    const gameId = await runningGame();
    const request = await ask(people.Anna, gameId, 1, { witness: people.Ben.id });
    await people.Tom.client.rpc('remove_player', { game: gameId, player: people.Ben.id });
    for (const person of [people.Dana, people.Ben]) {
      expect(await openFor(person, gameId)).toEqual([]);
      expect((await openFor(person)).filter((row) => row.game_id === gameId)).toEqual([]);
      expect(await onBoard(person, gameId, people.Anna)).toEqual([]);
      expect((await confirm(person, request)).error?.message).toBe('not_allowed');
      expect((await reject(person, request)).error?.message).toBe('not_allowed');
      expect((await withdraw(person, request)).error?.message).toBe('not_allowed');
      expect((await tryAsk(person, gameId)).error?.message).toBe('not_allowed');
    }
    const anonymous = { client: anonymousClient(), id: '' };
    expect(reason((await anonymous.client.rpc('open_requests')).error)).toBe('42501');
    expect(reason((await confirm(anonymous, request)).error)).toBe('42501');
    expect(await openFor(people.Carla, gameId)).toHaveLength(1);
  });

  it('nur Anna zieht ihre Anfrage zurück', async () => {
    const gameId = await runningGame();
    const request = await ask(people.Anna, gameId);
    expect((await withdraw(people.Ben, request)).error?.message).toBe('not_allowed');
    expect((await withdraw(people.Tom, request)).error?.message).toBe('not_allowed');
    expect(await openFor(people.Carla, gameId)).toHaveLength(1);
  });

  it('V28 Ben nimmt eine gegebene Bestätigung nicht zurück, auch Tom nicht', async () => {
    const gameId = await runningGame();
    const request = await ask(people.Anna, gameId);
    await confirm(people.Ben, request);
    for (const person of [people.Ben, people.Tom]) {
      const { error } = await reject(person, request, 'doch nicht');
      expect(error).toMatchObject({ message: 'already_confirmed', details: 'Ben' });
      expect((await uncheck(person, gameId)).error).toBeNull(); // betrifft nur das eigene, offene Feld
    }
    expect((await withdraw(people.Anna, request)).error).toMatchObject({ message: 'already_confirmed', details: 'Ben' });
    expect(await isDone(gameId, people.Anna)).toBe(true);
  });

  it('V29 vor dem Start und nach dem Ende keine neue Anfrage; ein bestätigtes Feld öffnet dann auch niemand mehr', async () => {
    const prepared = await preparedGame();
    expect((await tryAsk(people.Anna, prepared)).error?.message).toBe('game_not_started');
    const gameId = await runningGame();
    await confirm(people.Ben, await ask(people.Anna, gameId, 2));
    await people.Tom.client.rpc('end_game', { game: gameId });
    expect((await tryAsk(people.Anna, gameId)).error?.message).toBe('game_ended');
    expect((await uncheck(people.Anna, gameId, 2)).error?.message).toBe('game_ended');
  });

  it('V31 Zeuge nur aus den Mitspielern dieses Spiels', async () => {
    const gameId = await runningGame();
    expect((await tryAsk(people.Anna, gameId, 1, { witness: people.Dana.id })).error?.message).toBe('witness_not_player');
    expect(await onBoard(people.Anna, gameId)).toEqual([]);
  });

  it('V32 Felder ohne Nachweis, mit Foto oder Video gehen nicht per Anfrage; mehrere Nachweise: mehrere-nachweise.test.ts (#50)', async () => {
    const gameId = await runningGame();
    for (const cell of [4, 5, 7]) {
      expect((await tryAsk(people.Anna, gameId, cell)).error?.message, String(cell)).toBe('confirmation_not_allowed');
    }
    // Und umgekehrt: ein Feld mit Bestätigung nicht mit „Erledigt“ (#6, V17).
    const checkedDirectly = await people.Anna.client.rpc('check_cell', { task: await taskId(gameId, 1) });
    expect(checkedDirectly.error?.message).toBe('proof_required');
  });

  it('V33 den Grund einer Ablehnung bekommen Carla, Tom und auch Ben nicht; nur Anna', async () => {
    const gameId = await runningGame();
    const request = await ask(people.Anna, gameId);
    await reject(people.Ben, request, 'streng geheim');
    for (const person of [people.Carla, people.Tom, people.Ben]) {
      expect(await onBoard(person, gameId, people.Anna)).toEqual([]);
      const answer = await confirm(person, request);
      expect(answer.error).toMatchObject({ message: 'already_rejected', details: 'Ben' });
      expect(JSON.stringify(answer)).not.toContain('geheim');
      expect(reason((await person.client.from('confirmation_requests').select('*')).error)).toBe('42501');
    }
    expect((await onBoard(people.Anna, gameId))[0]?.reason).toBe('streng geheim');
  });

  it('auf Annas Brett sehen andere nur, dass ein Feld wartet: ohne Zeuge und ohne Namen', async () => {
    const gameId = await runningGame();
    await ask(people.Anna, gameId, 1, { witness: people.Ben.id });
    expect(await onBoard(people.Carla, gameId, people.Anna)).toMatchObject([
      { status: 'open', witness_name: null, answered_by_name: null, reason: null },
    ]);
  });

  it('niemand liest oder ändert Anfragen und Besuche direkt in den Tabellen', async () => {
    const { rows } = await db.query(`
      select table_name, grantee, privilege_type from information_schema.role_table_grants
      where table_schema = 'public' and table_name in ('confirmation_requests', 'last_visits') and grantee in ('anon', 'authenticated')`);
    expect(rows).toEqual([]);
    const { rows: tables } = await db.query(`
      select relname, relrowsecurity from pg_class where oid in ('public.confirmation_requests'::regclass, 'public.last_visits'::regclass)`);
    expect(tables).toHaveLength(2);
    expect(tables.every((row: { relrowsecurity: boolean }) => row.relrowsecurity)).toBe(true);
  });

  it('die Hilfsfunktionen sind über die Schnittstelle nicht aufrufbar', async () => {
    const { rows } = await db.query(`
      select p.proname as name, has_function_privilege('authenticated', p.oid, 'execute')
        or has_function_privilege('anon', p.oid, 'execute') as allowed
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname in ('full_lines', 'grace_end', 'grace_has_ended', 'lock_request', 'own_open_cell', 'refuse_if_answered')
      order by p.proname`);
    expect(rows).toEqual(
      ['full_lines', 'grace_end', 'grace_has_ended', 'lock_request', 'own_open_cell', 'refuse_if_answered'].map((name) => ({ name, allowed: false })),
    );
  });
});

describe('Nachfrist', () => {
  it('S27 nach dem Ende lässt sich eine Anfrage noch bestätigen, ablehnen und zurückziehen', async () => {
    const gameId = await runningGame();
    const requests = [await ask(people.Anna, gameId, 1), await ask(people.Anna, gameId, 2), await ask(people.Anna, gameId, 3)];
    await people.Tom.client.rpc('end_game', { game: gameId });
    expect(await openFor(people.Ben, gameId)).toHaveLength(3);
    expect((await confirm(people.Ben, requests[0]!)).error).toBeNull();
    expect((await reject(people.Ben, requests[1]!)).error).toBeNull();
    expect((await withdraw(people.Anna, requests[2]!)).error).toBeNull();
    expect(await isDone(gameId, people.Anna, 1)).toBe(true);
    expect((await leaderboard(gameId)).find((row) => row.display_name === 'Anna')?.done).toBe(1);
  });

  it('V30 nach der Nachfrist verfällt die Anfrage: niemand sieht oder beantwortet sie, das Feld bleibt offen', async () => {
    const gameId = await runningGame();
    const request = await ask(people.Anna, gameId);
    await endGame(gameId, 2);
    expect(await openFor(people.Ben, gameId)).toEqual([]);
    expect((await confirm(people.Ben, request)).error?.message).toBe('request_expired');
    expect((await reject(people.Ben, request)).error?.message).toBe('request_expired');
    expect((await withdraw(people.Anna, request)).error?.message).toBe('request_expired');
    expect(await isDone(gameId, people.Anna)).toBe(false);
    expect(await onBoard(people.Anna, gameId)).toMatchObject([{ status: 'expired' }]);
    expect(await onBoard(people.Ben, gameId, people.Anna)).toEqual([]);
  });

  it('endet um 12:00 Uhr deutscher Zeit am Tag nach dem Spielende, auch bei Zeitumstellung', async () => {
    const graceEnd = async (game: Record<string, unknown>) => {
      const { rows } = await db.query('select public.grace_end(jsonb_populate_record(null::public.games, $1)) as ends', [
        JSON.stringify({ started_at: '2027-03-01T08:00:00Z', ...game }),
      ]);
      return (rows[0] as { ends: Date | null }).ends?.toISOString() ?? null;
    };
    expect(await graceEnd({ ends_on: '2027-03-12' })).toBe('2027-03-13T11:00:00.000Z');
    expect(await graceEnd({ ends_on: '2027-03-27' })).toBe('2027-03-28T10:00:00.000Z');
    // Von Hand beendet um 23:30 UTC, in Deutschland also schon am nächsten Tag; das Enddatum zählt dann nicht.
    expect(await graceEnd({ ended_at: '2027-03-05T23:30:00Z', ends_on: '2027-03-12' })).toBe('2027-03-07T11:00:00.000Z');
    expect(await graceEnd({})).toBeNull();
  });
});

describe('Grenzfälle', () => {
  it('ein zweites Anfragen (Doppeltipp, zwei Geräte) bleibt dieselbe Anfrage mit dem ersten Zeitpunkt; der Zeuge ist der letzte', async () => {
    const gameId = await runningGame();
    const first = await ask(people.Anna, gameId, 1, { phoneTime: ago(90) });
    expect(await ask(people.Anna, gameId, 1, { witness: people.Ben.id })).toBe(first);
    expect(await onBoard(people.Anna, gameId)).toMatchObject([{ request_id: first, witness_name: 'Ben' }]);
    await confirm(people.Ben, first);
    expect(Date.parse((await cellRow(gameId, people.Anna)).checked_at!)).toBeLessThan(Date.now() - 80 * 60_000);
  });

  it('eine Anfrage zu einem schon bestätigten Feld ändert nichts und sagt, wer bestätigt hat', async () => {
    const gameId = await runningGame();
    await confirm(people.Carla, await ask(people.Anna, gameId));
    expect((await tryAsk(people.Anna, gameId)).error).toMatchObject({ message: 'already_confirmed', details: 'Carla' });
    expect(await isDone(gameId, people.Anna)).toBe(true);
  });

  it('dieselbe Antwort noch einmal (Funkloch, Doppeltipp) ist kein Fehler', async () => {
    const gameId = await runningGame();
    const [one, two] = [await ask(people.Anna, gameId, 1), await ask(people.Anna, gameId, 2)];
    await confirm(people.Ben, one);
    expect((await confirm(people.Ben, one)).error).toBeNull();
    await reject(people.Ben, two, 'nein');
    expect((await reject(people.Ben, two, 'anders')).error).toBeNull();
    expect((await onBoard(people.Anna, gameId)).find((row) => row.status === 'rejected')?.reason).toBe('nein');
  });

  /**
   * Hält Annas Feld kurz gesperrt, damit mehrere Anfragen wirklich gleichzeitig warten, und lässt sie dann los. Ohne
   * `allWait` darf eine auch vorher fertig werden, weil sie die Sperre nicht braucht; die übrigen warten trotzdem.
   */
  async function atOnce<T>(gameId: string, calls: ((holding: pg.Client) => PromiseLike<T>)[], { allWait = true } = {}): Promise<T[]> {
    const holding = new pg.Client({ connectionString: localSupabase().DB_URL });
    await holding.connect();
    try {
      await holding.query('begin');
      await holding.query('select 1 from public.board_cells where game_id = $1 and user_id = $2 for update', [gameId, people.Anna.id]);
      // `then` schickt die Anfragen sofort ab; ohne liefen sie erst beim `await` unten los.
      let open = calls.length;
      const running = calls.map((call) =>
        Promise.resolve(
          call(holding).then((result) => {
            open -= 1;
            return result;
          }),
        ),
      );
      await untilBlocked(holding, () => (allWait ? calls.length : open));
      await holding.query('commit');
      return await Promise.all(running);
    } finally {
      await holding.end();
    }
  }

  it('G15 Ben lehnt ab und Carla bestätigt gleichzeitig: genau eine Antwort zählt, die andere erfährt, wer schneller war', async () => {
    for (let round = 0; round < 3; round += 1) {
      const gameId = await runningGame();
      const request = await ask(people.Anna, gameId);
      const [rejected, confirmed] = await atOnce(gameId, [() => reject(people.Ben, request, 'nein'), () => confirm(people.Carla, request)]);
      if (rejected!.error) {
        expect(rejected!.error).toMatchObject({ message: 'already_confirmed', details: 'Carla' });
        expect(confirmed!.error).toBeNull();
      } else {
        expect(confirmed!.error).toMatchObject({ message: 'already_rejected', details: 'Ben' });
      }
      expect(await isDone(gameId, people.Anna)).toBe(confirmed!.error === null);
    }
  });

  it('G16 Carla bestätigt, während Anna zurückzieht: was zuerst ankommt, zählt', async () => {
    for (let round = 0; round < 3; round += 1) {
      const gameId = await runningGame();
      const request = await ask(people.Anna, gameId);
      const [withdrawn, confirmed] = await atOnce(gameId, [() => withdraw(people.Anna, request), () => confirm(people.Carla, request)]);
      if (withdrawn!.error) {
        expect(withdrawn!.error).toMatchObject({ message: 'already_confirmed', details: 'Carla' });
        expect(confirmed!.error).toBeNull();
      } else {
        expect(confirmed!.error?.message).toBe('request_withdrawn');
      }
      expect(await isDone(gameId, people.Anna)).toBe(confirmed!.error === null);
    }
  });

  it('Tom entfernt Ben, während Ben bestätigt: Kommt die Bestätigung zuerst, zählt sie; sonst wird sie abgelehnt (#37, G4)', async () => {
    for (let round = 0; round < 3; round += 1) {
      const gameId = await runningGame();
      const request = await ask(people.Anna, gameId);
      // In der ersten Runde kommt Toms Entfernen sicher an, während Bens Bestätigung noch läuft; danach ist die Reihenfolge frei.
      const collide = round === 0;
      const [removed, confirmed] = await atOnce(
        gameId,
        [
          async (holding) => {
            if (collide) await untilBlocked(holding);
            return people.Tom.client.rpc('remove_player', { game: gameId, player: people.Ben.id });
          },
          () => confirm(people.Ben, request),
        ],
        { allWait: collide },
      );
      if (collide) expect(confirmed!.error).toBeNull();
      expect(removed!.error).toBeNull();
      if (confirmed!.error) expect(confirmed!.error.message).toBe('not_allowed');
      expect(await isDone(gameId, people.Anna)).toBe(confirmed!.error === null);
    }
  });

  it('G18 die Datenbank hält sehr lange Gründe ab, falls jemand die App umgeht', async () => {
    const gameId = await runningGame();
    const request = await ask(people.Anna, gameId);
    expect(reason((await reject(people.Ben, request, 'x'.repeat(5000))).error)).toBe('reason_only_when_rejected');
    expect(await openFor(people.Carla, gameId)).toHaveLength(1);
  });

  it('G19 Anna wird entfernt, während ihre Anfrage offen ist: bei allen weg, und niemand bestätigt sie mehr', async () => {
    const gameId = await runningGame();
    const request = await ask(people.Anna, gameId);
    await people.Tom.client.rpc('remove_player', { game: gameId, player: people.Anna.id });
    expect(await openFor(people.Ben, gameId)).toEqual([]);
    expect((await confirm(people.Ben, request)).error?.message).toBe('request_withdrawn');
  });
});

describe('Neu seit deinem letzten Besuch', () => {
  const visit = async (person: Person, since?: string): Promise<Visit> => {
    const { data, error } = await person.client.rpc('new_bingos', since ? { seen_since: since } : {});
    if (error) throw error;
    return data as Visit;
  };
  const mark = async (person: Person, until: string) => expect((await person.client.rpc('mark_visit', { seen_until: until })).error).toBeNull();
  const lines = ({ bingos }: Visit) => bingos.map((bingo) => `${bingo.player_name} · ${bingo.game_title}`);

  it('S28 Annas Bingo steht einmal da, beim nächsten Öffnen nicht mehr; das eigene nie', async () => {
    const own = await newPeople();
    const gameId = await runningGame(own);
    // Beim allerersten Öffnen gibt es keinen letzten Besuch, also auch nichts Neues.
    await checked(gameId, own.Carla, [7, 8, 9], 60);
    const first = await visit(own.Ben);
    expect(first).toMatchObject({ since: null, bingos: [] });
    await mark(own.Ben, first.until);
    // Zwei Reihen auf einmal bleiben eine Zeile.
    await checked(gameId, own.Anna, [1, 2, 3, 4, 7], 0);
    await checked(gameId, own.Ben, [1, 2, 3], 0);
    const second = await visit(own.Ben);
    expect(second.bingos).toEqual([{ game_id: gameId, game_title: 'Skiurlaub 2027', user_id: own.Anna.id, player_name: 'Anna' }]);
    // Ging die Antwort im Funkloch verloren, ist der Besuch nicht vermerkt, und das Bingo steht weiter da.
    expect(lines(await visit(own.Ben))).toEqual(['Anna · Skiurlaub 2027']);
    await mark(own.Ben, second.until);
    expect(lines(await visit(own.Ben))).toEqual([]);
    // Zurück aus einem Spiel zur Startseite, ohne die App neu zu öffnen: Die App fragt mit dem alten Zeitpunkt.
    expect(lines(await visit(own.Ben, second.since!))).toEqual(['Anna · Skiurlaub 2027']);
  });

  it('S26, S28 zählt, wann das Bingo entstand: Annas alte Anfrage, nach meinem Besuch bestätigt, ist neu', async () => {
    const own = await newPeople();
    const gameId = await runningGame(own);
    await checked(gameId, own.Anna, [2, 3], 600);
    const request = await ask(own.Anna, gameId, 1, { phoneTime: ago(480) });
    await mark(own.Ben, (await visit(own.Ben)).until);
    await confirm(own.Carla, request);
    expect(lines(await visit(own.Ben))).toEqual(['Anna · Skiurlaub 2027']);
  });

  it('ein Haken, der auf eine Sperre wartet, während Ben die Startseite öffnet, fehlt ihm danach nicht', async () => {
    const own = await newPeople();
    const gameId = await runningGame(own);
    await checked(gameId, own.Anna, [7, 8], 60);
    await mark(own.Ben, (await visit(own.Ben)).until);
    const task = await taskId(gameId, 9);
    const holding = new pg.Client({ connectionString: localSupabase().DB_URL });
    await holding.connect();
    try {
      await holding.query('begin');
      await holding.query('select 1 from public.games where id = $1 for update', [gameId]);
      const checking = Promise.resolve(own.Anna.client.rpc('check_cell', { task }).then((result) => result));
      await expect
        .poll(async () => {
          const { rows } = await db.query(
            "select 1 from pg_stat_activity where wait_event_type = 'Lock' and query ilike '%check_cell%'",
          );
          return rows.length;
        })
        .toBeGreaterThan(0);
      const during = await visit(own.Ben);
      expect(during.bingos).toEqual([]);
      await mark(own.Ben, during.until);
      await holding.query('commit');
      expect((await checking).error).toBeNull();
    } finally {
      await holding.end();
    }
    expect(lines(await visit(own.Ben))).toEqual(['Anna · Skiurlaub 2027']);
  });

  it('nur noch bestehende Bingos: Nimmt Anna den Haken zurück, steht nichts da', async () => {
    const own = await newPeople();
    const gameId = await runningGame(own);
    await mark(own.Ben, (await visit(own.Ben)).until);
    await checked(gameId, own.Anna, [7, 8, 9], 0);
    expect(lines(await visit(own.Ben))).toHaveLength(1);
    await uncheck(own.Anna, gameId, 8);
    expect(lines(await visit(own.Ben))).toEqual([]);
  });

  it('wer nicht (mehr) im Spiel ist, erfährt nichts von Bingos dort, auch nicht mit eigenem Zeitpunkt', async () => {
    const own = await newPeople();
    const gameId = await runningGame(own);
    await checked(gameId, own.Anna, [7, 8, 9], 0);
    await own.Tom.client.rpc('remove_player', { game: gameId, player: own.Ben.id });
    for (const person of [own.Dana, own.Ben]) expect(lines(await visit(person, ago(600)))).toEqual([]);
    expect(lines(await visit(own.Carla, ago(600)))).toEqual(['Anna · Skiurlaub 2027']);
  });

  it('V34 niemand fragt ab, wann Anna zuletzt da war, oder setzt es für sie; ihr eigener geht nicht in die Zukunft oder zurück', async () => {
    const own = await newPeople();
    await runningGame(own);
    await mark(own.Anna, (await visit(own.Anna)).until);
    const stored = async () => (await db.query('select visited_at from public.last_visits where user_id = $1', [own.Anna.id])).rows as { visited_at: Date }[];
    const before = await stored();
    expect(before).toHaveLength(1);
    for (const person of [own.Ben, own.Tom]) {
      expect(reason((await person.client.from('last_visits').select('*')).error)).toBe('42501');
      expect(reason((await person.client.from('last_visits').upsert({ user_id: own.Anna.id, visited_at: ago(0) })).error)).toBe('42501');
      await mark(person, ago(0));
    }
    expect(await stored()).toEqual(before);
    await mark(own.Anna, ago(600));
    expect(await stored()).toEqual(before);
    await mark(own.Anna, ago(-600));
    expect((await stored())[0]!.visited_at.getTime()).toBeLessThan(Date.now() + 5000);
    expect(reason((await anonymousClient().rpc('mark_visit', { seen_until: ago(0) })).error)).toBe('42501');
  });

  it('S31 mit Annas Konto ist auch der Zeitpunkt ihres letzten Besuchs weg', async () => {
    const own = await newPeople();
    await mark(own.Anna, (await visit(own.Anna)).until);
    expect((await adminClient().auth.admin.deleteUser(own.Anna.id)).error).toBeNull();
    expect((await db.query('select 1 from public.last_visits where user_id = $1', [own.Anna.id])).rows).toEqual([]);
  });
});

describe('unverändert', () => {
  it('ein Feld ohne Nachweis hakt Anna weiter selbst ab und nimmt es zurück (#6)', async () => {
    const gameId = await preparedGame();
    await startGame(gameId);
    const task = await taskId(gameId, 7);
    expect((await people.Anna.client.rpc('check_cell', { task })).error).toBeNull();
    expect(await isDone(gameId, people.Anna, 7)).toBe(true);
    expect((await uncheck(people.Anna, gameId, 7)).error).toBeNull();
    expect(await isDone(gameId, people.Anna, 7)).toBe(false);
  });

  it('„Doch nicht erledigt“ lässt eine wartende Anfrage stehen', async () => {
    const gameId = await runningGame();
    await ask(people.Anna, gameId);
    await uncheck(people.Anna, gameId);
    expect(await onBoard(people.Anna, gameId)).toMatchObject([{ status: 'open' }]);
  });
});
