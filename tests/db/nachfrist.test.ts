// Was aus der Warteschlange ankommt (Issue #41, Szenarien S53, S54, S58, V46–V48, G36–G38, M20), über Datenbank und
// Speicher. Läuft gegen die lokale Supabase (`npm run db:start`); Tom (Ersteller), Carla, Ben, Dana (nicht im Spiel) und
// alle Adressen sind erfunden, die Dateien nur ein paar Bytes. 3×3 ohne eigene Anordnung, erste Zeile „Aufgabe 1“ bis
// „Aufgabe 3“: 1 verlangt ein Foto, 2 ein Video, 3 eine Bestätigung, 4 Foto oder Bestätigung, der Rest nichts.
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addPlayer,
  addTasks,
  adminClient,
  createAccount,
  createGameFor,
  finish,
  fullBoard,
  localSupabase,
  sessionAs,
  signedInClient,
  uniqueEmail,
  untilWaiting,
} from '../support/local-supabase';

type Person = { client: SupabaseClient; id: string };
type Kind = 'Haken' | 'Foto' | 'Video' | 'Anfrage';

const PROOFS = [['photo'], ['video'], ['confirmation'], ['photo', 'confirmation']];
const FIELD: Record<Kind, number> = { Haken: 5, Foto: 1, Video: 2, Anfrage: 3 };
const KINDS = Object.keys(FIELD) as Kind[];

const db = new pg.Client({ connectionString: localSupabase().DB_URL });
let tom: Person;
let carla: Person;
let ben: Person;
let dana: Person;

async function account(name: string): Promise<Person> {
  const email = uniqueEmail(name.toLowerCase());
  const id = await createAccount(email, name);
  return { id, client: await signedInClient(email) };
}

beforeAll(async () => {
  await db.connect();
  [tom, carla, ben, dana] = (await Promise.all(['Tom', 'Carla', 'Ben', 'Dana'].map(account))) as [Person, Person, Person, Person];
});
afterAll(() => db.end());

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const DAY = 24 * 60;

/** Spiel von Tom mit Carla und Ben, vor fünf Tagen gestartet; `endedAgo`: vor so vielen Minuten von Hand beendet. */
async function game(endedAgo: number | null = null): Promise<string> {
  const gameId = await createGameFor(tom.id, { size: 3, shuffle_per_player: false });
  await addTasks(gameId, fullBoard(3).map((task, index) => ({ ...task, proof_types: PROOFS[index] ?? ['none'] })));
  for (const { id } of [carla, ben]) await addPlayer(gameId, id);
  const { error } = await adminClient().from('games').update({ started_at: minutesAgo(5 * DAY) }).eq('id', gameId);
  if (error) throw error;
  if (endedAgo !== null) await endedBefore(gameId, endedAgo);
  return gameId;
}

const endedBefore = (gameId: string, minutes: number) =>
  db.query('update public.games set ended_at = $2 where id = $1', [gameId, minutesAgo(minutes)]);

async function taskId(gameId: string, field: number): Promise<string> {
  const { data, error } = await adminClient().from('tasks').select('id').eq('game_id', gameId).eq('text', `Aufgabe ${field}`).single();
  if (error) throw error;
  return (data as { id: string }).id;
}

type Entry = { kind: Kind; gameId: string; field?: number; phoneTime?: string; id?: string; owner?: Person; upload?: boolean };

/** Lädt die Dateien eines Eintrags hoch; liefert, ob der Speicher alle angenommen hat. */
async function upload(person: Person, path: string): Promise<boolean> {
  const put = async (bucket: string, name: string, type: string) =>
    (await person.client.storage.from(bucket).upload(name, new Blob(['erfunden'], { type }), { contentType: type })).error === null;
  if (path.endsWith('.jpg')) return put('evidence', path, 'image/jpeg');
  const small = await put('evidence', path.replace('.mp4', '.thumb.jpg'), 'image/jpeg');
  return (await put('evidence-videos', path, 'video/mp4')) && small;
}

/** Schickt einen Eintrag so, wie es die Warteschlange tut; liefert die Ablehnung oder `null`. */
async function send(person: Person, entry: Entry): Promise<string | null> {
  const { kind, gameId, field = FIELD[kind], phoneTime, id = randomUUID(), owner = person, upload: uploads = true } = entry;
  const task = await taskId(gameId, field);
  const time = phoneTime ? { phone_time: phoneTime } : {};
  const path = `${gameId}/${owner.id}/${task}/${id}.${kind === 'Video' ? 'mp4' : 'jpg'}`;
  if (uploads && (kind === 'Foto' || kind === 'Video')) await upload(person, path);
  const call = {
    Haken: () => person.client.rpc('check_cell', { task, entry: id, ...time }),
    Anfrage: () => person.client.rpc('request_confirmation', { task, entry: id, ...time }),
    Foto: () => person.client.rpc('add_photo', { task, photo: path, ...time }),
    Video: () => person.client.rpc('add_video', { task, video: path, seconds: 20, ...time }),
  }[kind];
  return (await call()).error?.message ?? null;
}

/** Seit wann ein Feld auf dem Brett dieser Person erledigt bzw. angefragt ist; `null`, wenn nichts da ist. */
async function countedAt(gameId: string, kind: Kind, person = carla, field = FIELD[kind]): Promise<string | null> {
  const { rows } = await db.query<{ at: Date | null }>(
    kind === 'Anfrage'
      ? 'select requested_at as at from public.confirmation_requests where user_id = $1 and task_id = $2'
      : 'select checked_at as at from public.board_cells where user_id = $1 and task_id = $2',
    [person.id, await taskId(gameId, field)],
  );
  return rows[0]?.at?.toISOString() ?? null;
}

const answer = async (person: Person, gameId: string, confirm: boolean) => {
  const { rows } = await db.query<{ id: string }>('select id from public.confirmation_requests where game_id = $1', [gameId]);
  return (await person.client.rpc('answer_request', { request: rows[0]!.id, confirm })).error;
};

describe('S58 Annehmen in der Nachfrist', () => {
  it.each(KINDS)('%s von 19:30 Uhr, Ende 20:00 Uhr, Ankunft später: zählt mit dem Zeitpunkt vom Handy', async (kind) => {
    const gameId = await game(1);
    const phoneTime = minutesAgo(31);
    expect(await send(carla, { kind, gameId, phoneTime })).toBeNull();
    expect(await countedAt(gameId, kind)).toBe(phoneTime);
  });

  it('die Rangliste und der Gewinner ändern sich mit: Carla war oben am Berg früher fertig als Ben', async () => {
    const gameId = await game();
    // Ben hat die zweite Zeile kurz vor dem Ende voll; Feld 4 ist bei beiden schon bestätigt.
    for (const person of [ben, carla]) {
      await db.query('update public.board_cells set checked_at = $3, arrived_at = $3 where user_id = $1 and task_id = $2', [
        person.id,
        await taskId(gameId, 4),
        minutesAgo(200),
      ]);
    }
    for (const field of [5, 6]) expect(await send(ben, { kind: 'Haken', gameId, field, phoneTime: minutesAgo(30) })).toBeNull();
    await endedBefore(gameId, 1);
    const winner = async () => {
      const { data } = await tom.client.rpc('leaderboard', { game: gameId });
      return (data as { display_name: string; won: boolean }[]).filter((row) => row.won).map((row) => row.display_name);
    };
    expect(await winner()).toEqual(['Ben']);
    for (const field of [5, 6]) expect(await send(carla, { kind: 'Haken', gameId, field, phoneTime: minutesAgo(60) })).toBeNull();
    expect(await winner()).toEqual(['Carla']);
  });

  it('eine Anfrage, die in der Nachfrist ankommt, lässt sich noch bestätigen und zählt ab der Anfrage', async () => {
    const gameId = await game(1);
    const phoneTime = minutesAgo(31);
    await send(carla, { kind: 'Anfrage', gameId, phoneTime });
    expect(await answer(ben, gameId, true)).toBeNull();
    expect(await countedAt(gameId, 'Haken', carla, FIELD.Anfrage)).toBe(phoneTime);
  });

  it('bis genau 12:00 Uhr am Folgetag, nur für Zeitpunkte bis zum Ende; auch wenn das Spiel am Enddatum endet', async () => {
    const accepted = async (row: Record<string, unknown>, phoneTime: string | null, arrival: string) => {
      const { rows } = await db.query<{ ok: boolean }>(
        'select public.counts_after_end(jsonb_populate_record(null::public.games, $1), $2, $3) as ok',
        [JSON.stringify({ started_at: '2027-03-01T08:00:00Z', ...row }), phoneTime, arrival],
      );
      return rows[0]!.ok;
    };
    // Von Hand beendet am 05.03. um 20:00 Uhr deutscher Zeit; die Nachfrist endet am 06.03. um 12:00 Uhr.
    const byHand = { ended_at: '2027-03-05T19:00:00Z', ends_on: '2027-03-12' };
    expect(await accepted(byHand, '2027-03-05T18:30:00Z', '2027-03-06T10:59:59Z')).toBe(true);
    expect(await accepted(byHand, '2027-03-05T18:30:00Z', '2027-03-06T11:00:00Z')).toBe(false);
    expect(await accepted(byHand, '2027-03-05T19:00:01Z', '2027-03-05T20:00:00Z')).toBe(false);
    expect(await accepted(byHand, null, '2027-03-05T20:00:00Z')).toBe(false);
    // G38: vor dem Spielstart zählt die Ankunft, und die liegt nach dem Ende.
    expect(await accepted(byHand, '2027-03-01T07:59:59Z', '2027-03-05T20:00:00Z')).toBe(false);
    // Enddatum 27.03.: Ende um Mitternacht, in der Nacht darauf beginnt die Sommerzeit.
    const byDate = { ends_on: '2027-03-27' };
    expect(await accepted(byDate, '2027-03-27T22:59:59Z', '2027-03-28T09:59:59Z')).toBe(true);
    expect(await accepted(byDate, '2027-03-27T23:00:00Z', '2027-03-28T09:59:59Z')).toBe(false);
    expect(await accepted(byDate, '2027-03-27T22:59:59Z', '2027-03-28T10:00:00Z')).toBe(false);
  });
});

describe('V46 was nicht mehr angenommen wird', () => {
  it.each(KINDS)('%s nach der Nachfrist: abgelehnt, auch der Speicher nimmt nichts mehr an', async (kind) => {
    const gameId = await game(3 * DAY);
    expect(await send(carla, { kind, gameId, phoneTime: minutesAgo(3 * DAY + 30) })).toBe('game_ended');
    expect(await countedAt(gameId, kind)).toBeNull();
    const path = `${gameId}/${carla.id}/${await taskId(gameId, FIELD.Foto)}/${randomUUID()}.jpg`;
    expect(await upload(carla, path)).toBe(false);
  });

  it.each(KINDS)('%s in der Nachfrist, aber erst nach dem Ende gemacht, vor dem Start oder ohne Zeitpunkt: abgelehnt', async (kind) => {
    const gameId = await game(10);
    for (const phoneTime of [minutesAgo(5), minutesAgo(6 * DAY), undefined]) {
      expect(await send(carla, { kind, gameId, phoneTime })).toBe('game_ended');
    }
    expect(await countedAt(gameId, kind)).toBeNull();
  });

  it('ein Foto von vor dem Ende ersetzt in der Nachfrist keins, das schon da ist', async () => {
    const gameId = await game();
    const id = randomUUID();
    await send(carla, { kind: 'Foto', gameId, id });
    await endedBefore(gameId, 1);
    const task = await taskId(gameId, 1);
    const [old, next] = [id, randomUUID()].map((name) => `${gameId}/${carla.id}/${task}/${name}.jpg`) as [string, string];
    await upload(carla, next);
    const { error } = await carla.client.rpc('add_photo', { task, photo: next, replaces: old, phone_time: minutesAgo(30) });
    expect(error?.message).toBe('game_ended');
  });

  it('hat Tom das Foto nach dem Ende entfernt, bleibt der Haken, und ein wartendes Foto kommt nicht dazu', async () => {
    const gameId = await game();
    const id = randomUUID();
    await send(carla, { kind: 'Foto', gameId, id });
    await endedBefore(gameId, 1);
    const photo = `${gameId}/${carla.id}/${await taskId(gameId, 1)}/${id}.jpg`;
    expect((await tom.client.rpc('remove_photo', { photo })).error).toBeNull();
    expect(await send(carla, { kind: 'Foto', gameId, phoneTime: minutesAgo(30) })).toBe('photo_changed');
  });

  it.each(['Tom', 'Carla'])('hat %s das Foto nach dem Ende entfernt, kommt auch keine wartende Anfrage dazu: Der Zeitpunkt bleibt (Prüfung, Befund 1)', async (who) => {
    const gameId = await game();
    const id = randomUUID();
    await send(carla, { kind: 'Foto', gameId, field: 4, id });
    const since = await countedAt(gameId, 'Foto', carla, 4);
    await endedBefore(gameId, 1);
    const photo = `${gameId}/${carla.id}/${await taskId(gameId, 4)}/${id}.jpg`;
    expect((await (who === 'Tom' ? tom : carla).client.rpc('remove_photo', { photo })).error).toBeNull();
    expect(await send(carla, { kind: 'Anfrage', gameId, field: 4, phoneTime: minutesAgo(30) })).toBe('already_done');
    expect(await countedAt(gameId, 'Anfrage', carla, 4)).toBeNull();
    expect(await countedAt(gameId, 'Foto', carla, 4)).toBe(since);
  });

  it('zurücknehmen geht nach dem Ende weiter nicht', async () => {
    const gameId = await game(1);
    await send(carla, { kind: 'Haken', gameId, phoneTime: minutesAgo(30) });
    const { error } = await carla.client.rpc('uncheck_cell', { task: await taskId(gameId, FIELD.Haken) });
    expect(error?.message).toBe('game_ended');
  });
});

describe('wer das nicht darf', () => {
  it.each(KINDS)('V47 Carla wurde entfernt: %s kommt nicht an, auch nicht in der Nachfrist', async (kind) => {
    const gameId = await game();
    expect((await tom.client.rpc('remove_player', { game: gameId, player: carla.id })).error).toBeNull();
    expect(await send(carla, { kind, gameId, phoneTime: minutesAgo(30) })).toBe('not_allowed');
    await endedBefore(gameId, 1);
    expect(await send(carla, { kind, gameId, phoneTime: minutesAgo(30) })).toBe('not_allowed');
    expect(await upload(carla, `${gameId}/${carla.id}/${await taskId(gameId, 1)}/${randomUUID()}.jpg`)).toBe(false);
  });

  it.each(KINDS)('V48 %s aus einem fremden Spiel: abgelehnt', async (kind) => {
    const gameId = await game(1);
    expect(await send(dana, { kind, gameId, phoneTime: minutesAgo(30) })).toBe('not_allowed');
  });

  it('V48 fremde Felder: Ben kann kein Foto unter Carlas Namen einreichen', async () => {
    const gameId = await game(1);
    expect(await send(ben, { kind: 'Foto', gameId, owner: carla, phoneTime: minutesAgo(30) })).toBe('photo_missing');
    expect(await countedAt(gameId, 'Foto')).toBeNull();
    expect(await countedAt(gameId, 'Foto', ben)).toBeNull();
  });

  it('V48 falscher Nachweis: abgelehnt wie mit Netz', async () => {
    const gameId = await game(1);
    const phoneTime = minutesAgo(30);
    expect(await send(carla, { kind: 'Haken', gameId, field: 1, phoneTime })).toBe('proof_required');
    expect(await send(carla, { kind: 'Foto', gameId, field: 5, phoneTime })).toBe('photo_not_allowed');
    expect(await send(carla, { kind: 'Video', gameId, field: 1, phoneTime })).toBe('video_not_allowed');
    expect(await send(carla, { kind: 'Anfrage', gameId, field: 1, phoneTime })).toBe('confirmation_not_allowed');
  });

  it('V48 mit Bens Kennung kommt Carla nicht an seine Einträge', async () => {
    const gameId = await game();
    const id = randomUUID();
    for (const kind of ['Haken', 'Anfrage'] as const) expect(await send(ben, { kind, gameId, id })).toBeNull();
    expect(await send(carla, { kind: 'Haken', gameId, id })).toBeNull();
    expect(await send(carla, { kind: 'Anfrage', gameId, id })).toContain('confirmation_requests_pkey');
    expect(await countedAt(gameId, 'Anfrage')).toBeNull();
  });
});

describe('G36 dieselbe Kennung noch einmal, weil die Antwort verloren ging', () => {
  it.each(KINDS)('%s: kein Fehler, ein Eintrag, der erste Zeitpunkt', async (kind) => {
    const gameId = await game();
    const entry = { kind, gameId, phoneTime: minutesAgo(30), id: randomUUID() };
    expect(await send(carla, entry)).toBeNull();
    expect(await send(carla, entry)).toBeNull();
    expect(await countedAt(gameId, kind)).toBe(entry.phoneTime);
  });

  it.each(KINDS)('%s: auch wenn inzwischen die Nachfrist vorbei ist, denn er zählt ja', async (kind) => {
    const gameId = await game();
    const entry = { kind, gameId, phoneTime: minutesAgo(4 * DAY), id: randomUUID() };
    expect(await send(carla, entry)).toBeNull();
    await endedBefore(gameId, 3 * DAY);
    expect(await send(carla, entry)).toBeNull();
    expect(await countedAt(gameId, kind)).toBe(entry.phoneTime);
  });

  it('Anfrage: Hat Ben inzwischen abgelehnt, fragt die Wiederholung nicht noch einmal', async () => {
    const gameId = await game();
    const entry = { kind: 'Anfrage' as const, gameId, id: randomUUID() };
    await send(carla, entry);
    expect(await answer(ben, gameId, false)).toBeNull();
    expect(await send(carla, entry)).toBeNull();
    const { rows } = await db.query('select status from public.confirmation_requests where game_id = $1', [gameId]);
    expect(rows).toEqual([{ status: 'rejected' }]);
  });

  it('zweimal gleichzeitig: Der zweite wartet auf den ersten, es bleibt bei einem', async () => {
    const gameId = await game();
    const [first, second] = [await sessionAs(carla.id), await sessionAs(carla.id)];
    const values = [await taskId(gameId, FIELD.Haken), minutesAgo(30), randomUUID()];
    const sql = 'select public.check_cell($1, $2, $3)';
    await first.query(sql, values);
    const again = finish(second, sql, values);
    await untilWaiting(second);
    expect(await finish(first, 'select 1')).toBeNull();
    expect(await again).toBeNull();
    expect(await countedAt(gameId, 'Haken')).toBe(values[1]);
  });
});

describe('schon erledigt', () => {
  it('G37 auf dem zweiten Handy abgehakt: abgelehnt, der erste Zeitpunkt bleibt', async () => {
    const gameId = await game();
    const before = minutesAgo(60);
    expect(await send(carla, { kind: 'Haken', gameId, phoneTime: before })).toBeNull();
    expect(await send(carla, { kind: 'Haken', gameId, phoneTime: minutesAgo(90) })).toBe('already_done');
    expect(await countedAt(gameId, 'Haken')).toBe(before);
  });

  it.each(['Foto', 'Video'] as const)('G37 %s auf dem zweiten Handy: abgelehnt', async (kind) => {
    const gameId = await game();
    const before = minutesAgo(60);
    await send(carla, { kind, gameId, phoneTime: before });
    expect(await send(carla, { kind, gameId, phoneTime: minutesAgo(90) })).toBe('photo_changed');
    expect(await countedAt(gameId, kind)).toBe(before);
  });

  it('M20 Ben hat die Anfrage schon bestätigt: Das wartende Foto kommt nicht dazu', async () => {
    const gameId = await game();
    const asked = minutesAgo(60);
    await send(carla, { kind: 'Anfrage', gameId, field: 4, phoneTime: asked });
    expect(await answer(ben, gameId, true)).toBeNull();
    expect(await send(carla, { kind: 'Foto', gameId, field: 4, phoneTime: minutesAgo(50) })).toBe('already_confirmed');
    expect(await countedAt(gameId, 'Haken', carla, 4)).toBe(asked);
  });
});

it('S58 während Tom beendet, kommt ein Haken von vorhin an: Er wartet kurz und zählt noch', async () => {
  const gameId = await game();
  const [ending, checking] = [await sessionAs(tom.id), await sessionAs(carla.id)];
  await ending.query('select public.end_game($1)', [gameId]);
  const phoneTime = minutesAgo(30);
  const arrived = finish(checking, 'select public.check_cell($1, $2, $3)', [await taskId(gameId, FIELD.Haken), phoneTime, randomUUID()]);
  await untilWaiting(checking);
  expect(await finish(ending, 'select 1')).toBeNull();
  expect(await arrived).toBeNull();
  expect(await countedAt(gameId, 'Haken')).toBe(phoneTime);
});
