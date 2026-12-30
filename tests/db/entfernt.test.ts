// Ob man selbst aus einem Spiel entfernt wurde (Issue #40, G35), gegen die lokale Supabase (`npm run db:start`). Alle
// Namen und Adressen sind erfunden.
import type { SupabaseClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  addPlayer,
  adminClient,
  anonymousClient,
  createAccount,
  createGameFor,
  signedInClient,
  uniqueEmail,
} from '../support/local-supabase';

type Person = { id: string; client: SupabaseClient };
let tom: Person;
let carla: Person;
let ben: Person;

async function account(name: string): Promise<Person> {
  const email = uniqueEmail(name.toLowerCase());
  const id = await createAccount(email, name);
  return { id, client: await signedInClient(email) };
}

/** Ob diese Person für sich selbst „entfernt“ erfährt. */
async function wasRemoved({ client }: Person, gameId: string): Promise<unknown> {
  const { data, error } = await client.rpc('was_removed', { game: gameId });
  if (error) throw error;
  return data;
}

async function toms(...players: Person[]): Promise<string> {
  const gameId = await createGameFor(tom.id);
  for (const player of players) await addPlayer(gameId, player.id);
  return gameId;
}

beforeAll(async () => {
  [tom, carla, ben] = await Promise.all([account('Tom'), account('Carla'), account('Ben')]);
});

describe('erlaubt: nach sich selbst fragen', () => {
  it('G35 Carla wurde entfernt: ja; wieder zugelassen: nein', async () => {
    const gameId = await toms(carla, ben);
    expect(await wasRemoved(carla, gameId)).toBe(false);
    expect((await tom.client.rpc('remove_player', { game: gameId, player: carla.id })).error).toBeNull();
    expect(await wasRemoved(carla, gameId)).toBe(true);
    expect((await tom.client.rpc('readmit_player', { game: gameId, player: carla.id })).error).toBeNull();
    expect(await wasRemoved(carla, gameId)).toBe(false);
  });

  it('selbst ausgetreten ist nicht entfernt', async () => {
    const gameId = await toms(carla);
    expect((await carla.client.rpc('leave_game', { game: gameId })).error).toBeNull();
    expect(await wasRemoved(carla, gameId)).toBe(false);
  });
});

describe('verboten', () => {
  it('über andere sagt die Antwort nichts, auch nicht dem Mitspieler Ben', async () => {
    const gameId = await toms(carla, ben);
    await tom.client.rpc('remove_player', { game: gameId, player: carla.id });
    expect(await wasRemoved(ben, gameId)).toBe(false);
    // Die Liste der Entfernten selbst bleibt Carla und Ben verborgen.
    for (const { client } of [carla, ben]) {
      expect((await client.from('removed_players').select('user_id').eq('game_id', gameId)).data).toEqual([]);
    }
  });

  it('ohne Anmeldung ist die Frage nicht erlaubt', async () => {
    const gameId = await toms();
    const { error } = await anonymousClient().rpc('was_removed', { game: gameId });
    expect(error?.code).toBe('42501');
    expect((await adminClient().from('games').select('id').eq('id', gameId)).data).toHaveLength(1);
  });
});
