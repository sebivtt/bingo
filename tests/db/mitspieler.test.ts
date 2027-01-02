// Mitspieler verwalten über die Datenbank-Schnittstelle (Issue #37, Szenarien M1, M2, M4–M6, V7–V12, G4).
// Läuft gegen die lokale Supabase (`npm run db:start`); Tom, Anna, Ben, Carla und alle Adressen sind erfunden.
// M3 (Bestätigungen) prüft bestaetigung.test.ts (#8, S29), M7 (Gewinner) bingo.test.ts (#7, S19); die Regel dazu steht in
// docs/entscheidungen.md.
import type { SupabaseClient } from '@supabase/supabase-js';
import pg from 'pg';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  addPlayer,
  addTasks,
  adminClient,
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

type Listed = { user_id: string; display_name: string; removed: boolean };

let tomId: string;
let annaId: string;
let benId: string;
let tom: SupabaseClient;
let anna: SupabaseClient;
let ben: SupabaseClient;
let carla: SupabaseClient;

/** Ein frisch angemeldetes Konto mit Namen; liefert Zugang und Kennung. */
async function account(name: string): Promise<{ client: SupabaseClient; id: string }> {
  const email = uniqueEmail(name.toLowerCase());
  const id = await createAccount(email, name);
  return { client: await signedInClient(email), id };
}

async function codeOf(gameId: string): Promise<string> {
  const { data, error } = await adminClient().from('game_invites').select('code').eq('game_id', gameId).single();
  if (error) throw error;
  return (data as { code: string }).code;
}

async function playersOf(gameId: string): Promise<string[]> {
  const { data } = await adminClient().from('players').select('user_id').eq('game_id', gameId);
  return ((data ?? []) as { user_id: string }[]).map((row) => row.user_id).sort();
}

async function removedOf(gameId: string): Promise<string[]> {
  const { data } = await adminClient().from('removed_players').select('user_id').eq('game_id', gameId);
  return ((data ?? []) as { user_id: string }[]).map((row) => row.user_id);
}

/** Die Liste „Mitspieler“ (und beim Ersteller „Entfernt“), wie sie die angemeldete Person sieht. */
async function listed(client: SupabaseClient, gameId: string): Promise<Listed[]> {
  const { data, error } = await client.rpc('list_players', { game: gameId });
  if (error) throw error;
  return data as Listed[];
}

async function rpc(client: SupabaseClient, name: string, args: Record<string, unknown>) {
  return client.rpc(name, args);
}

/** Ein Spiel von Tom mit Anna und Ben als Mitspielern. */
async function gameWithAnnaAndBen(fields: Record<string, unknown> = {}): Promise<string> {
  const gameId = await createGameFor(tomId, fields);
  await addPlayer(gameId, annaId);
  await addPlayer(gameId, benId);
  return gameId;
}

beforeAll(async () => {
  ({ client: tom, id: tomId } = await account('Tom'));
  ({ client: anna, id: annaId } = await account('Anna'));
  ({ client: ben, id: benId } = await account('Ben'));
  ({ client: carla } = await account('Carla'));
}, 60_000);

describe('Mitspieler sehen', () => {
  it('M1 Anna sieht die Namen aller Mitspieler, ohne Mail-Adressen und ohne „Entfernt“', async () => {
    const gameId = await gameWithAnnaAndBen();
    const rows = await listed(anna, gameId);
    expect(rows.map((row) => row.display_name).sort()).toEqual(['Anna', 'Ben', 'Tom']);
    expect(rows.every((row) => !row.removed)).toBe(true);
    // Nur Kennung, Name und ob entfernt; eine Mail-Adresse gibt es in der Antwort nicht.
    expect(Object.keys(rows[0] ?? {}).sort()).toEqual(['display_name', 'removed', 'user_id']);
    const { data } = await anna.from('profiles').select('display_name').eq('id', benId);
    expect(data).toEqual([{ display_name: 'Ben' }]);
  });

  it('Gegenprobe zu M1: Namen von Leuten aus keinem gemeinsamen Spiel sieht niemand', async () => {
    // Eigene Konten, weil Anna, Ben und Carla in anderen Tests gemeinsame Spiele bekommen.
    const ella = await account('Ella');
    const finn = await account('Finn');
    const gameId = await createGameFor(ella.id);
    await addPlayer(gameId, annaId);
    expect((await anna.from('profiles').select('display_name').eq('id', ella.id)).data).toEqual([{ display_name: 'Ella' }]);
    expect((await anna.from('profiles').select('display_name').eq('id', finn.id)).data).toEqual([]);
    expect((await finn.client.from('profiles').select('display_name').eq('id', ella.id)).data).toEqual([]);
  });

  it('Fremde sehen die Mitspielerliste eines Spiels nicht', async () => {
    const gameId = await gameWithAnnaAndBen();
    expect(await listed(carla, gameId)).toEqual([]);
  });
});

describe('entfernen und wieder zulassen (erlaubt)', () => {
  it('M2 Tom entfernt Ben: Ben ist kein Mitspieler mehr und steht bei Tom unter „Entfernt“', async () => {
    const gameId = await gameWithAnnaAndBen();
    expect((await rpc(tom, 'remove_player', { game: gameId, player: benId })).error).toBeNull();
    expect(await playersOf(gameId)).toEqual([annaId, tomId].sort());
    expect(await removedOf(gameId)).toEqual([benId]);
    expect(await listed(tom, gameId)).toContainEqual({ user_id: benId, display_name: 'Ben', removed: true });
    // Anna sieht Ben weder als Mitspieler noch unter „Entfernt“.
    expect((await listed(anna, gameId)).map((row) => row.user_id)).not.toContain(benId);
  });

  it('M2 Entfernen geht auch, während das Spiel läuft', async () => {
    const gameId = await gameWithAnnaAndBen();
    await startGame(gameId);
    expect((await rpc(tom, 'remove_player', { game: gameId, player: benId })).error).toBeNull();
    expect(await playersOf(gameId)).not.toContain(benId);
  });

  it('M4 Tom lässt Ben wieder zu; Ben tritt mit dem Link neu bei', async () => {
    const gameId = await gameWithAnnaAndBen();
    await rpc(tom, 'remove_player', { game: gameId, player: benId });
    expect((await rpc(tom, 'readmit_player', { game: gameId, player: benId })).error).toBeNull();
    expect(await removedOf(gameId)).toEqual([]);
    // Wieder zulassen macht noch nicht zum Mitspieler; erst „Beitreten“.
    expect(await playersOf(gameId)).not.toContain(benId);
    const { data } = await ben.rpc('join_game', { invite_code: await codeOf(gameId) });
    expect(data).toEqual({ status: 'joined', game_id: gameId });
    expect(await playersOf(gameId)).toContain(benId);
  });

  it('M6 Tom erneuert Link und Code: der alte gilt nicht mehr, wer dabei ist, bleibt dabei, der neue gilt', async () => {
    const gameId = await gameWithAnnaAndBen();
    const oldCode = await codeOf(gameId);
    const { data: newCode, error } = await rpc(tom, 'renew_invite', { game: gameId });
    expect(error).toBeNull();
    expect(newCode).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(newCode).not.toBe(oldCode);
    expect(await codeOf(gameId)).toBe(newCode);
    expect(await playersOf(gameId)).toEqual([annaId, benId, tomId].sort());
    expect((await carla.rpc('join_game', { invite_code: newCode })).data).toEqual({ status: 'joined', game_id: gameId });
  });
});

describe('austreten (erlaubt)', () => {
  it('M5 Anna tritt aus und kann mit dem Link wieder beitreten', async () => {
    const gameId = await gameWithAnnaAndBen({ ends_on: null });
    await startGame(gameId);
    expect((await rpc(anna, 'leave_game', { game: gameId })).error).toBeNull();
    expect(await playersOf(gameId)).not.toContain(annaId);
    expect(await removedOf(gameId)).toEqual([]);
    expect((await anna.from('games').select('id').eq('id', gameId)).data).toEqual([]);
    const { data } = await anna.rpc('join_game', { invite_code: await codeOf(gameId) });
    expect(data).toEqual({ status: 'joined', game_id: gameId });
  });

  it('M5 nach dem Austreten sieht Anna nichts mehr vom Spiel: Aufgaben, Bretter, Mitspieler, Namen', async () => {
    // Eigene Konten, weil Tom und Anna in anderen Tests noch gemeinsame Spiele haben.
    const [{ id: creatorId }, { client: leaver, id: leaverId }] = [await account('Tom'), await account('Anna')];
    const gameId = await createGameFor(creatorId, { size: 3 });
    await addPlayer(gameId, leaverId);
    await addTasks(gameId, fullBoard(3));
    await startGame(gameId);
    const seen = async () => ({
      games: (await leaver.from('games').select('id')).data?.length,
      tasks: (await leaver.from('tasks').select('id')).data?.length,
      cells: (await leaver.from('board_cells').select('task_id')).data?.length,
      players: (await leaver.from('players').select('user_id')).data?.length,
      listed: (await listed(leaver, gameId)).length,
      creatorName: (await leaver.from('profiles').select('display_name').eq('id', creatorId)).data,
    });
    expect(await seen()).toEqual({ games: 1, tasks: 9, cells: 18, players: 2, listed: 2, creatorName: [{ display_name: 'Tom' }] });
    expect((await rpc(leaver, 'leave_game', { game: gameId })).error).toBeNull();
    expect(await seen()).toEqual({ games: 0, tasks: 0, cells: 0, players: 0, listed: 0, creatorName: [] });
  });
});

describe('verboten', () => {
  it('V7 Ben (entfernt) öffnet den noch gültigen Link: Meldung „entfernt“, kein Beitritt, keine Angaben zum Spiel', async () => {
    const gameId = await gameWithAnnaAndBen();
    await rpc(tom, 'remove_player', { game: gameId, player: benId });
    const code = await codeOf(gameId);
    expect((await ben.rpc('invite_preview', { invite_code: code })).data).toEqual({ status: 'removed' });
    expect((await ben.rpc('join_game', { invite_code: code })).data).toEqual({ status: 'removed' });
    expect(reason((await ben.from('players').insert({ game_id: gameId, user_id: benId })).error)).toBe('42501');
    expect(await playersOf(gameId)).not.toContain(benId);
  });

  it('V7 der Hinweis „entfernt“ gilt auch nach dem Erneuern des Links mit dem neuen Code', async () => {
    const gameId = await gameWithAnnaAndBen();
    await rpc(tom, 'remove_player', { game: gameId, player: benId });
    const { data: newCode } = await rpc(tom, 'renew_invite', { game: gameId });
    expect((await ben.rpc('join_game', { invite_code: newCode })).data).toEqual({ status: 'removed' });
  });

  it('V8 Anna kann niemanden entfernen, wieder zulassen oder den Link erneuern, auch nicht direkt', async () => {
    const gameId = await gameWithAnnaAndBen();
    const oldCode = await codeOf(gameId);
    expect(reason((await rpc(anna, 'remove_player', { game: gameId, player: benId })).error)).toBe('not_allowed');
    expect(reason((await rpc(anna, 'renew_invite', { game: gameId })).error)).toBe('not_allowed');
    await rpc(tom, 'remove_player', { game: gameId, player: benId });
    expect(reason((await rpc(anna, 'readmit_player', { game: gameId, player: benId })).error)).toBe('not_allowed');
    // Direkt an den Tabellen vorbei an den Funktionen: weder löschen noch eintragen.
    await anna.from('players').delete().eq('game_id', gameId).eq('user_id', tomId);
    await anna.from('removed_players').delete().eq('game_id', gameId);
    expect(reason((await anna.from('removed_players').insert({ game_id: gameId, user_id: tomId })).error)).toBe('42501');
    expect((await anna.from('removed_players').select('user_id').eq('game_id', gameId)).data).toEqual([]);
    expect(await playersOf(gameId)).toEqual([annaId, tomId].sort());
    expect(await removedOf(gameId)).toEqual([benId]);
    expect(await codeOf(gameId)).toBe(oldCode);
  });

  it('V8 Fremde (Carla) können weder entfernen, wieder zulassen noch erneuern', async () => {
    const gameId = await gameWithAnnaAndBen();
    expect(reason((await rpc(carla, 'remove_player', { game: gameId, player: benId })).error)).toBe('not_allowed');
    expect(reason((await rpc(carla, 'renew_invite', { game: gameId })).error)).toBe('not_allowed');
    expect(reason((await rpc(carla, 'leave_game', { game: gameId })).error)).toBe('not_allowed');
    expect(await playersOf(gameId)).toEqual([annaId, benId, tomId].sort());
    // Gegenprobe: Tom darf es.
    expect((await rpc(tom, 'remove_player', { game: gameId, player: benId })).error).toBeNull();
  });

  it('V9 Tom kann sich nicht selbst entfernen und nicht austreten', async () => {
    const gameId = await gameWithAnnaAndBen();
    expect(reason((await rpc(tom, 'remove_player', { game: gameId, player: tomId })).error)).toBe('creator_stays');
    expect(reason((await rpc(tom, 'leave_game', { game: gameId })).error)).toBe('creator_stays');
    expect(await playersOf(gameId)).toContain(tomId);
    expect(await removedOf(gameId)).toEqual([]);
    // Gegenprobe: Anna darf austreten.
    expect((await rpc(anna, 'leave_game', { game: gameId })).error).toBeNull();
  });

  it('Tom kann niemanden auf „Entfernt“ setzen, der gar nicht mitspielt (sonst sähe er fremde Namen)', async () => {
    const gameId = await gameWithAnnaAndBen();
    const stranger = await account('Gerd');
    expect(reason((await rpc(tom, 'remove_player', { game: gameId, player: stranger.id })).error)).toBe('not_a_player');
    expect(await removedOf(gameId)).toEqual([]);
    expect((await tom.from('profiles').select('display_name').eq('id', stranger.id)).data).toEqual([]);
    // Gegenprobe: Ben, der mitspielt, kann er entfernen.
    expect((await rpc(tom, 'remove_player', { game: gameId, player: benId })).error).toBeNull();
  });

  it('V11 Ben (entfernt) sieht nichts mehr vom Spiel, auch nicht direkt über die Datenbank', async () => {
    // Eigenes Konto für Ben, weil Ben und Anna in anderen Tests noch gemeinsame Spiele haben.
    const { client: ben, id: benId } = await account('Ben');
    const gameId = await createGameFor(tomId, { tasks_visible_before_start: true });
    await addPlayer(gameId, annaId);
    await addPlayer(gameId, benId);
    await addTasks(gameId, [{ row_index: 0, column_index: 0, text: 'Kopfstand mit Skiern' }]);
    expect((await ben.from('tasks').select('text').eq('game_id', gameId)).data).toHaveLength(1);
    await rpc(tom, 'remove_player', { game: gameId, player: benId });
    expect((await ben.from('games').select('id').eq('id', gameId)).data).toEqual([]);
    expect((await ben.from('players').select('user_id').eq('game_id', gameId)).data).toEqual([]);
    expect((await ben.from('tasks').select('text').eq('game_id', gameId)).data).toEqual([]);
    expect(await listed(ben, gameId)).toEqual([]);
    expect((await ben.from('profiles').select('display_name').eq('id', annaId)).data).toEqual([]);
  });

  it('V12 nach dem Spielende kann niemand mehr austreten oder entfernt werden', async () => {
    const gameId = await gameWithAnnaAndBen();
    await endGame(gameId);
    const removed = await rpc(tom, 'remove_player', { game: gameId, player: benId });
    expect(removed.error?.message).toBe('game_ended');
    const left = await rpc(anna, 'leave_game', { game: gameId });
    expect(left.error?.message).toBe('game_ended');
    expect(await playersOf(gameId)).toEqual([annaId, benId, tomId].sort());
  });
});

describe('Grenzfälle', () => {
  it('ein gelöschtes Konto nimmt seine Einträge unter „Entfernt“ und seine Fehlversuche mit Codes mit', async () => {
    const people = [await account('Dora'), await account('Emil')] as const;
    const gameId = await createGameFor(tomId);
    for (const person of people) {
      await addPlayer(gameId, person.id);
      expect((await rpc(tom, 'remove_player', { game: gameId, player: person.id })).error).toBeNull();
      expect((await person.client.rpc('invite_preview', { invite_code: 'ZZZZZZ' })).data).toEqual({ status: 'invalid' });
    }
    const [dora, emil] = people.map((person) => person.id) as [string, string];
    const attempts = async () => {
      const { data } = await adminClient().from('invite_attempts').select('user_id').in('user_id', [dora, emil]);
      return ((data ?? []) as { user_id: string }[]).map((row) => row.user_id).sort();
    };
    expect((await removedOf(gameId)).sort()).toEqual([dora, emil].sort());
    expect(await attempts()).toEqual([dora, emil].sort());
    expect((await adminClient().auth.admin.deleteUser(dora)).error).toBeNull();
    // Emils Einträge bleiben.
    expect(await removedOf(gameId)).toEqual([emil]);
    expect(await attempts()).toEqual([emil]);
  });

  // Dasselbe, während Ben gerade etwas bestätigt, prüft bestaetigung.test.ts (#8).
  it('G4 Tom entfernt Ben, während Ben gleichzeitig „Beitreten“ tippt: danach ist Ben nicht im Spiel', async () => {
    const gameId = await gameWithAnnaAndBen();
    const code = await codeOf(gameId);
    for (let round = 0; round < 5; round += 1) {
      await Promise.all([rpc(tom, 'remove_player', { game: gameId, player: benId }), ben.rpc('join_game', { invite_code: code })]);
      expect(await playersOf(gameId)).not.toContain(benId);
      expect(await removedOf(gameId)).toEqual([benId]);
      // Für die nächste Runde ist Ben wieder dabei.
      await adminClient().from('removed_players').delete().eq('game_id', gameId);
      await addPlayer(gameId, benId);
    }
  });

  it('Prüfung B1: wer genau beim Erneuern mit dem alten Code beitritt, kommt nicht hinein (V10)', async () => {
    const gameId = await gameWithAnnaAndBen();
    const oldCode = await codeOf(gameId);
    const guest = await account('Gast');
    // Das Erneuern läuft gerade: Spiel gesperrt, neuer Code geschrieben, aber noch nicht gespeichert. Genau dann kommt
    // der Beitritt mit dem alten Code an und wartet auf die Sperre. Direkt über Postgres, damit der Zeitpunkt feststeht.
    const renewing = new pg.Client({ connectionString: localSupabase().DB_URL });
    await renewing.connect();
    try {
      await renewing.query('begin');
      await renewing.query('select 1 from public.games where id = $1 for update', [gameId]);
      await renewing.query('update public.game_invites set code = public.new_invite_code() where game_id = $1', [gameId]);
      // `then` schickt die Anfrage sofort ab; ohne liefe sie erst beim `await` unten los.
      const joining = guest.client.rpc('join_game', { invite_code: oldCode }).then((result) => result);
      await untilBlocked(renewing);
      await renewing.query('commit');
      expect((await joining).data).toEqual({ status: 'invalid' });
    } finally {
      await renewing.end();
    }
    expect(await playersOf(gameId)).not.toContain(guest.id);
  });

  it('zweimal entfernen (z. B. Doppeltipp oder zwei Geräte) gilt als einmal', async () => {
    const gameId = await gameWithAnnaAndBen();
    const results = await Promise.all([
      rpc(tom, 'remove_player', { game: gameId, player: benId }),
      rpc(tom, 'remove_player', { game: gameId, player: benId }),
    ]);
    expect(results.map((result) => result.error)).toEqual([null, null]);
    expect(await removedOf(gameId)).toEqual([benId]);
  });
});

// Direkt in der Datenbank, weil es um Rechte geht, die die Schnittstelle gar nicht erst anbietet (wie bei #32).
describe('Rechte in der Datenbank selbst', () => {
  async function query<T extends pg.QueryResultRow>(sql: string): Promise<T[]> {
    const client = new pg.Client({ connectionString: localSupabase().DB_URL });
    await client.connect();
    try {
      return (await client.query<T>(sql)).rows;
    } finally {
      await client.end();
    }
  }

  it('an „Entfernt“ haben angemeldete Personen nur Leserechte, ohne Anmeldung gar keine', async () => {
    const rows = await query<{ grantee: string; privileges: string }>(`
      select grantee, string_agg(privilege_type, ',' order by privilege_type) as privileges
      from information_schema.role_table_grants
      where table_schema = 'public' and table_name = 'removed_players' and grantee in ('anon', 'authenticated')
      group by grantee order by grantee`);
    expect(rows).toEqual([{ grantee: 'authenticated', privileges: 'SELECT' }]);
  });

  it('die neuen Funktionen gibt es nur für Angemeldete', async () => {
    const rows = await query<{ name: string; anon: boolean; authenticated: boolean }>(`
      select p.proname as name,
        has_function_privilege('anon', p.oid, 'execute') as anon,
        has_function_privilege('authenticated', p.oid, 'execute') as authenticated
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname in ('list_players', 'remove_player', 'readmit_player', 'leave_game', 'renew_invite')
      order by p.proname`);
    expect(rows).toEqual(
      ['leave_game', 'list_players', 'readmit_player', 'remove_player', 'renew_invite'].map((name) => ({
        name,
        anon: false,
        authenticated: true,
      })),
    );
  });
});
