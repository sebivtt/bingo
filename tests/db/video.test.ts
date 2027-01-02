// Video als Nachweis über Datenbank und Speicher (Issue #10, Szenarien S39, S42–S46, S62, S63, V38–V43, G30–G32). Läuft
// gegen die lokale Supabase (`npm run db:start`); Tom (Ersteller), Anna, Ben, Carla, Dana (nicht im Spiel) und alle
// Adressen sind erfunden, die „Videos“ nur ein paar Bytes. 3×3 ohne eigene Anordnung: „Aufgabe 1“ und „Aufgabe 2“
// verlangen ein Video, 3 ein Foto, 4 eine Bestätigung, 5 Foto oder Video, der Rest nichts.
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

const VIDEOS = 'evidence-videos';
const PICTURES = 'evidence';
const PROOFS = [['video'], ['video'], ['photo'], ['confirmation'], ['photo', 'video']];
const NAMES = ['Tom', 'Anna', 'Ben', 'Carla', 'Dana'] as const;

let people: Record<Name, Person>;
const db = new pg.Client({ connectionString: localSupabase().DB_URL });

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
async function emptyBuckets() {
  for (const bucket of [VIDEOS, PICTURES]) {
    const { rows } = await db.query<{ name: string }>('select name from storage.objects where bucket_id = $1', [bucket]);
    if (rows.length > 0) await adminClient().storage.from(bucket).remove(rows.map((row) => row.name));
  }
}

beforeAll(async () => {
  await db.connect();
  people = await newPeople();
});
beforeEach(emptyBuckets);
afterAll(async () => {
  await emptyBuckets();
  await db.end();
});

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

async function preparedGame(who = people): Promise<string> {
  const gameId = await createGameFor(who.Tom.id, { size: 3, shuffle_per_player: false });
  await addTasks(gameId, fullBoard(3).map((task, index) => ({ ...task, proof_types: PROOFS[index] ?? ['none'] })));
  for (const name of ['Anna', 'Ben', 'Carla'] as const) await addPlayer(gameId, who[name].id);
  return gameId;
}

async function runningGame(who = people): Promise<string> {
  const gameId = await preparedGame(who);
  const { error } = await adminClient().from('games').update({ started_at: ago(48 * 60) }).eq('id', gameId);
  if (error) throw error;
  return gameId;
}

async function taskId(gameId: string, cell: number): Promise<string> {
  const { data, error } = await adminClient().from('tasks').select('id').eq('game_id', gameId).eq('text', `Aufgabe ${cell}`).single();
  if (error) throw error;
  return (data as { id: string }).id;
}

const newPath = (gameId: string, userId: string, task: string, ending = 'mp4') => `${gameId}/${userId}/${task}/${randomUUID()}.${ending}`;
const thumbOf = (video: string) => video.replace(/\.(mp4|mov)$/, '.thumb.jpg');

async function upload(person: Person, path: string, { type = 'video/mp4', bucket = VIDEOS, content = 'erfundenes Video' as string | Uint8Array<ArrayBuffer> } = {}) {
  return (await person.client.storage.from(bucket).upload(path, new Blob([content], { type }), { contentType: type })).error;
}
const uploadThumb = (person: Person, video: string) => upload(person, thumbOf(video), { type: 'image/jpeg', bucket: PICTURES });

/** Legt Video und Vorschaubild ab, ohne sie einzutragen. */
async function uploaded(person: Person, gameId: string, cell = 1, ending = 'mp4'): Promise<string> {
  const path = newPath(gameId, person.id, await taskId(gameId, cell), ending);
  expect(await uploadThumb(person, path)).toBeNull();
  expect(await upload(person, path, { type: ending === 'mov' ? 'video/quicktime' : 'video/mp4' })).toBeNull();
  return path;
}

type AddOptions = { replaces?: string | null; phoneTime?: string; seconds?: number };
const register = async (person: Person, task: string, video: string, { replaces = null, phoneTime, seconds = 20 }: AddOptions = {}) =>
  person.client.rpc('add_video', { task, video, seconds, replaces, ...(phoneTime ? { phone_time: phoneTime } : {}) });

async function addVideo(person: Person, gameId: string, cell = 1, options: AddOptions = {}): Promise<string> {
  const path = await uploaded(person, gameId, cell);
  expect((await register(person, await taskId(gameId, cell), path, options)).error).toBeNull();
  return path;
}

const remove = (person: Person, video: string) => person.client.rpc('remove_photo', { photo: video });
async function deleteFiles(person: Person, videos: string[]) {
  await person.client.storage.from(VIDEOS).remove(videos);
  await person.client.storage.from(PICTURES).remove(videos.map(thumbOf));
}

/** Was zu diesem Spiel in beiden Speichern liegt. */
async function filesOf(gameId: string): Promise<string[]> {
  const { rows } = await db.query<{ name: string }>(
    'select name from storage.objects where bucket_id = any ($1) and starts_with(name, $2) order by name',
    [[VIDEOS, PICTURES], `${gameId}/`],
  );
  return rows.map((row) => row.name);
}
const both = (...videos: string[]) => videos.flatMap((video) => [video, thumbOf(video)]).sort();

async function leftovers(person: Person): Promise<string[]> {
  const { data, error } = await person.client.rpc('evidence_leftovers');
  if (error) throw error;
  return data as string[];
}
async function cleanUp(person: Person) {
  const paths = await leftovers(person);
  const pictures = paths.filter((path) => path.endsWith('.jpg'));
  const videos = paths.filter((path) => !path.endsWith('.jpg'));
  if (videos.length > 0) expect((await person.client.storage.from(VIDEOS).remove(videos)).error).toBeNull();
  if (pictures.length > 0) expect((await person.client.storage.from(PICTURES).remove(pictures)).error).toBeNull();
  return paths;
}

async function cellRow(gameId: string, person: Person, cell = 1) {
  const { data } = await adminClient().from('board_cells').select('checked_at, arrived_at').eq('user_id', person.id).eq('task_id', await taskId(gameId, cell)).single();
  return data as { checked_at: string | null; arrived_at: string | null };
}
const isDone = async (gameId: string, person: Person, cell = 1) => (await cellRow(gameId, person, cell)).checked_at !== null;

async function evidenceFor(viewer: SupabaseClient, gameId: string) {
  const { data, error } = await viewer.from('evidence').select('user_id, path, seconds').eq('game_id', gameId);
  if (error) throw error;
  return data;
}

async function canOpen(client: SupabaseClient, video: string): Promise<boolean> {
  const results = await Promise.all([
    client.storage.from(VIDEOS).createSignedUrl(video, 60),
    client.storage.from(VIDEOS).download(video),
    client.storage.from(PICTURES).createSignedUrl(thumbOf(video), 60),
    client.storage.from(PICTURES).download(thumbOf(video)),
  ]);
  const opened = results.map((result) => result.error === null);
  expect(new Set(opened).size).toBe(1);
  return opened[0]!;
}

async function feed(person: Person, gameId: string) {
  const { data, error } = await person.client.rpc('game_feed', { game: gameId });
  if (error) throw error;
  return data as { player_name: string; task_text: string; photo: string | null; seconds: number | null }[];
}

describe('Video hinzufügen und ersetzen', () => {
  it('S39 Ben lädt ein Video hoch: Feld erledigt, alle Mitspieler können Video und Vorschaubild öffnen', async () => {
    const { Tom, Anna, Ben } = people;
    const gameId = await runningGame();
    const path = await addVideo(Ben, gameId);
    expect(await isDone(gameId, Ben)).toBe(true);
    for (const person of [Tom, Anna, Ben]) {
      expect(await evidenceFor(person.client, gameId)).toEqual([{ user_id: Ben.id, path, seconds: 20 }]);
      expect(await canOpen(person.client, path)).toBe(true);
    }
    expect(await feed(Anna, gameId)).toMatchObject([{ player_name: 'Ben', task_text: 'Aufgabe 1', photo: path, seconds: 20 }]);
  });

  it('S42 ein Video vom iPhone (MOV): Es zählt der Zeitpunkt des Hochladens auf dem Handy', async () => {
    const { Ben } = people;
    const gameId = await runningGame();
    const path = await uploaded(Ben, gameId, 1, 'mov');
    const phoneTime = ago(30);
    expect((await register(Ben, await taskId(gameId, 1), path, { phoneTime })).error).toBeNull();
    expect(Date.parse((await cellRow(gameId, Ben)).checked_at!)).toBe(Date.parse(phoneTime));
  });

  it('S43 Ben ersetzt sein Video: Haken und Zeitpunkt bleiben, altes Video und Vorschaubild gehen', async () => {
    const { Anna, Ben } = people;
    const gameId = await runningGame();
    const old = await addVideo(Ben, gameId, 1, { phoneTime: ago(30) });
    const before = await cellRow(gameId, Ben);
    const path = await addVideo(Ben, gameId, 1, { replaces: old, seconds: 7 });
    expect(await cellRow(gameId, Ben)).toEqual(before);
    expect(await evidenceFor(Anna.client, gameId)).toEqual([{ user_id: Ben.id, path, seconds: 7 }]);
    expect(await canOpen(Anna.client, old)).toBe(false);
    await deleteFiles(Ben, [old]);
    expect(await filesOf(gameId)).toEqual(both(path));
  });

  it('G30 fehlt das Video oder das Vorschaubild im Speicher, bleibt das Feld offen; niemand sonst sieht etwas', async () => {
    const { Tom, Ben } = people;
    const gameId = await runningGame();
    const task = await taskId(gameId, 1);
    const onlyThumb = newPath(gameId, Ben.id, task);
    expect(await uploadThumb(Ben, onlyThumb)).toBeNull();
    const onlyVideo = newPath(gameId, Ben.id, task);
    expect(await upload(Ben, onlyVideo)).toBeNull();
    for (const path of [onlyThumb, onlyVideo]) {
      expect((await register(Ben, task, path)).error?.message).toBe('photo_missing');
      expect(await canOpen(Tom.client, path)).toBe(false);
    }
    expect(await isDone(gameId, Ben)).toBe(false);
  });

  it('G30 dieselbe Meldung zweimal (Antwort verloren): kein Fehler, der erste Zeitpunkt', async () => {
    const { Ben } = people;
    const gameId = await runningGame();
    const path = await addVideo(Ben, gameId);
    const before = await cellRow(gameId, Ben);
    expect((await register(Ben, await taskId(gameId, 1), path)).error).toBeNull();
    expect(await cellRow(gameId, Ben)).toEqual(before);
  });
});

describe('löschen und entfernen', () => {
  it('S44 „Doch nicht erledigt“: Video und Vorschaubild weg, Feld offen, Verlaufseintrag weg', async () => {
    const { Ben, Carla } = people;
    const gameId = await runningGame();
    const path = await addVideo(Ben, gameId);
    expect((await remove(Ben, path)).error).toBeNull();
    await deleteFiles(Ben, [path]);
    expect(await isDone(gameId, Ben)).toBe(false);
    expect(await feed(Carla, gameId)).toEqual([]);
    expect(await filesOf(gameId)).toEqual([]);
  });

  it('S45 Tom entfernt Bens Video: Feld offen, Dateien weg; nur Ben erfährt es', async () => {
    const { Tom, Anna, Ben } = people;
    const gameId = await runningGame();
    const path = await addVideo(Ben, gameId);
    expect((await remove(Tom, path)).error).toBeNull();
    await deleteFiles(Tom, [path]);
    expect(await isDone(gameId, Ben)).toBe(false);
    expect(await filesOf(gameId)).toEqual([]);
    expect(await evidenceFor(Ben.client, gameId)).toEqual([{ user_id: Ben.id, path: null, seconds: null }]);
    expect(await evidenceFor(Anna.client, gameId)).toEqual([]);
    await addVideo(Ben, gameId);
    expect(await isDone(gameId, Ben)).toBe(true);
  });

  it('S46 nach dem Ende gelöscht: Das Feld bleibt erledigt, die Rangliste gleich', async () => {
    const { Tom, Ben } = people;
    const gameId = await runningGame();
    const own = await addVideo(Ben, gameId, 1);
    const other = await addVideo(Ben, gameId, 2);
    await endGame(gameId);
    const standings = async () => (await Tom.client.rpc('leaderboard', { game: gameId })).data as unknown;
    const before = await standings();
    expect((await remove(Ben, own)).error).toBeNull();
    expect((await remove(Tom, other)).error).toBeNull();
    await deleteFiles(Ben, [own]);
    await deleteFiles(Tom, [other]);
    expect(await filesOf(gameId)).toEqual([]);
    for (const cell of [1, 2]) expect(await isDone(gameId, Ben, cell)).toBe(true);
    expect(await standings()).toEqual(before);
  });
});

describe('wer das nicht darf', () => {
  it('V38 Dana, Entfernte und nicht Angemeldete sehen weder Videos noch Vorschaubilder', async () => {
    const { Tom, Anna, Ben, Dana } = people;
    const gameId = await runningGame();
    const path = await addVideo(Ben, gameId);
    expect((await Tom.client.rpc('remove_player', { game: gameId, player: Anna.id })).error).toBeNull();
    for (const client of [Dana.client, Anna.client, anonymousClient()]) expect(await canOpen(client, path)).toBe(false);
    expect(await evidenceFor(Dana.client, gameId)).toEqual([]);
    for (const [bucket, file] of [[VIDEOS, path], [PICTURES, thumbOf(path)]] as const) {
      expect((await Dana.client.storage.from(bucket).list(`${gameId}/${Ben.id}`)).data).toEqual([]);
      expect((await fetch(`${localSupabase().API_URL}/storage/v1/object/public/${bucket}/${file}`)).ok).toBe(false);
    }
  });

  it('V38 ein kopierter Link geht nach Ablauf nicht mehr', { timeout: 20_000 }, async () => {
    // Lang genug, dass der Link beim ersten Öffnen auch unter Last noch gilt (Issue #140, F12).
    const LINK_SECONDS = 5;
    const { Ben } = people;
    const gameId = await runningGame();
    const path = await addVideo(Ben, gameId);
    const links = await Promise.all([
      Ben.client.storage.from(VIDEOS).createSignedUrl(path, LINK_SECONDS),
      Ben.client.storage.from(PICTURES).createSignedUrl(thumbOf(path), LINK_SECONDS),
    ]);
    for (const { data } of links) expect((await fetch(data!.signedUrl)).ok).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, (LINK_SECONDS + 1.5) * 1000));
    for (const { data } of links) expect((await fetch(data!.signedUrl)).ok).toBe(false);
  });

  it('V39 Anna kann Bens Video weder ersetzen noch löschen, auch nicht direkt im Speicher', async () => {
    const { Tom, Anna, Ben } = people;
    const gameId = await runningGame();
    const task = await taskId(gameId, 1);
    const path = await addVideo(Ben, gameId);
    expect((await remove(Anna, path)).error?.message).toBe('not_allowed');
    // Auch Ben und Tom nicht, solange das Video gilt; das Vorschaubild ist genauso geschützt.
    for (const person of [Anna, Ben, Tom]) await deleteFiles(person, [path]);
    expect(reason((await Anna.client.storage.from(VIDEOS).update(path, new Blob(['x'], { type: 'video/mp4' }), { contentType: 'video/mp4' })).error)).toBe('403');
    expect(reason((await Ben.client.storage.from(PICTURES).update(thumbOf(path), new Blob(['x'], { type: 'image/jpeg' }), { contentType: 'image/jpeg' })).error)).toBe('403');
    expect((await register(Anna, task, path)).error?.message).toBe('photo_missing');
    expect(await filesOf(gameId)).toEqual(both(path));
    expect(await isDone(gameId, Ben)).toBe(true);
  });

  it('V40 vor dem Start und nach dem Ende lädt niemand hoch und ersetzt niemand', async () => {
    const { Ben } = people;
    const waiting = await preparedGame();
    const early = newPath(waiting, Ben.id, await taskId(waiting, 1));
    expect(reason(await upload(Ben, early))).toBe('403');
    expect(reason(await uploadThumb(Ben, early))).toBe('403');
    const gameId = await runningGame();
    const task = await taskId(gameId, 1);
    const old = await addVideo(Ben, gameId);
    const late = await uploaded(Ben, gameId);
    // Nach der Nachfrist; was in ihr noch ankommen darf, prüft nachfrist.test.ts (#41).
    await endGame(gameId, 2);
    expect(reason(await upload(Ben, newPath(gameId, Ben.id, task)))).toBe('403');
    expect((await register(Ben, task, late, { replaces: old })).error?.message).toBe('game_ended');
    expect(await evidenceFor(Ben.client, gameId)).toEqual([{ user_id: Ben.id, path: old, seconds: 20 }]);
  });

  it('V41 andere Felder gehen nicht per Video, Video-Felder nicht per Foto und nicht ohne; mehrere Nachweise: mehrere-nachweise.test.ts (#50)', async () => {
    const { Ben } = people;
    const gameId = await runningGame();
    for (const cell of [3, 4, 6]) {
      const task = await taskId(gameId, cell);
      const path = newPath(gameId, Ben.id, task);
      expect(reason(await upload(Ben, path))).toBe('403');
      expect(reason(await uploadThumb(Ben, path))).toBe('403');
      expect((await register(Ben, task, path)).error?.message).toBe('video_not_allowed');
    }
    const task = await taskId(gameId, 1);
    const path = await uploaded(Ben, gameId);
    for (const photo of [newPath(gameId, Ben.id, task, 'jpg'), path, thumbOf(path)]) {
      expect((await Ben.client.rpc('add_photo', { task, photo })).error?.message).toBe('photo_not_allowed');
    }
    expect((await register(Ben, task, thumbOf(path))).error?.message).toBe('photo_missing');
    expect((await Ben.client.rpc('check_cell', { task })).error?.message).toBe('proof_required');
    expect(await isDone(gameId, Ben)).toBe(false);
  });

  it('V41 auf einem Foto-Feld gilt weder ein Video noch ein Vorschaubild als Foto', async () => {
    const { Ben } = people;
    const gameId = await runningGame();
    const task = await taskId(gameId, 3);
    const video = newPath(gameId, Ben.id, task);
    for (const photo of [video, thumbOf(video)]) {
      expect((await Ben.client.rpc('add_photo', { task, photo })).error?.message).toBe('photo_missing');
    }
  });

  it('V42 der Speicher lehnt Dateien über 25 MB, andere Dateien und Videos am falschen Ort ab', async () => {
    const { Ben } = people;
    const gameId = await runningGame();
    const path = async () => newPath(gameId, Ben.id, await taskId(gameId, 1));
    expect(reason(await upload(Ben, await path(), { content: new Uint8Array(25 * 1024 * 1024 + 1) }))).toBe('413');
    for (const type of ['image/jpeg', 'text/html', 'application/pdf']) expect(reason(await upload(Ben, await path(), { type }))).toBe('415');
    expect(reason(await upload(Ben, await path(), { bucket: PICTURES, type: 'video/mp4' }))).toBe('415');
    expect(reason(await upload(Ben, await path(), { bucket: PICTURES, type: 'image/jpeg' }))).toBe('403');
    expect(reason(await upload(Ben, thumbOf(await path())))).toBe('403');
    expect(await filesOf(gameId)).toEqual([]);
    expect(await upload(Ben, await path(), { content: new Uint8Array(25 * 1024 * 1024) })).toBeNull();
  });

  it('V43 niemand legt Dateien in fremden Spielen, unter fremdem Namen oder anderswo ab', async () => {
    const { Anna, Ben, Dana } = people;
    const gameId = await runningGame();
    const other = await runningGame();
    const task = await taskId(gameId, 1);
    for (const [person, path] of [
      [Dana, newPath(gameId, Dana.id, task)],
      [Anna, newPath(gameId, Ben.id, task)],
      [Anna, newPath(other, Anna.id, task)],
      [{ client: anonymousClient(), id: '' }, newPath(gameId, Ben.id, task)],
    ] as const) {
      expect(reason(await upload(person, path))).toBe('403');
      expect(reason(await uploadThumb(person, path))).toBe('403');
    }
    for (const path of ['fahrt.mp4', `${gameId}/fahrt.mp4`, `${gameId}/${Ben.id}/${task}/fahrt.mp4`]) expect(reason(await upload(Ben, path))).toBe('403');
    expect(reason((await Ben.client.storage.from(VIDEOS).createSignedUploadUrl(newPath(gameId, Ben.id, task))).error)).toBe('403');
    expect(await filesOf(gameId)).toEqual([]);
  });

  it('die Länge ist immer angegeben und höchstens 30 Sekunden', async () => {
    const { Ben } = people;
    const gameId = await runningGame();
    const task = await taskId(gameId, 1);
    const path = await uploaded(Ben, gameId);
    for (const seconds of [31, -1, null]) {
      expect(reason((await Ben.client.rpc('add_video', { task, video: path, seconds })).error)).toBe('evidence_seconds_only_for_videos');
    }
    expect(await isDone(gameId, Ben)).toBe(false);
  });
});

describe('gleichzeitig', () => {
  it('G31 Tom entfernt zuerst: Bens Ersetzen wird abgelehnt, das Feld bleibt offen', async () => {
    const { Tom, Ben } = people;
    const gameId = await runningGame();
    const old = await addVideo(Ben, gameId);
    const next = await uploaded(Ben, gameId);
    const tom = await sessionAs(Tom.id);
    const ben = await sessionAs(Ben.id);
    await tom.query('select public.remove_photo($1)', [old]);
    const replacing = finish(ben, 'select public.add_video($1, $2, 20, $3)', [await taskId(gameId, 1), next, old]);
    await untilWaiting(ben);
    expect(await finish(tom, 'select 1')).toBeNull();
    expect(await replacing).toBe('photo_changed');
    expect(await isDone(gameId, Ben)).toBe(false);
  });

  it('G31 Ben ersetzt zuerst: Toms Entfernen des alten Videos wird abgelehnt, das neue bleibt', async () => {
    const { Tom, Ben } = people;
    const gameId = await runningGame();
    const old = await addVideo(Ben, gameId);
    const next = await uploaded(Ben, gameId);
    const ben = await sessionAs(Ben.id);
    const tom = await sessionAs(Tom.id);
    await ben.query('select public.add_video($1, $2, 20, $3)', [await taskId(gameId, 1), next, old]);
    const removing = finish(tom, 'select public.remove_photo($1)', [old]);
    await untilWaiting(tom);
    expect(await finish(ben, 'select 1')).toBeNull();
    expect(await removing).toBe('photo_gone');
    expect(await evidenceFor(Tom.client, gameId)).toEqual([{ user_id: Ben.id, path: next, seconds: 20 }]);
  });
});

describe('Dateien aufräumen', () => {
  it('G32 Ben wird entfernt: Verlaufseintrag weg, Toms App löscht Video und Vorschaubild', async () => {
    const { Tom, Anna, Ben } = people;
    const gameId = await runningGame();
    await addVideo(Ben, gameId);
    const annas = await addVideo(Anna, gameId);
    expect((await Tom.client.rpc('remove_player', { game: gameId, player: Ben.id })).error).toBeNull();
    expect(await feed(Tom, gameId)).toMatchObject([{ player_name: 'Anna' }]);
    await cleanUp(Tom);
    expect(await filesOf(gameId)).toEqual(both(annas));
  });

  it('G30 Reste eines abgebrochenen Hochladens gelten nach einer Stunde als übrig, gültige Videos nie', async () => {
    const { Tom, Ben } = people;
    const gameId = await runningGame();
    const valid = await addVideo(Ben, gameId);
    const rest = await uploaded(Ben, gameId, 2);
    expect(await leftovers(Ben)).toEqual([]);
    await db.query("update storage.objects set created_at = now() - interval '61 minutes' where starts_with(name, $1)", [`${gameId}/`]);
    expect((await leftovers(Ben)).sort()).toEqual(both(rest));
    expect((await leftovers(Tom)).sort()).toEqual(both(rest));
    await cleanUp(Ben);
    expect(await filesOf(gameId)).toEqual(both(valid));
  });

  it('S62 Toms Konto wird gelöscht: Kein Video und kein Vorschaubild seines Spiels bleibt', async () => {
    const who = await newPeople();
    const gameId = await runningGame(who);
    const videos = [await addVideo(who.Tom, gameId), await addVideo(who.Ben, gameId), await addVideo(who.Carla, gameId)];
    expect((await adminClient().auth.admin.deleteUser(who.Tom.id)).error).toBeNull();
    for (const person of [who.Ben, who.Dana]) expect(await canOpen(person.client, videos[2]!)).toBe(false);
    // Bricht das Löschen ab, macht die nächste App weiter (G44 aus #9).
    await deleteFiles(who.Dana, [videos[0]!]);
    expect(await filesOf(gameId)).toHaveLength(4);
    expect(await cleanUp(people.Dana)).toHaveLength(4);
    expect(await filesOf(gameId)).toEqual([]);
  });

  it('S63 Bens Konto wird gelöscht: Seine Videos sind weg, Toms Spiel und Carlas Videos bleiben', async () => {
    const who = await newPeople();
    const gameId = await runningGame(who);
    await addVideo(who.Ben, gameId);
    const carlas = await addVideo(who.Carla, gameId);
    expect((await adminClient().auth.admin.deleteUser(who.Ben.id)).error).toBeNull();
    await cleanUp(people.Dana);
    expect(await filesOf(gameId)).toEqual(both(carlas));
    expect(await feed(who.Tom, gameId)).toMatchObject([{ player_name: 'Carla' }]);
  });
});
