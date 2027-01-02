// Bingo, Gewinner, Rangliste und Spielende über die Datenbank-Schnittstelle (Issue #7, Szenarien S10–S20, V20–V25, G11,
// G13). Läuft gegen die lokale Supabase (`npm run db:start`); Tom, Anna, Ben, Carla, Dana und alle Adressen sind
// erfunden. Meist auf einem 3×3-Brett ohne eigene Anordnung: „Aufgabe 1“ bis „Aufgabe 3“ sind die erste Zeile usw.
import type { SupabaseClient } from '@supabase/supabase-js';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fullLines } from '../../src/lib/bingoRules';
import {
  addPlayer,
  addTasks,
  adminClient,
  anonymousClient,
  berlinDate,
  createAccount,
  createGameFor,
  endGame,
  fullBoard,
  localSupabase,
  signedInClient,
  uniqueEmail,
} from '../support/local-supabase';
import { reason } from '../support/refusal';

type Row = { user_id: string; display_name: string; place: number; bingos: number; done: number; won: boolean };

const people = {} as Record<'Tom' | 'Anna' | 'Ben' | 'Carla' | 'Dana', { client: SupabaseClient; id: string }>;
const db = new pg.Client({ connectionString: localSupabase().DB_URL });

beforeAll(async () => {
  await db.connect();
  await Promise.all(
    (['Tom', 'Anna', 'Ben', 'Carla', 'Dana'] as const).map(async (name) => {
      const email = uniqueEmail(name.toLowerCase());
      const id = await createAccount(email, name);
      people[name] = { client: await signedInClient(email), id };
    }),
  );
});

afterAll(() => db.end());

/** Ein laufendes Spiel von Tom mit Anna, Ben und Carla, vor zwei Tagen gestartet, damit Haken davor liegen können. */
async function runningGame(fields: Record<string, unknown> = {}): Promise<string> {
  const gameId = await createGameFor(people.Tom.id, { size: 3, shuffle_per_player: false, ...fields });
  await addTasks(gameId, fullBoard((fields.size as number | undefined) ?? 3, { freeCell: Boolean(fields.free_cell) }));
  for (const name of ['Anna', 'Ben', 'Carla'] as const) await addPlayer(gameId, people[name].id);
  const { error } = await adminClient().from('games').update({ started_at: ago(48 * 60) }).eq('id', gameId);
  if (error) throw error;
  return gameId;
}

/** Zeitpunkt vor so vielen Minuten. */
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

/** Trägt Haken direkt ein, mit Handy-Zeitpunkt und Ankunft (beide in Minuten vor jetzt), als wären sie so angekommen. */
async function checked(gameId: string, name: keyof typeof people, cells: number[], minutesAgo: number, arrived = minutesAgo) {
  const result = await db.query(
    `update public.board_cells b set checked_at = $3, arrived_at = $4 from public.tasks t
     where t.id = b.task_id and b.game_id = $1 and b.user_id = $2 and t.text = any ($5)`,
    [gameId, people[name].id, ago(minutesAgo), ago(arrived), cells.map((cell) => `Aufgabe ${cell}`)],
  );
  expect(result.rowCount).toBe(cells.length);
}

async function taskId(gameId: string, cell: number): Promise<string> {
  const { data, error } = await adminClient().from('tasks').select('id').eq('game_id', gameId).eq('text', `Aufgabe ${cell}`).single();
  if (error) throw error;
  return (data as { id: string }).id;
}

async function check(name: keyof typeof people, gameId: string, cell: number, phoneTime?: string) {
  const task = await taskId(gameId, cell);
  return people[name].client.rpc('check_cell', phoneTime ? { task, phone_time: phoneTime } : { task });
}

const uncheck = async (name: keyof typeof people, gameId: string, cell: number) =>
  people[name].client.rpc('uncheck_cell', { task: await taskId(gameId, cell) });

const end = (name: keyof typeof people, gameId: string) => people[name].client.rpc('end_game', { game: gameId });

/** Die Rangliste, wie diese Person sie sieht. */
async function leaderboard(gameId: string, viewer: keyof typeof people = 'Anna'): Promise<Row[]> {
  const { data, error } = await people[viewer].client.rpc('leaderboard', { game: gameId });
  if (error) throw error;
  return data as Row[];
}

/** Kurzform je Zeile, z. B. „1. Anna 2/5“ (Bingos/Felder). */
const short = (rows: Row[]) => rows.map((row) => `${row.place}. ${row.display_name} ${row.bingos}/${row.done}`);
const winners = (rows: Row[]) => rows.filter((row) => row.won).map((row) => row.display_name);

async function gameRow(gameId: string) {
  const { data } = await adminClient().from('games').select('started_at, ended_at').eq('id', gameId).single();
  return data as { started_at: string | null; ended_at: string | null };
}

async function cellRow(gameId: string, name: keyof typeof people, cell: number) {
  const { data } = await adminClient()
    .from('board_cells')
    .select('checked_at, arrived_at')
    .eq('user_id', people[name].id)
    .eq('task_id', await taskId(gameId, cell))
    .single();
  return data as { checked_at: string | null; arrived_at: string | null };
}

describe('Bingo und Gewinner', () => {
  it('S10 Annas Haken macht eine Zeile voll: alle Mitspieler sehen sie als Gewinnerin mit 1 Bingo', async () => {
    const gameId = await runningGame();
    await check('Anna', gameId, 4);
    await check('Anna', gameId, 5);
    expect(winners(await leaderboard(gameId))).toEqual([]);
    expect((await check('Anna', gameId, 6)).error).toBeNull();
    for (const viewer of ['Tom', 'Anna', 'Ben'] as const) {
      const rows = await leaderboard(gameId, viewer);
      expect(winners(rows)).toEqual(['Anna']);
      expect(rows[0]).toMatchObject({ display_name: 'Anna', place: 1, bingos: 1, done: 3 });
      expect(rows).toHaveLength(4);
    }
  });

  it('S11 Ben hat später auch ein Bingo, sogar mehr davon: Anna bleibt Gewinnerin', async () => {
    const gameId = await runningGame();
    await checked(gameId, 'Anna', [1, 5, 9], 120);
    await checked(gameId, 'Ben', [1, 2, 3, 4, 7], 60);
    const rows = await leaderboard(gameId);
    expect(winners(rows)).toEqual(['Anna']);
    expect(short(rows)).toEqual(['1. Ben 2/5', '2. Anna 1/3', '3. Tom 0/0', '3. Carla 0/0']);
  });

  it('S12 Anna nimmt einen Haken zurück: Ben ist Gewinner und bleibt es nach Annas neuem Bingo', async () => {
    const gameId = await runningGame();
    await checked(gameId, 'Anna', [1, 2, 3], 120);
    await checked(gameId, 'Ben', [1, 2, 3], 60);
    expect(winners(await leaderboard(gameId))).toEqual(['Anna']);
    expect((await uncheck('Anna', gameId, 2)).error).toBeNull();
    expect(winners(await leaderboard(gameId))).toEqual(['Ben']);
    expect(await cellRow(gameId, 'Anna', 2)).toEqual({ checked_at: null, arrived_at: null });
    await check('Anna', gameId, 2);
    const rows = await leaderboard(gameId);
    expect(winners(rows)).toEqual(['Ben']);
    expect(rows.find((row) => row.display_name === 'Anna')?.bingos).toBe(1);
  });

  it('S10 Zeitpunkt eines Bingos ist der schließende Haken, nicht der erste', async () => {
    const gameId = await runningGame();
    await checked(gameId, 'Anna', [1, 2], 300);
    await checked(gameId, 'Anna', [3], 30);
    await checked(gameId, 'Ben', [7, 8, 9], 60);
    expect(winners(await leaderboard(gameId))).toEqual(['Ben']);
  });

  it('S14 ein Haken schließt Zeile und Diagonale zugleich: 2 Bingos', async () => {
    const gameId = await runningGame();
    await checked(gameId, 'Anna', [1, 4, 6, 9], 60);
    expect((await leaderboard(gameId))[0]).toMatchObject({ bingos: 0, done: 4 });
    await check('Anna', gameId, 5);
    expect((await leaderboard(gameId))[0]).toMatchObject({ display_name: 'Anna', bingos: 2, done: 5, won: true });
  });

  it('S15 das Freifeld zählt in der Reihe und bei den Feldern mit', async () => {
    const gameId = await runningGame({ free_cell: true });
    await checked(gameId, 'Anna', [4, 6], 60);
    const rows = await leaderboard(gameId);
    expect(short(rows)).toEqual(['1. Anna 1/3', '2. Tom 0/1', '2. Ben 0/1', '2. Carla 0/1']);
    expect(winners(rows)).toEqual(['Anna']);
  });

  it('S19 der Gewinner wird entfernt: Gewinner ist das früheste Bingo der Übrigen, die Rangliste ohne ihn', async () => {
    const gameId = await runningGame();
    await checked(gameId, 'Ben', [1, 2, 3], 120);
    await checked(gameId, 'Carla', [1, 2, 3], 90);
    await checked(gameId, 'Anna', [1, 2, 3], 60);
    expect(winners(await leaderboard(gameId))).toEqual(['Ben']);
    expect((await people.Tom.client.rpc('remove_player', { game: gameId, player: people.Ben.id })).error).toBeNull();
    const rows = await leaderboard(gameId);
    expect(winners(rows)).toEqual(['Carla']);
    expect(rows.map((row) => row.display_name)).toEqual(['Carla', 'Anna', 'Tom']);
  });

  it('G11 früherer Handy-Zeitpunkt gewinnt, auch wenn er später ankommt; bei gleichem die frühere Ankunft', async () => {
    const gameId = await runningGame();
    await checked(gameId, 'Ben', [1, 2, 3], 60, 60);
    await checked(gameId, 'Anna', [1, 2, 3], 61, 10);
    expect(winners(await leaderboard(gameId))).toEqual(['Anna']);
    const same = ago(60);
    const set = `update public.board_cells set checked_at = $3, arrived_at = $4 where game_id = $1 and user_id = $2 and checked_at is not null`;
    await db.query(set, [gameId, people.Anna.id, same, ago(30)]);
    await db.query(set, [gameId, people.Ben.id, same, ago(31)]);
    expect(winners(await leaderboard(gameId))).toEqual(['Ben']);
    await db.query(set, [gameId, people.Ben.id, same, ago(29)]);
    expect(winners(await leaderboard(gameId))).toEqual(['Anna']);
  });

  it('App und Datenbank zählen dieselben Reihen, bei jeder Brettgröße, mit und ohne Freifeld', async () => {
    for (const [size, freeCell] of [[3, true], [4, false], [5, true], [6, false], [7, false], [7, true]] as const) {
      const gameId = await runningGame({ size, free_cell: freeCell, shuffle_per_player: true });
      // Fast volle Bretter, damit es viele Reihen gibt; welche Felder offen bleiben, ist zufällig.
      await db.query(
        `update public.board_cells set checked_at = now(), arrived_at = now() where game_id = $1 and random() < 0.85`,
        [gameId],
      );
      const { data } = await adminClient().from('board_cells').select('user_id, task_id, row_index, column_index, checked_at').eq('game_id', gameId);
      const cells = data as { user_id: string; task_id: string; row_index: number; column_index: number; checked_at: string | null }[];
      for (const row of await leaderboard(gameId)) {
        const own = cells
          .filter((cell) => cell.user_id === row.user_id)
          .map((cell) => ({ taskId: cell.task_id, row: cell.row_index, column: cell.column_index, checkedAt: cell.checked_at }));
        expect(row.bingos, `${size}×${size}`).toBe(fullLines(own, size, freeCell).length);
      }
    }
  });
});

describe('Rangliste', () => {
  it('erst Bingos, dann Felder', async () => {
    const gameId = await runningGame();
    await checked(gameId, 'Anna', [1, 2, 4, 6, 9], 120);
    await checked(gameId, 'Ben', [1, 2, 3], 60);
    await checked(gameId, 'Carla', [1, 2], 180);
    expect(short(await leaderboard(gameId))).toEqual(['1. Ben 1/3', '2. Anna 0/5', '3. Carla 0/2', '4. Tom 0/0']);
  });

  it('S13 Gleichstand: wer den jüngsten Haken früher hat, steht vorn; bei völligem Gleichstand derselbe Platz', async () => {
    const gameId = await runningGame();
    await checked(gameId, 'Ben', [1], 300);
    await checked(gameId, 'Ben', [2], 60);
    await checked(gameId, 'Carla', [1, 2], 120);
    expect(short(await leaderboard(gameId))).toEqual(['1. Carla 0/2', '2. Ben 0/2', '3. Tom 0/0', '3. Anna 0/0']);
  });

  it('vor dem Start gibt es keine Rangliste', async () => {
    const gameId = await createGameFor(people.Tom.id, { size: 3 });
    expect(await leaderboard(gameId, 'Tom')).toEqual([]);
  });
});

describe('Spielende', () => {
  it('S16 Tom beendet: nichts lässt sich mehr abhaken oder zurücknehmen, ändern oder beitreten; die Rangliste bleibt', async () => {
    const gameId = await runningGame({ ends_on: berlinDate(5) });
    await checked(gameId, 'Anna', [1, 2, 3], 60);
    const { data: invite } = await adminClient().from('game_invites').select('code').eq('game_id', gameId).single();
    expect((await end('Tom', gameId)).error).toBeNull();
    expect((await gameRow(gameId)).ended_at).not.toBeNull();
    // V22
    expect((await check('Anna', gameId, 4)).error?.message).toBe('game_ended');
    expect((await uncheck('Anna', gameId, 1)).error?.message).toBe('game_ended');
    const { client: tom } = people.Tom;
    expect((await tom.from('games').update({ title: 'Neu' }).eq('id', gameId)).error?.message).toBe('game_ended');
    expect((await tom.from('games').update({ ends_on: berlinDate(9) }).eq('id', gameId)).error?.message).toBe('game_ended');
    expect((await tom.from('tasks').update({ text: 'Neu' }).eq('id', await taskId(gameId, 1))).error?.message).toBe('game_ended');
    expect((await tom.rpc('remove_player', { game: gameId, player: people.Ben.id })).error?.message).toBe('game_ended');
    expect((await people.Ben.client.rpc('leave_game', { game: gameId })).error?.message).toBe('game_ended');
    const joined = await people.Dana.client.rpc('join_game', { invite_code: (invite as { code: string }).code });
    expect(joined.data).toEqual({ status: 'ended' });
    expect(winners(await leaderboard(gameId, 'Ben'))).toEqual(['Anna']);
  });

  it('S17 am Enddatum läuft das Spiel noch, am Tag danach ist es von selbst beendet', async () => {
    const gameId = await runningGame();
    const setEndDate = (days: number) =>
      db.query(`begin; set local session_replication_role = replica;
        update public.games set ends_on = '${berlinDate(days)}' where id = '${gameId}'; commit`);
    await setEndDate(0);
    expect((await check('Anna', gameId, 1)).error).toBeNull();
    await setEndDate(-1);
    expect((await check('Anna', gameId, 2)).error?.message).toBe('game_ended');
    // Beenden auf einer noch offenen Seite: kein Fehler, das Ende bleibt das Enddatum.
    expect((await end('Tom', gameId)).error).toBeNull();
    expect((await gameRow(gameId)).ended_at).toBeNull();
  });

  it('S18, S20 „Meine Spiele“ bekommt Gewinner bzw. Sieger nach Punkten beendeter Spiele, laufender nicht', async () => {
    const withBingo = await runningGame();
    await checked(withBingo, 'Anna', [1, 2, 3], 60);
    const withoutBingo = await runningGame();
    await checked(withoutBingo, 'Ben', [1, 2], 60);
    const tied = await runningGame();
    // Völliger Gleichstand mit je einem Feld; ohne ein einziges Feld gewinnt seit #186 niemand.
    await db.query("update public.board_cells set checked_at = $2, arrived_at = $2 where game_id = $1 and row_index = 0 and column_index = 0", [tied, ago(60)]);
    const running = await runningGame();
    await checked(running, 'Anna', [1, 2, 3], 60);
    await end('Tom', withBingo);
    await end('Tom', withoutBingo);
    await endGame(tied, 2);
    const { data, error } = await people.Carla.client.rpc('game_winners');
    expect(error).toBeNull();
    const of = (gameId: string) =>
      (data as { game_id: string; display_name: string; by_points: boolean }[])
        .filter((row) => row.game_id === gameId)
        .map((row) => [row.display_name, row.by_points]);
    expect(of(withBingo)).toEqual([['Anna', false]]);
    expect(of(withoutBingo)).toEqual([['Ben', true]]);
    expect(of(tied)).toEqual([['Tom', true], ['Anna', true], ['Ben', true], ['Carla', true]]);
    expect(of(running)).toEqual([]);
  });

  /** Wen „Meine Spiele“ für ein Spiel nennt. */
  async function namedWinners(gameId: string) {
    const { data, error } = await people.Carla.client.rpc('game_winners');
    expect(error).toBeNull();
    return (data as { game_id: string; display_name: string }[]).filter((row) => row.game_id === gameId).map((row) => row.display_name);
  }

  it('S188, G203, G204 hat niemand ein Feld erledigt, gibt es keinen Sieger, auch nicht mit Freifeld; ein Feld genügt', async () => {
    const empty = await runningGame();
    const onlyFreeCell = await runningGame({ free_cell: true });
    const oneCell = await runningGame({ free_cell: true });
    await checked(oneCell, 'Ben', [1], 60);
    for (const gameId of [empty, onlyFreeCell, oneCell]) await endGame(gameId, 2);
    expect(await namedWinners(empty)).toEqual([]);
    expect(await namedWinners(onlyFreeCell)).toEqual([]);
    expect(await namedWinners(oneCell)).toEqual(['Ben']);
    // Die Rangliste selbst bleibt, wie sie war.
    expect(short(await leaderboard(empty))).toEqual(['1. Tom 0/0', '1. Anna 0/0', '1. Ben 0/0', '1. Carla 0/0']);
  });

  it('G205 trifft in der Nachfrist doch noch ein Haken ein, gilt der Sieger nach Punkten', async () => {
    const gameId = await runningGame();
    await db.query('update public.games set ended_at = $2 where id = $1', [gameId, ago(1)]);
    expect(await namedWinners(gameId)).toEqual([]);
    expect((await check('Ben', gameId, 1, ago(30))).error).toBeNull();
    expect(await namedWinners(gameId)).toEqual(['Ben']);
  });

  it('ein Spiel in Vorbereitung lässt sich nicht beenden', async () => {
    const gameId = await createGameFor(people.Tom.id, { size: 3 });
    expect((await end('Tom', gameId)).error?.message).toBe('game_not_started');
    expect((await gameRow(gameId)).ended_at).toBeNull();
  });
});

describe('Handy-Zeitpunkt', () => {
  it('ein Haken zählt ab seinem Zeitpunkt auf dem Handy; die Ankunft steht daneben', async () => {
    const gameId = await runningGame();
    const phoneTime = ago(90);
    const { data, error } = await check('Anna', gameId, 1, phoneTime);
    expect(error).toBeNull();
    expect(new Date(data as string).toISOString()).toBe(phoneTime);
    const row = await cellRow(gameId, 'Anna', 1);
    expect(new Date(row.checked_at!).toISOString()).toBe(phoneTime);
    expect(Math.abs(Date.now() - Date.parse(row.arrived_at!))).toBeLessThan(60_000);
  });

  it('V24 vor dem Spielstart oder in der Zukunft: Es zählt die Ankunft', async () => {
    const gameId = await runningGame();
    for (const [cell, phoneTime] of [[1, ago(49 * 60)], [2, ago(-60)], [3, '-infinity'], [4, 'infinity']] as const) {
      expect((await check('Anna', gameId, cell, phoneTime)).error).toBeNull();
      const row = await cellRow(gameId, 'Anna', cell);
      expect(row.checked_at, phoneTime).toBe(row.arrived_at);
      expect(Math.abs(Date.now() - Date.parse(row.checked_at!)), phoneTime).toBeLessThan(60_000);
    }
  });

  it('ein zweites Abhaken mit früherem Handy-Zeitpunkt ändert nichts', async () => {
    const gameId = await runningGame();
    await check('Anna', gameId, 1);
    const before = await cellRow(gameId, 'Anna', 1);
    await check('Anna', gameId, 1, ago(600));
    expect(await cellRow(gameId, 'Anna', 1)).toEqual(before);
  });
});

describe('verboten', () => {
  it('V20 nur Tom beendet: nicht Anna, nicht Dana, nicht ohne Anmeldung', async () => {
    const gameId = await runningGame();
    expect((await end('Anna', gameId)).error?.message).toBe('not_allowed');
    expect((await end('Dana', gameId)).error?.message).toBe('not_allowed');
    expect(reason((await anonymousClient().rpc('end_game', { game: gameId })).error)).toBe('42501');
    expect((await gameRow(gameId)).ended_at).toBeNull();
    expect((await check('Anna', gameId, 1)).error).toBeNull();
  });

  it('V21 ein beendetes Spiel lässt sich nicht wieder öffnen oder ein zweites Mal beenden', async () => {
    const gameId = await runningGame();
    await end('Tom', gameId);
    const before = await gameRow(gameId);
    const { client: tom } = people.Tom;
    expect(reason((await tom.from('games').update({ ended_at: null }).eq('id', gameId)).error)).toBe('42501');
    await tom.rpc('start_game', { game: gameId });
    expect((await end('Tom', gameId)).error).toBeNull();
    expect(await gameRow(gameId)).toEqual(before);
  });

  it('V23 Dana, eine Entfernte und Unangemeldete sehen weder Rangliste noch Gewinner', async () => {
    const gameId = await runningGame();
    await checked(gameId, 'Anna', [1, 2, 3], 60);
    await people.Tom.client.rpc('remove_player', { game: gameId, player: people.Carla.id });
    await end('Tom', gameId);
    for (const name of ['Dana', 'Carla'] as const) {
      expect(await leaderboard(gameId, name)).toEqual([]);
      const { data } = await people[name].client.rpc('game_winners');
      expect((data as { game_id: string }[]).filter((row) => row.game_id === gameId)).toEqual([]);
    }
    expect(reason((await anonymousClient().rpc('leaderboard', { game: gameId })).error)).toBe('42501');
    expect(reason((await anonymousClient().rpc('game_winners')).error)).toBe('42501');
  });

  it('V25 niemand setzt Haken-Zeitpunkte oder das Ende direkt in den Tabellen', async () => {
    const gameId = await runningGame();
    await check('Anna', gameId, 1);
    const before = await cellRow(gameId, 'Anna', 1);
    const { client: anna, id } = people.Anna;
    expect(reason((await anna.from('board_cells').update({ checked_at: ago(600), arrived_at: ago(600) }).eq('user_id', id)).error)).toBe('42501');
    expect(reason((await people.Tom.client.from('games').update({ ended_at: ago(1) }).eq('id', gameId)).error)).toBe('42501');
    expect(reason((await people.Tom.client.from('games').insert({ title: 'Fertig', size: 3, ended_at: ago(1) })).error)).toBe('42501');
    expect(await cellRow(gameId, 'Anna', 1)).toEqual(before);
    expect((await gameRow(gameId)).ended_at).toBeNull();
  });
});

describe('Beenden und Abhaken gleichzeitig (G13)', () => {
  /** Eine eigene Verbindung als diese Person, mit offener Transaktion, um einen Schritt mittendrin anzuhalten. */
  async function sessionAs(name: keyof typeof people): Promise<pg.Client> {
    const client = new pg.Client({ connectionString: localSupabase().DB_URL });
    await client.connect();
    await client.query('begin');
    await client.query('set local role authenticated');
    await client.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: people[name].id, role: 'authenticated' }),
    ]);
    return client;
  }

  /** Führt `sql` aus und schließt ab; liefert den Fehler, statt ihn zu werfen. */
  async function finish(client: pg.Client, sql: string, values: unknown[] = []): Promise<string | null> {
    try {
      await client.query(sql, values);
      await client.query('commit');
      return null;
    } catch (error) {
      return (error as Error).message;
    } finally {
      await client.end();
    }
  }

  async function untilWaiting(client: pg.Client): Promise<void> {
    const pid = (client as unknown as { processID: number }).processID;
    for (let tries = 0; tries < 60; tries += 1) {
      const { rows } = await db.query("select wait_event_type = 'Lock' as waiting from pg_stat_activity where pid = $1", [pid]);
      if ((rows[0] as { waiting: boolean } | undefined)?.waiting) return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error('Die zweite Verbindung wartet nicht auf die erste.');
  }

  it('kommt das Ende zuerst, wartet Annas Haken und wird abgelehnt', async () => {
    const gameId = await runningGame();
    const task = await taskId(gameId, 1);
    const ending = await sessionAs('Tom');
    await ending.query('select public.end_game($1)', [gameId]);
    const checking = await sessionAs('Anna');
    const result = finish(checking, 'select public.check_cell($1)', [task]);
    await untilWaiting(checking);
    expect(await finish(ending, 'select 1')).toBeNull();
    expect(await result).toBe('game_ended');
    expect((await cellRow(gameId, 'Anna', 1)).checked_at).toBeNull();
  });

  it('kommt Annas Haken zuerst, zählt er, und das Ende liegt danach', async () => {
    const gameId = await runningGame();
    const checking = await sessionAs('Anna');
    await checking.query('select public.check_cell($1)', [await taskId(gameId, 1)]);
    const ending = await sessionAs('Tom');
    const result = finish(ending, 'select public.end_game($1)', [gameId]);
    await untilWaiting(ending);
    expect(await finish(checking, 'select 1')).toBeNull();
    expect(await result).toBeNull();
    const { arrived_at: arrived } = await cellRow(gameId, 'Anna', 1);
    expect(Date.parse((await gameRow(gameId)).ended_at!)).toBeGreaterThanOrEqual(Date.parse(arrived!));
  });

  it('zwei Mitspieler haken gleichzeitig ab, ohne aufeinander zu warten', async () => {
    const gameId = await runningGame();
    const annas = await sessionAs('Anna');
    await annas.query('select public.check_cell($1)', [await taskId(gameId, 1)]);
    expect((await check('Ben', gameId, 1)).error).toBeNull();
    expect(await finish(annas, 'select 1')).toBeNull();
  });
});
