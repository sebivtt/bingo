// Abhaken bei mehreren erlaubten Nachweisen über Datenbank und Speicher (Issue #50, Szenarien M2–M15, M17, M18). Läuft
// gegen die lokale Supabase (`npm run db:start`); Tom (Ersteller), Anna, Ben, Carla, Dana (nicht im Spiel) und alle
// Adressen sind erfunden, „Fotos“ und „Videos“ nur ein paar Bytes. 3×3 ohne eigene Anordnung: „Aufgabe 1“ verlangt Foto
// oder Bestätigung, 2 Video oder Bestätigung, 3 Foto oder Video, 4 eins von allen dreien, der Rest nichts.
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  addPlayer,
  addTasks,
  adminClient,
  createAccount,
  createGameFor,
  endGame,
  finish,
  fullBoard,
  sessionAs,
  signedInClient,
  uniqueEmail,
  untilWaiting,
} from '../support/local-supabase';
import { cleanupFrom, runSql } from '../support/sign-in';
import { reason } from '../support/refusal';

type Name = 'Tom' | 'Anna' | 'Ben' | 'Carla' | 'Dana';
type Person = { client: SupabaseClient; id: string };
type Kind = 'photo' | 'video';

const PROOFS = [['photo', 'confirmation'], ['video', 'confirmation'], ['photo', 'video'], ['photo', 'video', 'confirmation']];
const NAMES = ['Tom', 'Anna', 'Ben', 'Carla', 'Dana'] as const;

let people: Record<Name, Person>;

beforeAll(async () => {
  const entries = await Promise.all(
    NAMES.map(async (name) => {
      const email = uniqueEmail(name.toLowerCase());
      const id = await createAccount(email, name);
      return [name, { client: await signedInClient(email), id }] as const;
    }),
  );
  people = Object.fromEntries(entries) as Record<Name, Person>;
});

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

/** Seit zwei Tagen laufendes Spiel, damit auch frühere Zeitpunkte vom Handy zählen. */
async function runningGame(): Promise<string> {
  const gameId = await createGameFor(people.Tom.id, { size: 3, shuffle_per_player: false });
  await addTasks(gameId, fullBoard(3).map((task, index) => ({ ...task, proof_types: PROOFS[index] ?? ['none'] })));
  for (const name of ['Anna', 'Ben', 'Carla'] as const) await addPlayer(gameId, people[name].id);
  const { error } = await adminClient().from('games').update({ started_at: ago(48 * 60) }).eq('id', gameId);
  if (error) throw error;
  return gameId;
}

async function taskId(gameId: string, cell: number): Promise<string> {
  const { data, error } = await adminClient().from('tasks').select('id').eq('game_id', gameId).eq('text', `Aufgabe ${cell}`).single();
  if (error) throw error;
  return (data as { id: string }).id;
}

const newPath = (gameId: string, userId: string, task: string, kind: Kind) =>
  `${gameId}/${userId}/${task}/${randomUUID()}.${kind === 'photo' ? 'jpg' : 'mp4'}`;
const thumbOf = (video: string) => video.replace('.mp4', '.thumb.jpg');

/** Legt die Dateien ab, bei einem Video mit Vorschaubild; liefert die Fehler des Speichers. */
async function upload(person: Person, path: string) {
  const put = async (bucket: string, name: string, type: string) =>
    (await person.client.storage.from(bucket).upload(name, new Blob(['erfunden'], { type }), { contentType: type })).error;
  if (path.endsWith('.jpg')) return [await put('evidence', path, 'image/jpeg')];
  return [await put('evidence', thumbOf(path), 'image/jpeg'), await put('evidence-videos', path, 'video/mp4')];
}

async function uploaded(person: Person, gameId: string, cell: number, kind: Kind): Promise<string> {
  const path = newPath(gameId, person.id, await taskId(gameId, cell), kind);
  for (const error of await upload(person, path)) expect(error).toBeNull();
  return path;
}

type Options = { replaces?: string; phoneTime?: string };
const register = async (person: Person, gameId: string, cell: number, path: string, { replaces, phoneTime }: Options = {}) => {
  const more = { ...(replaces ? { replaces } : {}), ...(phoneTime ? { phone_time: phoneTime } : {}) };
  const task = await taskId(gameId, cell);
  return path.endsWith('.jpg')
    ? person.client.rpc('add_photo', { task, photo: path, ...more })
    : person.client.rpc('add_video', { task, video: path, seconds: 20, ...more });
};

/** Foto oder Video hochladen und eintragen; das muss klappen. */
async function add(person: Person, gameId: string, cell: number, kind: Kind, options: Options = {}): Promise<string> {
  const path = await uploaded(person, gameId, cell, kind);
  expect((await register(person, gameId, cell, path, options)).error).toBeNull();
  return path;
}

const tryAsk = async (person: Person, gameId: string, cell: number, phoneTime?: string) =>
  person.client.rpc('request_confirmation', { task: await taskId(gameId, cell), ...(phoneTime ? { phone_time: phoneTime } : {}) });
async function ask(person: Person, gameId: string, cell: number, phoneTime?: string): Promise<string> {
  const { data, error } = await tryAsk(person, gameId, cell, phoneTime);
  expect(error).toBeNull();
  return data as string;
}
const answer = (person: Person, request: string, confirm: boolean, reason?: string) =>
  person.client.rpc('answer_request', { request, confirm, ...(reason ? { rejection_reason: reason } : {}) });
const uncheck = async (person: Person, gameId: string, cell: number) => person.client.rpc('uncheck_cell', { task: await taskId(gameId, cell) });
const remove = (person: Person, path: string) => person.client.rpc('remove_photo', { photo: path });

async function doneAt(gameId: string, cell: number, person = people.Anna): Promise<string | null> {
  const { data } = await adminClient().from('board_cells').select('checked_at').eq('user_id', person.id).eq('task_id', await taskId(gameId, cell)).single();
  const { checked_at } = data as { checked_at: string | null };
  return checked_at && new Date(checked_at).toISOString();
}

/** Was in der Datenbank zu Annas Anfragen und Beweisen in diesem Spiel steht. */
async function requests(gameId: string) {
  return (await adminClient().from('confirmation_requests').select('status, reason').eq('game_id', gameId)).data;
}
async function evidence(gameId: string) {
  return (await people.Anna.client.from('evidence').select('path, was_video').eq('game_id', gameId)).data;
}
const openFor = async (person: Person, gameId: string) => (await person.client.rpc('open_requests', { game: gameId })).data as unknown[];
const feed = async (gameId: string) => (await people.Ben.client.rpc('game_feed', { game: gameId })).data as Record<string, unknown>[];

describe('einer der erlaubten Nachweise genügt', () => {
  it('M2 Anna mit Foto, Ben mit Bestätigung; M9 der Verlauf zeigt den benutzten Weg, nie beides', async () => {
    const { Anna, Ben, Carla } = people;
    const gameId = await runningGame();
    const photo = await add(Anna, gameId, 1, 'photo', { phoneTime: ago(20) });
    const asked = ago(30);
    expect((await answer(Carla, await ask(Ben, gameId, 1, asked), true)).error).toBeNull();
    expect(await doneAt(gameId, 1, Ben)).toBe(asked);
    expect(await feed(gameId)).toMatchObject([
      { player_name: 'Anna', photo, confirmed: false, confirmed_by: null },
      { player_name: 'Ben', photo: null, confirmed: true, confirmed_by: 'Carla' },
    ]);
  });

  it('ein Feld mit allen dreien geht auf jedem Weg, eins mit Foto oder Video auf beiden', async () => {
    const { Anna, Ben, Carla } = people;
    const gameId = await runningGame();
    await add(Anna, gameId, 4, 'photo');
    await add(Ben, gameId, 4, 'video');
    expect((await answer(Ben, await ask(Carla, gameId, 4), true)).error).toBeNull();
    await add(Anna, gameId, 3, 'photo');
    await add(Ben, gameId, 3, 'video');
    for (const [cell, person] of [[4, Anna], [4, Ben], [4, Carla], [3, Anna], [3, Ben]] as const) {
      expect(await doneAt(gameId, cell, person)).not.toBeNull();
    }
  });
});

describe('Foto oder Video, während eine Bestätigung wartet', () => {
  it.each([['M3', 1, 'photo'], ['M4', 2, 'video']] as const)('%s es zählt dessen Zeitpunkt; die Anfrage ist bei allen weg', async (_, cell, kind) => {
    const { Tom, Anna, Ben, Carla } = people;
    const gameId = await runningGame();
    const request = await ask(Anna, gameId, cell, ago(20));
    for (const person of [Tom, Ben, Carla]) expect(await openFor(person, gameId)).toHaveLength(1);
    const taken = ago(10);
    const path = await add(Anna, gameId, cell, kind, { phoneTime: taken });
    expect(await doneAt(gameId, cell)).toBe(taken);
    for (const person of [Tom, Ben, Carla]) expect(await openFor(person, gameId)).toEqual([]);
    expect(await requests(gameId)).toEqual([]);
    expect(await feed(gameId)).toMatchObject([{ photo: path, confirmed: false }]);

    // M15: Carla hat die Anfrage noch auf dem Schirm.
    for (const confirm of [true, false]) expect((await answer(Carla, request, confirm)).error?.message).toBe('request_withdrawn');
    expect(await doneAt(gameId, cell)).toBe(taken);
  });

  it('M5 nach einer Ablehnung: erledigt, Ablehnung und Grund sind gelöscht', async () => {
    const { Anna, Ben } = people;
    const gameId = await runningGame();
    await answer(Ben, await ask(Anna, gameId, 1), false, 'nicht gesehen');
    await add(Anna, gameId, 1, 'photo');
    expect(await doneAt(gameId, 1)).not.toBeNull();
    expect(await requests(gameId)).toEqual([]);
  });

  it('M16 liegt nur die Datei da und ist nichts eingetragen, wartet die Anfrage unverändert', async () => {
    const { Anna, Ben } = people;
    const gameId = await runningGame();
    await ask(Anna, gameId, 1);
    await uploaded(Anna, gameId, 1, 'photo');
    expect((await register(Anna, gameId, 1, newPath(gameId, Anna.id, await taskId(gameId, 1), 'photo'))).error?.message).toBe('photo_missing');
    expect(await openFor(Ben, gameId)).toHaveLength(1);
    expect(await doneAt(gameId, 1)).toBeNull();
  });
});

describe('zurücknehmen und noch einmal', () => {
  it('M6 Foto weg, dann bestätigt; M7 Bestätigung weg, dann mit Foto', async () => {
    const { Anna, Carla } = people;
    const gameId = await runningGame();
    expect((await remove(Anna, await add(Anna, gameId, 1, 'photo'))).error).toBeNull();
    expect(await doneAt(gameId, 1)).toBeNull();
    expect((await answer(Carla, await ask(Anna, gameId, 1), true)).error).toBeNull();
    expect(await doneAt(gameId, 1)).not.toBeNull();
    expect(await evidence(gameId)).toEqual([]);

    expect((await uncheck(Anna, gameId, 1)).error).toBeNull();
    expect(await doneAt(gameId, 1)).toBeNull();
    expect(await requests(gameId)).toEqual([]);
    await add(Anna, gameId, 1, 'photo');
    expect(await doneAt(gameId, 1)).not.toBeNull();
  });

  it.each([['photo', false], ['video', true]] as const)('M8 Tom entfernt (%s): die alte Anfrage kommt nicht wieder, der Hinweis geht mit der neuen', async (kind, wasVideo) => {
    const { Tom, Anna, Ben } = people;
    const gameId = await runningGame();
    await ask(Anna, gameId, 4);
    const path = await add(Anna, gameId, 4, kind);
    expect((await remove(Tom, path)).error).toBeNull();
    expect(await doneAt(gameId, 4)).toBeNull();
    expect(await evidence(gameId)).toEqual([{ path: null, was_video: wasVideo }]);
    expect(await openFor(Ben, gameId)).toEqual([]);
    await ask(Anna, gameId, 4);
    expect(await evidence(gameId)).toEqual([]);
    expect(await openFor(Ben, gameId)).toHaveLength(1);
  });

  it('M8 der Hinweis verschwindet auch mit dem nächsten Foto', async () => {
    const { Tom, Anna } = people;
    const gameId = await runningGame();
    await remove(Tom, await add(Anna, gameId, 4, 'video'));
    const path = await add(Anna, gameId, 4, 'photo');
    expect(await evidence(gameId)).toEqual([{ path, was_video: false }]);
  });

  it('ein Video, das Tom schon vor dieser Änderung entfernt hat, heißt weiter „Video“', async () => {
    const { Tom, Anna } = people;
    const gameId = await runningGame();
    await remove(Tom, await add(Anna, gameId, 1, 'photo'));
    await remove(Tom, await add(Anna, gameId, 2, 'video'));
    // Stand vor der Änderung: Feld nur mit Video, und niemand hat vermerkt, was entfernt wurde.
    await runSql('update public.tasks set proof_types = array[$2] where id = $1', [await taskId(gameId, 2), 'video'], { skipTriggers: true });
    await runSql('update public.evidence set was_video = false where game_id = $1', [gameId]);
    await runSql(cleanupFrom('20261230160000_multiple_proofs.sql', /update public\.evidence e set was_video[^;]+;/));
    const { data } = await adminClient().from('evidence').select('task_id, was_video').eq('game_id', gameId).order('was_video');
    expect(data).toEqual([
      { task_id: await taskId(gameId, 1), was_video: false },
      { task_id: await taskId(gameId, 2), was_video: true },
    ]);
  });

  it('ersetzen: Foto durch Foto und Video durch Video, nicht gegeneinander', async () => {
    const { Anna } = people;
    const gameId = await runningGame();
    for (const [cell, kind, other] of [[3, 'photo', 'video'], [4, 'video', 'photo']] as const) {
      const old = await add(Anna, gameId, cell, kind);
      const swapped = await uploaded(Anna, gameId, cell, other);
      expect((await register(Anna, gameId, cell, swapped, { replaces: old })).error?.message).toBe('photo_changed');
      await add(Anna, gameId, cell, kind, { replaces: old });
    }
  });
});

describe('verboten', () => {
  it('M10 nicht erlaubte Nachweise lehnen Speicher und Datenbank ab', async () => {
    const { Anna } = people;
    const gameId = await runningGame();
    for (const [cell, kind] of [[1, 'video'], [2, 'photo'], [5, 'photo'], [5, 'video']] as const) {
      const path = newPath(gameId, Anna.id, await taskId(gameId, cell), kind);
      for (const error of await upload(Anna, path)) expect(reason(error)).toBe('403');
      expect((await register(Anna, gameId, cell, path)).error?.message).toBe(`${kind}_not_allowed`);
    }
    for (const cell of [3, 5]) expect((await tryAsk(Anna, gameId, cell)).error?.message).toBe('confirmation_not_allowed');
  });

  it('M11 ohne Nachweis abhaken geht nicht', async () => {
    const gameId = await runningGame();
    for (const cell of [1, 2, 3, 4]) {
      expect((await people.Anna.client.rpc('check_cell', { task: await taskId(gameId, cell) })).error?.message).toBe('proof_required');
      expect(await doneAt(gameId, cell)).toBeNull();
    }
  });

  it('M12 den Haken wegnehmen und Foto oder Video behalten geht nicht', async () => {
    const { Anna } = people;
    const gameId = await runningGame();
    for (const [cell, kind, refusal] of [[1, 'photo', 'photo_changed'], [2, 'video', 'video_changed'], [3, 'photo', 'proof_required']] as const) {
      await add(Anna, gameId, cell, kind);
      expect((await uncheck(Anna, gameId, cell)).error?.message).toBe(refusal);
      expect(await doneAt(gameId, cell)).not.toBeNull();
    }
  });

  it('mit Foto oder Video erledigt, lässt sich nicht zusätzlich um Bestätigung bitten', async () => {
    const { Anna, Ben } = people;
    const gameId = await runningGame();
    await add(Anna, gameId, 1, 'photo');
    await add(Anna, gameId, 2, 'video');
    expect((await tryAsk(Anna, gameId, 1)).error?.message).toBe('photo_changed');
    expect((await tryAsk(Anna, gameId, 2)).error?.message).toBe('video_changed');
    expect(await openFor(Ben, gameId)).toEqual([]);
    expect(await requests(gameId)).toEqual([]);
  });

  it('M13 Dana, Ben und Carla legen auf Annas Feld nichts ab und ziehen ihre Anfrage nicht zurück', async () => {
    const { Anna, Ben, Carla, Dana } = people;
    const gameId = await runningGame();
    const request = await ask(Anna, gameId, 4);
    const task = await taskId(gameId, 4);
    const own = await uploaded(Anna, gameId, 4, 'photo');
    for (const person of [Dana, Ben, Carla]) {
      for (const kind of ['photo', 'video'] as const) {
        for (const error of await upload(person, newPath(gameId, Anna.id, task, kind))) expect(reason(error)).toBe('403');
      }
      expect((await register(person, gameId, 4, own)).error?.message).toBe(person === Dana ? 'not_allowed' : 'photo_missing');
      expect((await person.client.rpc('withdraw_request', { request })).error?.message).toBe('not_allowed');
    }
    expect((await answer(Dana, request, true)).error?.message).toBe('not_allowed');
    expect(await openFor(Ben, gameId)).toHaveLength(1);
    expect(await doneAt(gameId, 4)).toBeNull();
  });
});

describe('gleichzeitig: Was zuerst ankommt, zählt', () => {
  it('M14 Carla bestätigt zuerst: Annas Foto wird abgelehnt und lässt sich löschen, es zählt die Anfrage', async () => {
    const { Anna, Carla } = people;
    const gameId = await runningGame();
    const asked = ago(20);
    const request = await ask(Anna, gameId, 1, asked);
    const photo = await uploaded(Anna, gameId, 1, 'photo');
    const carla = await sessionAs(Carla.id);
    const anna = await sessionAs(Anna.id);
    await carla.query('select public.answer_request($1, true)', [request]);
    const adding = finish(anna, 'select public.add_photo($1, $2)', [await taskId(gameId, 1), photo]);
    await untilWaiting(anna);
    expect(await finish(carla, 'select 1')).toBeNull();
    expect(await adding).toBe('already_confirmed');
    expect((await register(Anna, gameId, 1, photo)).error).toMatchObject({ message: 'already_confirmed', details: 'Carla' });
    expect(await doneAt(gameId, 1)).toBe(asked);
    expect(await evidence(gameId)).toEqual([]);
    expect((await Anna.client.storage.from('evidence').remove([photo])).data).toHaveLength(1);
    expect(await feed(gameId)).toMatchObject([{ photo: null, confirmed: true, confirmed_by: 'Carla' }]);
  });

  it.each([true, false])('M15 Annas Foto ist zuerst da: Carlas Antwort (bestätigen: %s) kommt zu spät', async (confirm) => {
    const { Anna, Carla } = people;
    const gameId = await runningGame();
    const request = await ask(Anna, gameId, 1);
    const photo = await uploaded(Anna, gameId, 1, 'photo');
    const anna = await sessionAs(Anna.id);
    const carla = await sessionAs(Carla.id);
    await anna.query('select public.add_photo($1, $2)', [await taskId(gameId, 1), photo]);
    const answering = finish(carla, 'select public.answer_request($1, $2)', [request, confirm]);
    await untilWaiting(carla);
    expect(await finish(anna, 'select 1')).toBeNull();
    expect(await answering).toBe('request_withdrawn');
    expect(await doneAt(gameId, 1)).not.toBeNull();
    expect(await evidence(gameId)).toEqual([{ path: photo, was_video: false }]);
  });

  it('zwei Handys von Anna: Foto auf dem einen, Anfrage auf dem anderen; das Foto war zuerst da', async () => {
    const { Anna } = people;
    const gameId = await runningGame();
    const photo = await uploaded(Anna, gameId, 1, 'photo');
    const [first, second] = [await sessionAs(Anna.id), await sessionAs(Anna.id)];
    await first.query('select public.add_photo($1, $2)', [await taskId(gameId, 1), photo]);
    const asking = finish(second, 'select public.request_confirmation($1)', [await taskId(gameId, 1)]);
    await untilWaiting(second);
    expect(await finish(first, 'select 1')).toBeNull();
    expect(await asking).toBe('photo_changed');
    expect(await requests(gameId)).toEqual([]);
  });
});

describe('nach dem Ende', () => {
  it('M17 in der Nachfrist geht kein neues Foto mehr, bestätigen lässt sich die Anfrage noch', async () => {
    const { Tom, Anna, Carla } = people;
    const gameId = await runningGame();
    const asked = ago(20);
    const request = await ask(Anna, gameId, 1, asked);
    const photo = await uploaded(Anna, gameId, 1, 'photo');
    expect((await Tom.client.rpc('end_game', { game: gameId })).error).toBeNull();
    // Der Speicher nimmt bis zum Ende der Nachfrist Dateien an (#41); ob das Foto noch zählt, entscheidet die Datenbank.
    expect((await register(Anna, gameId, 1, photo)).error?.message).toBe('game_ended');
    expect((await answer(Carla, request, true)).error).toBeNull();
    expect(await doneAt(gameId, 1)).toBe(asked);
  });

  it('M18 Anna löscht ihr Foto nach dem Ende: Der Haken bleibt', async () => {
    const gameId = await runningGame();
    const photo = await add(people.Anna, gameId, 1, 'photo');
    await endGame(gameId);
    expect((await remove(people.Anna, photo)).error).toBeNull();
    expect(await doneAt(gameId, 1)).not.toBeNull();
    expect(await evidence(gameId)).toEqual([]);
  });
});
