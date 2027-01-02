// Foto als Nachweis und Verlauf über Datenbank und Speicher (Issue #9, Szenarien S30–S36, S60, S61, V33–V37, G20–G24,
// G44). Läuft gegen die lokale Supabase (`npm run db:start`); Tom (Ersteller), Anna, Ben, Carla, Dana (nicht im Spiel)
// und alle Adressen sind erfunden, die „Fotos“ nur ein paar Bytes. 3×3 ohne eigene Anordnung: „Aufgabe 1“ bis
// „Aufgabe 3“ sind die erste Zeile. 1 bis 3 verlangen ein Foto, 4 eine Bestätigung, 5 ein Video, 6 Foto oder
// Bestätigung, der Rest nichts.
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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
  localSupabase,
  sessionAs,
  signedInClient,
  uniqueEmail,
  untilWaiting,
} from '../support/local-supabase';
import { reason } from '../support/refusal';

type Name = 'Tom' | 'Anna' | 'Ben' | 'Carla' | 'Dana';
type Person = { client: SupabaseClient; id: string };
type FeedRow = {
  kind: 'cell' | 'bingo';
  entry_key: string;
  happened_at: string;
  user_id: string;
  player_name: string;
  task_text: string | null;
  confirmed: boolean;
  confirmed_by: string | null;
  photo: string | null;
};

const BUCKET = 'evidence';
const PROOFS = [['photo'], ['photo'], ['photo'], ['confirmation'], ['video'], ['photo', 'confirmation']];
const NAMES = ['Tom', 'Anna', 'Ben', 'Carla', 'Dana'] as const;

let people: Record<Name, Person>;
const db = new pg.Client({ connectionString: localSupabase().DB_URL });

/** Fünf frische Konten; Tests, die Konten löschen, nehmen eigene. */
async function newPeople(): Promise<Record<Name, Person>> {
  const entries = await Promise.all(
    NAMES.map(async (name) => {
      const email = uniqueEmail(name.toLowerCase());
      const id = await createAccount(email, name);
      return [name, { client: await signedInClient(email), id }] as const;
    }),
  );
  return Object.fromEntries(entries) as Record<Name, Person>;
}

/** Löscht, was frühere Läufe im Speicher gelassen haben; sonst fände das Aufräumen fremde Reste. */
async function emptyBucket() {
  const { rows } = await db.query<{ name: string }>('select name from storage.objects where bucket_id = $1', [BUCKET]);
  if (rows.length > 0) await adminClient().storage.from(BUCKET).remove(rows.map((row) => row.name));
}

beforeAll(async () => {
  await db.connect();
  people = await newPeople();
});
beforeEach(emptyBucket);
afterAll(async () => {
  await emptyBucket();
  await db.end();
});

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

/** Spiel von Tom mit Anna, Ben und Carla, noch nicht gestartet. */
async function preparedGame(who = people, size = 3): Promise<string> {
  const gameId = await createGameFor(who.Tom.id, { size, shuffle_per_player: false });
  await addTasks(gameId, fullBoard(size).map((task, index) => ({ ...task, proof_types: PROOFS[index] ?? ['none'] })));
  for (const name of ['Anna', 'Ben', 'Carla'] as const) await addPlayer(gameId, who[name].id);
  return gameId;
}

/** Dasselbe Spiel, vor zwei Tagen gestartet, damit Handy-Zeitpunkte davor liegen können. */
async function runningGame(who = people, size = 3): Promise<string> {
  const gameId = await preparedGame(who, size);
  const { error } = await adminClient().from('games').update({ started_at: ago(48 * 60) }).eq('id', gameId);
  if (error) throw error;
  return gameId;
}

async function taskId(gameId: string, cell: number): Promise<string> {
  const { data, error } = await adminClient().from('tasks').select('id').eq('game_id', gameId).eq('text', `Aufgabe ${cell}`).single();
  if (error) throw error;
  return (data as { id: string }).id;
}

const newPath = (gameId: string, userId: string, task: string) => `${gameId}/${userId}/${task}/${randomUUID()}.jpg`;

/** Lädt eine Datei hoch wie die App; liefert den Fehler oder `null`. */
async function upload(person: Person, path: string, type = 'image/jpeg') {
  return (await person.client.storage.from(BUCKET).upload(path, new Blob(['erfundenes Foto'], { type }), { contentType: type })).error;
}

type AddOptions = { replaces?: string | null; phoneTime?: string };
const register = async (person: Person, task: string, path: string, { replaces = null, phoneTime }: AddOptions = {}) =>
  person.client.rpc('add_photo', { task, photo: path, replaces, ...(phoneTime ? { phone_time: phoneTime } : {}) });

/** „Foto hinzufügen“ bzw. „Foto ersetzen“, das klappen muss; liefert den Pfad der Datei. */
async function addPhoto(person: Person, gameId: string, cell = 1, options: AddOptions = {}): Promise<string> {
  const task = await taskId(gameId, cell);
  const path = newPath(gameId, person.id, task);
  expect(await upload(person, path)).toBeNull();
  expect((await register(person, task, path, options)).error).toBeNull();
  return path;
}

const removePhoto = (person: Person, photo: string) => person.client.rpc('remove_photo', { photo });
const deleteFiles = (person: Person, paths: string[]) => person.client.storage.from(BUCKET).remove(paths);

/** Was im Speicher unter diesem Spiel liegt. */
async function filesOf(gameId: string): Promise<string[]> {
  const { rows } = await db.query<{ name: string }>(
    'select name from storage.objects where bucket_id = $1 and starts_with(name, $2) order by name',
    [BUCKET, `${gameId}/`],
  );
  return rows.map((row) => row.name);
}

/** Räumt auf wie die App beim Öffnen: Reste nennen lassen, dann aus dem Speicher löschen. */
async function cleanUp(person: Person): Promise<string[]> {
  const { data, error } = await person.client.rpc('evidence_leftovers');
  if (error) throw error;
  const paths = data as string[];
  if (paths.length > 0) expect((await deleteFiles(person, paths)).error).toBeNull();
  return paths;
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

/** Fotos eines Spiels, wie `viewer` sie über die Schnittstelle sieht; ohne Pfad: vom Ersteller entfernt. */
async function evidenceFor(viewer: SupabaseClient, gameId: string) {
  const { data, error } = await viewer.from('evidence').select('user_id, path').eq('game_id', gameId);
  if (error) throw error;
  return data as { user_id: string; path: string | null }[];
}

/** Ob diese Person das Foto öffnen kann, über einen neuen Link oder direkt. */
async function canOpen(client: SupabaseClient, path: string): Promise<boolean> {
  const signed = await client.storage.from(BUCKET).createSignedUrl(path, 60);
  const direct = await client.storage.from(BUCKET).download(path);
  expect(signed.error === null).toBe(direct.error === null);
  return signed.error === null;
}

async function feed(person: Person, gameId: string, args: Record<string, unknown> = {}): Promise<FeedRow[]> {
  const { data, error } = await person.client.rpc('game_feed', { game: gameId, ...args });
  if (error) throw error;
  return data as FeedRow[];
}

/** Der Verlauf in Kurzform, z. B. „Anna: Aufgabe 1“ oder „Ben: Bingo“. */
const inShort = (rows: FeedRow[]) => rows.map((row) => `${row.player_name}: ${row.kind === 'bingo' ? 'Bingo' : row.task_text}`);

/** Trägt Haken direkt ein, als wären sie vor `minutes` Minuten gemacht und angekommen. */
async function checked(gameId: string, person: Person, cells: number[], minutes: number) {
  await db.query(
    `update public.board_cells b set checked_at = $3, arrived_at = $3 from public.tasks t
     where t.id = b.task_id and b.game_id = $1 and b.user_id = $2 and t.text = any ($4)`,
    [gameId, person.id, ago(minutes), cells.map((cell) => `Aufgabe ${cell}`)],
  );
}

async function standings(gameId: string) {
  const { data, error } = await people.Tom.client.rpc('leaderboard', { game: gameId });
  if (error) throw error;
  return data as unknown[];
}

describe('Foto hinzufügen und ersetzen', () => {
  it('S30 Anna lädt ein Foto hoch: Feld erledigt, alle Mitspieler können es öffnen', async () => {
    const { Tom, Anna, Ben } = people;
    const gameId = await runningGame();
    const path = await addPhoto(Anna, gameId);
    expect(await isDone(gameId, Anna)).toBe(true);
    for (const person of [Tom, Anna, Ben]) {
      expect(await evidenceFor(person.client, gameId)).toEqual([{ user_id: Anna.id, path }]);
      expect(await canOpen(person.client, path)).toBe(true);
    }
  });

  it('S30 hochgeladen, aber noch nicht eingetragen: Das Feld bleibt offen, und niemand sonst sieht die Datei', async () => {
    const { Tom, Anna, Ben } = people;
    const gameId = await runningGame();
    const path = newPath(gameId, Anna.id, await taskId(gameId, 1));
    expect(await upload(Anna, path)).toBeNull();
    expect(await isDone(gameId, Anna)).toBe(false);
    for (const person of [Tom, Ben]) expect(await canOpen(person.client, path)).toBe(false);
  });

  it('S31 es zählt der Zeitpunkt auf dem Handy; einer vor dem Start oder in der Zukunft wird zur Ankunft', async () => {
    const { Anna } = people;
    const gameId = await runningGame();
    const phoneTime = ago(30);
    await addPhoto(Anna, gameId, 1, { phoneTime });
    expect(Date.parse((await cellRow(gameId, Anna)).checked_at!)).toBe(Date.parse(phoneTime));
    for (const [cell, wrong] of [[2, ago(72 * 60)], [3, ago(-60)]] as const) {
      await addPhoto(Anna, gameId, cell, { phoneTime: wrong });
      const row = await cellRow(gameId, Anna, cell);
      expect(row.checked_at).toBe(row.arrived_at);
    }
  });

  it('S32 Anna ersetzt ihr Foto: Haken und Zeitpunkt bleiben, die alte Datei lässt sich löschen', async () => {
    const { Anna, Ben } = people;
    const gameId = await runningGame();
    const old = await addPhoto(Anna, gameId, 1, { phoneTime: ago(30) });
    const before = await cellRow(gameId, Anna);
    const path = await addPhoto(Anna, gameId, 1, { replaces: old });
    expect(await cellRow(gameId, Anna)).toEqual(before);
    expect(await evidenceFor(Ben.client, gameId)).toEqual([{ user_id: Anna.id, path }]);
    expect(await canOpen(Ben.client, old)).toBe(false);
    expect((await deleteFiles(Anna, [old])).error).toBeNull();
    expect(await filesOf(gameId)).toEqual([path]);
  });

  it('G20 dieselbe Meldung ans Spiel zweimal (Antwort verloren): kein Fehler, ein Foto, der erste Zeitpunkt', async () => {
    const { Anna } = people;
    const gameId = await runningGame();
    const path = await addPhoto(Anna, gameId);
    const before = await cellRow(gameId, Anna);
    expect((await register(Anna, await taskId(gameId, 1), path)).error).toBeNull();
    expect(await cellRow(gameId, Anna)).toEqual(before);
    expect(await evidenceFor(Anna.client, gameId)).toHaveLength(1);
  });

  it('G20 ein Foto, das nie im Speicher ankam, erledigt das Feld nicht', async () => {
    const { Anna } = people;
    const gameId = await runningGame();
    const task = await taskId(gameId, 1);
    expect((await register(Anna, task, newPath(gameId, Anna.id, task))).error?.message).toBe('photo_missing');
    expect(await isDone(gameId, Anna)).toBe(false);
  });
});

describe('löschen und entfernen', () => {
  it('S33 „Doch nicht erledigt“: Foto gelöscht, Feld offen, Verlaufseintrag weg', async () => {
    const { Anna, Ben } = people;
    const gameId = await runningGame();
    const path = await addPhoto(Anna, gameId);
    expect(await feed(Ben, gameId)).toHaveLength(1);
    expect((await removePhoto(Anna, path)).error).toBeNull();
    expect((await deleteFiles(Anna, [path])).error).toBeNull();
    expect(await cellRow(gameId, Anna)).toEqual({ checked_at: null, arrived_at: null });
    expect(await evidenceFor(Anna.client, gameId)).toEqual([]);
    expect(await feed(Ben, gameId)).toEqual([]);
    expect(await filesOf(gameId)).toEqual([]);
  });

  it('S34 Tom entfernt Annas Foto: Feld offen, Datei weg; nur Anna erfährt es, bis sie ein neues hochlädt', async () => {
    const { Tom, Anna, Ben } = people;
    const gameId = await runningGame();
    const path = await addPhoto(Anna, gameId);
    expect((await removePhoto(Tom, path)).error).toBeNull();
    expect((await deleteFiles(Tom, [path])).error).toBeNull();
    expect(await isDone(gameId, Anna)).toBe(false);
    expect(await filesOf(gameId)).toEqual([]);
    expect(await evidenceFor(Anna.client, gameId)).toEqual([{ user_id: Anna.id, path: null }]);
    for (const person of [Tom, Ben]) expect(await evidenceFor(person.client, gameId)).toEqual([]);
    const next = await addPhoto(Anna, gameId);
    expect(await evidenceFor(Anna.client, gameId)).toEqual([{ user_id: Anna.id, path: next }]);
  });

  it('S34 Tom löscht sein eigenes Foto: kein Hinweis', async () => {
    const { Tom } = people;
    const gameId = await runningGame();
    const path = await addPhoto(Tom, gameId);
    expect((await removePhoto(Tom, path)).error).toBeNull();
    expect(await evidenceFor(Tom.client, gameId)).toEqual([]);
  });

  it('S35 nach dem Ende löscht Anna ihr Foto, Tom entfernt ein anderes: Haken und Rangliste bleiben', async () => {
    const { Tom, Anna } = people;
    const gameId = await runningGame();
    const own = await addPhoto(Anna, gameId, 1);
    const other = await addPhoto(Anna, gameId, 2);
    await endGame(gameId);
    const before = await standings(gameId);
    expect((await removePhoto(Anna, own)).error).toBeNull();
    expect((await removePhoto(Tom, other)).error).toBeNull();
    expect((await deleteFiles(Anna, [own])).error).toBeNull();
    expect((await deleteFiles(Tom, [other])).error).toBeNull();
    expect(await filesOf(gameId)).toEqual([]);
    for (const cell of [1, 2]) expect(await isDone(gameId, Anna, cell)).toBe(true);
    expect(await standings(gameId)).toEqual(before);
    expect((await feed(Tom, gameId)).map((row) => row.photo)).toEqual([null, null]);
  });
});

describe('wer das nicht darf', () => {
  it('V33 Dana und nicht Angemeldete sehen weder Verlauf noch Fotos', async () => {
    const { Anna, Dana } = people;
    const gameId = await runningGame();
    const path = await addPhoto(Anna, gameId);
    expect(await feed(Dana, gameId)).toEqual([]);
    expect(await evidenceFor(Dana.client, gameId)).toEqual([]);
    expect(await canOpen(Dana.client, path)).toBe(false);
    expect((await Dana.client.storage.from(BUCKET).list(`${gameId}/${Anna.id}`)).data).toEqual([]);
    const stranger = anonymousClient();
    expect(await canOpen(stranger, path)).toBe(false);
    expect(reason((await stranger.rpc('game_feed', { game: gameId })).error)).toBe('42501');
    expect(reason((await stranger.from('evidence').select()).error)).toBe('42501');
    const open = await fetch(`${localSupabase().API_URL}/storage/v1/object/public/${BUCKET}/${path}`);
    expect(open.ok).toBe(false);
  });

  it('V33 ein kopierter Link geht nach Ablauf nicht mehr', { timeout: 20_000 }, async () => {
    // Lang genug, dass der Link beim ersten Öffnen auch unter Last noch gilt (Issue #140, F12).
    const LINK_SECONDS = 5;
    const { Anna } = people;
    const gameId = await runningGame();
    const path = await addPhoto(Anna, gameId);
    const { data } = await Anna.client.storage.from(BUCKET).createSignedUrl(path, LINK_SECONDS);
    expect((await fetch(data!.signedUrl)).ok).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, (LINK_SECONDS + 1.5) * 1000));
    expect((await fetch(data!.signedUrl)).ok).toBe(false);
  });

  it('V49 sichern (#42): Dana und der entfernte Ben kommen an kein Foto, Anna auch nach dem Ende', async () => {
    const { Tom, Anna, Ben, Dana } = people;
    const gameId = await runningGame();
    const [own, others] = [await addPhoto(Ben, gameId), await addPhoto(Anna, gameId)];
    for (const path of [own, others]) expect(await canOpen(Ben.client, path)).toBe(true);
    expect((await Tom.client.rpc('remove_player', { game: gameId, player: Ben.id })).error).toBeNull();
    for (const person of [Ben, Dana]) {
      for (const path of [own, others]) expect(await canOpen(person.client, path)).toBe(false);
      expect(await evidenceFor(person.client, gameId)).toEqual([]);
    }
    await endGame(gameId, 3);
    expect(await canOpen(Anna.client, others)).toBe(true);
    for (const person of [Ben, Dana]) expect(await canOpen(person.client, others)).toBe(false);
  });

  it('V34 Ben kann Annas Foto weder ersetzen noch löschen, auch nicht direkt im Speicher', async () => {
    const { Anna, Ben } = people;
    const gameId = await runningGame();
    const task = await taskId(gameId, 1);
    const path = await addPhoto(Anna, gameId);
    expect((await removePhoto(Ben, path)).error?.message).toBe('not_allowed');
    for (const person of [Ben, Anna, people.Tom]) await deleteFiles(person, [path]);
    const storage = Ben.client.storage.from(BUCKET);
    expect(reason((await storage.update(path, new Blob(['anderes'], { type: 'image/jpeg' }), { contentType: 'image/jpeg' })).error)).toBe('403');
    expect(reason((await storage.move(path, newPath(gameId, Ben.id, task))).error)).toBe('404');
    expect((await register(Ben, task, path)).error?.message).toBe('photo_missing');
    expect(await filesOf(gameId)).toEqual([path]);
    for (const change of [
      Ben.client.from('evidence').delete().eq('path', path),
      Ben.client.from('evidence').update({ path: null }).eq('path', path),
      Anna.client.from('evidence').insert({ game_id: gameId, user_id: Anna.id, task_id: await taskId(gameId, 2), path: 'x' }),
    ]) {
      expect(reason((await change).error)).toBe('42501');
    }
    expect(await isDone(gameId, Anna)).toBe(true);
  });

  it('V34 wer entfernt wurde, kann weder Fotos ansehen noch löschen lassen', async () => {
    const { Tom, Anna, Ben } = people;
    const gameId = await runningGame();
    const path = await addPhoto(Anna, gameId);
    expect((await Tom.client.rpc('remove_player', { game: gameId, player: Ben.id })).error).toBeNull();
    expect(await canOpen(Ben.client, path)).toBe(false);
    expect(await feed(Ben, gameId)).toEqual([]);
    expect((await removePhoto(Ben, path)).error?.message).toBe('not_allowed');
  });

  it('V35 vor dem Start und nach dem Ende lädt niemand hoch und ersetzt niemand', async () => {
    const { Anna } = people;
    const waiting = await preparedGame();
    const early = await taskId(waiting, 1);
    expect(reason(await upload(Anna, newPath(waiting, Anna.id, early)))).toBe('403');
    expect((await register(Anna, early, newPath(waiting, Anna.id, early))).error?.message).toBe('game_not_started');

    const gameId = await runningGame();
    const task = await taskId(gameId, 1);
    const old = await addPhoto(Anna, gameId);
    const late = newPath(gameId, Anna.id, task);
    expect(await upload(Anna, late)).toBeNull();
    // Nach der Nachfrist; was in ihr noch ankommen darf, prüft nachfrist.test.ts (#41).
    await endGame(gameId, 2);
    expect(reason(await upload(Anna, newPath(gameId, Anna.id, task)))).toBe('403');
    expect((await register(Anna, task, late, { replaces: old })).error?.message).toBe('game_ended');
    expect(await evidenceFor(Anna.client, gameId)).toEqual([{ user_id: Anna.id, path: old }]);
  });

  it('V36 Felder mit anderem Nachweis gehen nicht per Foto, Fotofelder nicht ohne; mehrere Nachweise: mehrere-nachweise.test.ts (#50)', async () => {
    const { Anna } = people;
    const gameId = await runningGame();
    for (const cell of [4, 5, 7]) {
      const task = await taskId(gameId, cell);
      const path = newPath(gameId, Anna.id, task);
      expect(reason(await upload(Anna, path))).toBe('403');
      expect((await register(Anna, task, path)).error?.message).toBe('photo_not_allowed');
    }
    expect((await Anna.client.rpc('check_cell', { task: await taskId(gameId, 1) })).error?.message).toBe('proof_required');
  });

  it('V37 niemand legt Dateien in fremden Spielen, unter fremdem Namen oder anderswo ab', async () => {
    const { Anna, Ben, Dana } = people;
    const gameId = await runningGame();
    const other = await runningGame();
    const task = await taskId(gameId, 1);
    expect(reason(await upload(Dana, newPath(gameId, Dana.id, task)))).toBe('403');
    expect(reason(await upload(Ben, newPath(gameId, Anna.id, task)))).toBe('403');
    expect(reason(await upload(Ben, newPath(other, Ben.id, task)))).toBe('403');
    for (const path of ['foto.jpg', `${gameId}/foto.jpg`, `${gameId}/${Ben.id}/${task}/foto.jpg`, `${gameId}/${Ben.id}/${task}/../x.jpg`]) {
      expect(reason(await upload(Ben, path))).toBe('403');
    }
    expect(reason(await upload(Ben, newPath(gameId, Ben.id, task), 'text/html'))).toBe('415');
    expect(reason(await upload({ client: anonymousClient(), id: '' }, newPath(gameId, Ben.id, task)))).toBe('403');
    // Ein Link zum späteren Hochladen gälte auch nach dem Spielende noch.
    expect(reason((await Ben.client.storage.from(BUCKET).createSignedUploadUrl(newPath(gameId, Ben.id, task))).error)).toBe('403');
    expect(await filesOf(gameId)).toEqual([]);
  });
});

describe('gleichzeitig', () => {
  it('G22 Tom entfernt zuerst: Annas Ersetzen wird abgelehnt, das Feld bleibt offen', async () => {
    const { Tom, Anna } = people;
    const gameId = await runningGame();
    const task = await taskId(gameId, 1);
    const old = await addPhoto(Anna, gameId);
    const next = newPath(gameId, Anna.id, task);
    expect(await upload(Anna, next)).toBeNull();
    const tom = await sessionAs(Tom.id);
    const anna = await sessionAs(Anna.id);
    await tom.query('select public.remove_photo($1)', [old]);
    const replacing = finish(anna, 'select public.add_photo($1, $2, $3)', [task, next, old]);
    await untilWaiting(anna);
    expect(await finish(tom, 'select 1')).toBeNull();
    expect(await replacing).toBe('photo_changed');
    expect(await isDone(gameId, Anna)).toBe(false);
    expect(await evidenceFor(Anna.client, gameId)).toEqual([{ user_id: Anna.id, path: null }]);
  });

  it('G22 Anna ersetzt zuerst: Toms Entfernen des alten Fotos wird abgelehnt, das neue bleibt', async () => {
    const { Tom, Anna } = people;
    const gameId = await runningGame();
    const task = await taskId(gameId, 1);
    const old = await addPhoto(Anna, gameId);
    const next = newPath(gameId, Anna.id, task);
    expect(await upload(Anna, next)).toBeNull();
    const anna = await sessionAs(Anna.id);
    const tom = await sessionAs(Tom.id);
    await anna.query('select public.add_photo($1, $2, $3)', [task, next, old]);
    const removing = finish(tom, 'select public.remove_photo($1)', [old]);
    await untilWaiting(tom);
    expect(await finish(anna, 'select 1')).toBeNull();
    expect(await removing).toBe('photo_gone');
    expect(await isDone(gameId, Anna)).toBe(true);
    expect(await evidenceFor(Tom.client, gameId)).toEqual([{ user_id: Anna.id, path: next }]);
  });

  it('G22 zwei Handys von Anna laden zum selben offenen Feld hoch: Es bleibt das erste Foto', async () => {
    const { Anna } = people;
    const gameId = await runningGame();
    const first = await addPhoto(Anna, gameId);
    const task = await taskId(gameId, 1);
    const second = newPath(gameId, Anna.id, task);
    expect(await upload(Anna, second)).toBeNull();
    expect((await register(Anna, task, second)).error?.message).toBe('photo_changed');
    expect(await evidenceFor(Anna.client, gameId)).toEqual([{ user_id: Anna.id, path: first }]);
  });
});

describe('Dateien aufräumen', () => {
  it('G23 Anna wird entfernt: Fotos und Verlaufseinträge sind weg, Toms App löscht die Dateien', async () => {
    const { Tom, Anna, Ben } = people;
    const gameId = await runningGame();
    await addPhoto(Anna, gameId);
    const bens = await addPhoto(Ben, gameId);
    expect((await Tom.client.rpc('remove_player', { game: gameId, player: Anna.id })).error).toBeNull();
    expect(inShort(await feed(Tom, gameId))).toEqual(['Ben: Aufgabe 1']);
    await cleanUp(Tom);
    expect(await filesOf(gameId)).toEqual([bens]);
  });

  it('G23 Anna tritt aus: Ihre eigene App löscht die Dateien', async () => {
    const { Anna } = people;
    const gameId = await runningGame();
    await addPhoto(Anna, gameId);
    expect((await Anna.client.rpc('leave_game', { game: gameId })).error).toBeNull();
    await cleanUp(Anna);
    expect(await filesOf(gameId)).toEqual([]);
  });

  it('G20 eine Datei ohne Eintrag gilt erst nach einer Stunde als Rest, damit kein laufendes Hochladen verschwindet', async () => {
    const { Anna, Ben, Dana } = people;
    const gameId = await runningGame();
    const path = newPath(gameId, Anna.id, await taskId(gameId, 1));
    expect(await upload(Anna, path)).toBeNull();
    expect(await cleanUp(Anna)).toEqual([]);
    await db.query("update storage.objects set created_at = now() - interval '61 minutes' where name = $1", [path]);
    for (const person of [Ben, Dana]) expect(await cleanUp(person)).toEqual([]);
    expect(await cleanUp(Anna)).toEqual([path]);
    expect(await filesOf(gameId)).toEqual([]);
  });

  it('gültige Fotos gelten nie als Rest, auch nicht nach Stunden oder nach dem Ende', async () => {
    const { Tom, Anna } = people;
    const gameId = await runningGame();
    const path = await addPhoto(Anna, gameId);
    await db.query("update storage.objects set created_at = now() - interval '5 hours' where name = $1", [path]);
    await endGame(gameId);
    for (const person of [Tom, Anna]) expect(await cleanUp(person)).toEqual([]);
    expect(await filesOf(gameId)).toEqual([path]);
  });

  it('S60, G44 Toms Konto wird gelöscht: Keine Datei seines Spiels bleibt; bricht es ab, macht die nächste App weiter', async () => {
    const who = await newPeople();
    const gameId = await runningGame(who);
    const others = await createGameFor(who.Ben.id, { size: 3, shuffle_per_player: false });
    const paths = [await addPhoto(who.Tom, gameId), await addPhoto(who.Anna, gameId), await addPhoto(who.Ben, gameId)];
    expect((await adminClient().auth.admin.deleteUser(who.Tom.id)).error).toBeNull();
    expect(await filesOf(gameId)).toHaveLength(3);
    // Niemand kann die Reste noch ansehen, nur löschen.
    for (const person of [who.Anna, who.Dana]) expect(await canOpen(person.client, paths[1]!)).toBe(false);
    expect((await who.Dana.client.storage.from(BUCKET).list(gameId)).data).toEqual([]);
    const { data } = await who.Dana.client.rpc('evidence_leftovers');
    expect([...(data as string[])].sort()).toEqual([...paths].sort());
    // Abgebrochen nach der ersten Datei, dann noch einmal von vorn.
    expect((await deleteFiles(who.Dana, [paths[0]!])).error).toBeNull();
    expect(await filesOf(gameId)).toHaveLength(2);
    expect(await cleanUp(people.Dana)).toHaveLength(2);
    expect(await filesOf(gameId)).toEqual([]);
    expect(await cleanUp(people.Dana)).toEqual([]);
    expect((await adminClient().from('games').select('id').eq('id', others)).data).toHaveLength(1);
  });

  it('S61 Annas Konto wird gelöscht: Ihre Fotos sind weg, Toms Spiel und Bens Fotos bleiben', async () => {
    const who = await newPeople();
    const gameId = await runningGame(who);
    await addPhoto(who.Anna, gameId);
    const bens = await addPhoto(who.Ben, gameId);
    expect((await adminClient().auth.admin.deleteUser(who.Anna.id)).error).toBeNull();
    await cleanUp(people.Dana);
    expect(await filesOf(gameId)).toEqual([bens]);
    expect(inShort(await feed(who.Tom, gameId))).toEqual(['Ben: Aufgabe 1']);
  });
});

describe('Verlauf', () => {
  it('S36 neueste zuerst: Foto, ohne Nachweis, bestätigt und Bingo; Zurückgenommenes verschwindet samt Bingo', async () => {
    const { Tom, Anna, Ben, Carla } = people;
    const gameId = await runningGame();
    const photo = await addPhoto(Anna, gameId, 1, { phoneTime: ago(60) });
    const asked = await Anna.client.rpc('request_confirmation', { task: await taskId(gameId, 4), phone_time: ago(50) });
    expect((await Carla.client.rpc('answer_request', { request: asked.data as string, confirm: true })).error).toBeNull();
    for (const [cell, minutes] of [[7, 40], [8, 30], [9, 20]] as const) {
      const { error } = await Ben.client.rpc('check_cell', { task: await taskId(gameId, cell), phone_time: ago(minutes) });
      expect(error).toBeNull();
    }
    const rows = await feed(Tom, gameId);
    expect(inShort(rows)).toEqual([
      'Ben: Bingo', 'Ben: Aufgabe 9', 'Ben: Aufgabe 8', 'Ben: Aufgabe 7', 'Anna: Aufgabe 4', 'Anna: Aufgabe 1',
    ]);
    expect(rows[4]).toMatchObject({ kind: 'cell', confirmed: true, confirmed_by: 'Carla', photo: null });
    expect(rows[5]).toMatchObject({ kind: 'cell', confirmed: false, confirmed_by: null, photo });
    expect((await Ben.client.rpc('uncheck_cell', { task: await taskId(gameId, 8) })).error).toBeNull();
    expect(inShort(await feed(Tom, gameId))).toEqual(['Ben: Aufgabe 9', 'Ben: Aufgabe 7', 'Anna: Aufgabe 4', 'Anna: Aufgabe 1']);
  });

  it('S36 schließt ein Haken zwei Reihen, stehen zwei Bingos da', async () => {
    const { Tom, Ben } = people;
    const gameId = await runningGame();
    await checked(gameId, Ben, [7, 8, 3, 6], 30);
    await checked(gameId, Ben, [9], 10);
    expect(inShort(await feed(Tom, gameId)).slice(0, 3)).toEqual(['Ben: Bingo', 'Ben: Bingo', 'Ben: Aufgabe 9']);
  });

  it('S36 bestätigt von jemandem, der nicht mehr mitspielt: bestätigt, ohne Namen', async () => {
    const { Tom, Anna, Carla } = people;
    const gameId = await runningGame();
    const asked = await Anna.client.rpc('request_confirmation', { task: await taskId(gameId, 4) });
    await Carla.client.rpc('answer_request', { request: asked.data as string, confirm: true });
    expect((await Carla.client.rpc('leave_game', { game: gameId })).error).toBeNull();
    expect(await feed(Tom, gameId)).toMatchObject([{ confirmed: true, confirmed_by: null }]);
  });

  it('G24 20 auf einmal; „Mehr laden“ macht genau dort weiter, auch bei gleichem Zeitpunkt und neuen Einträgen', async () => {
    const { Tom, Anna, Ben } = people;
    const gameId = await runningGame(people, 5);
    // 25 Haken zum selben Zeitpunkt mit 12 Bingos (5 Zeilen, 5 Spalten, 2 Diagonalen).
    await checked(gameId, Anna, Array.from({ length: 25 }, (_, index) => index + 1), 30);
    const first = await feed(Tom, gameId);
    expect(first).toHaveLength(20);
    await checked(gameId, Ben, [7], 1);
    const last = first.at(-1)!;
    const second = await feed(Tom, gameId, { before_time: last.happened_at, before_key: last.entry_key });
    expect(second).toHaveLength(17);
    const keys = [...first, ...second].map((row) => row.entry_key);
    expect(new Set(keys).size).toBe(37);
    expect(inShort(await feed(Tom, gameId))[0]).toBe('Ben: Aufgabe 7');
  });

  it('vor dem Start ist der Verlauf leer', async () => {
    expect(await feed(people.Tom, await preparedGame())).toEqual([]);
  });
});
