// Angefangene Videos über das fortsetzbare Hochladen (Issue #74, Szenarien V110–V113, G194), an der App vorbei direkt am
// Speicher. Läuft gegen die lokale Supabase; Tom (Ersteller), Carla, Ben (Mitspieler), Dana (nicht im Spiel) und die
// „Videos“ sind erfunden.
import { randomBytes, randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import { addPlayer, addTasks, adminClient, anonymousClient, createAccount, createGameFor, endGame, fullBoard, localSupabase, signedInClient, startGame, uniqueEmail } from '../support/local-supabase';

type Person = { id: string; client: SupabaseClient };
type Answer = { status: number; offset: string | null; upload: string; body: string; headers: Headers };

const VIDEOS = 'evidence-videos';
const SIZE = 1000;
const video = randomBytes(SIZE);
let tom: Person, carla: Person, ben: Person, dana: Person;
const nobody: Person = { id: '', client: anonymousClient() };

async function account(name: string): Promise<Person> {
  const email = uniqueEmail(name.toLowerCase());
  const id = await createAccount(email, name);
  return { id, client: await signedInClient(email) };
}
beforeAll(async () => {
  [tom, carla, ben, dana] = [await account('Tom'), await account('Carla'), await account('Ben'), await account('Dana')];
});

/** Laufendes 3×3-Spiel: „Aufgabe 1“ verlangt ein Video, der Rest nichts. */
async function runningGame(): Promise<string> {
  const gameId = await createGameFor(tom.id, { size: 3, shuffle_per_player: false });
  await addTasks(gameId, fullBoard(3).map((task, index) => ({ ...task, proof_types: index === 0 ? ['video'] : ['none'] })));
  for (const { id } of [carla, ben]) await addPlayer(gameId, id);
  await startGame(gameId);
  return gameId;
}

async function taskId(gameId: string, cell = 1): Promise<string> {
  const { data } = await adminClient().from('tasks').select('id').eq('game_id', gameId).eq('text', `Aufgabe ${cell}`).single();
  return (data as { id: string }).id;
}
const pathFor = async (gameId: string, person: Person, cell = 1) => `${gameId}/${person.id}/${await taskId(gameId, cell)}/${randomUUID()}.mp4`;

async function ask(person: Person, method: string, upload: string, headers: Record<string, string> = {}, body?: Uint8Array<ArrayBuffer>): Promise<Answer> {
  const { API_URL, PUBLISHABLE_KEY } = localSupabase();
  const token = (await person.client.auth.getSession()).data.session?.access_token ?? PUBLISHABLE_KEY;
  const response = await fetch(`${API_URL}/storage/v1/upload/resumable${upload}`, {
    method,
    headers: { apikey: PUBLISHABLE_KEY, authorization: `Bearer ${token}`, 'tus-resumable': '1.0.0', ...headers },
    body,
  });
  const created = response.headers.get('location')?.split('/').pop();
  return { status: response.status, offset: response.headers.get('upload-offset'), upload: created ? `/${created}` : '', body: await response.text(), headers: response.headers };
}

const encode = (text: string) => Buffer.from(text).toString('base64');
const begin = (person: Person, path: string, size = SIZE) =>
  ask(person, 'POST', '', {
    'upload-length': String(size),
    'upload-metadata': `bucketName ${encode(VIDEOS)},objectName ${encode(path)},contentType ${encode('video/mp4')},cacheControl ${encode('3600')}`,
  });
const send = (person: Person, upload: string, from: number, to: number) =>
  ask(person, 'PATCH', upload, { 'upload-offset': String(from), 'content-type': 'application/offset+octet-stream' }, new Uint8Array(video.subarray(from, to)));
const progress = (person: Person, upload: string) => ask(person, 'HEAD', upload);

const add = async (person: Person, gameId: string, path: string, phoneTime?: string) =>
  person.client.rpc('add_video', { task: await taskId(gameId), video: path, seconds: 20, ...(phoneTime ? { phone_time: phoneTime } : {}) });

async function checkedAt(gameId: string, person: Person): Promise<string | null> {
  const { data } = await adminClient().from('board_cells').select('checked_at').eq('user_id', person.id).eq('task_id', await taskId(gameId)).single();
  return (data as { checked_at: string | null }).checked_at;
}

/** Carla hat das Vorschaubild ganz und vom Video 400 von 1000 Bytes gesendet. */
async function halfVideo(): Promise<{ gameId: string; path: string; upload: string }> {
  const gameId = await runningGame();
  const path = await pathFor(gameId, carla);
  const thumbnail = new Blob(['erfundenes Bild'], { type: 'image/jpeg' });
  expect((await carla.client.storage.from('evidence').upload(path.replace('.mp4', '.thumb.jpg'), thumbnail)).error).toBeNull();
  const { status, upload } = await begin(carla, path);
  expect(status).toBe(201);
  expect(await send(carla, upload, 0, 400)).toMatchObject({ status: 204, offset: '400' });
  return { gameId, path, upload };
}

describe('wer hochladen darf', () => {
  it('Carla setzt ihr eigenes Video fort; es kommt Byte für Byte an und erledigt das Feld', async () => {
    const { gameId, path, upload } = await halfVideo();
    expect(await progress(carla, upload)).toMatchObject({ status: 200, offset: '400' });
    expect(await send(carla, upload, 400, SIZE)).toMatchObject({ status: 204, offset: String(SIZE) });
    expect((await add(carla, gameId, path)).error).toBeNull();
    const { data } = await ben.client.storage.from(VIDEOS).download(path);
    expect(Buffer.from(await data!.arrayBuffer()).equals(video)).toBe(true);
  });

  it('Carla bricht ihr eigenes ab: Danach kennt der Speicher es nicht mehr', async () => {
    const { upload } = await halfVideo();
    expect((await ask(carla, 'DELETE', upload)).status).toBe(204);
    expect((await progress(carla, upload)).status).toBe(404);
  });
});

describe('V110 jemand anderes kennt die Adresse von Carlas angefangenem Hochladen', () => {
  it('Mitspieler, Ersteller, Fremde und Nichtangemeldete können es weder fortsetzen noch abbrechen', async () => {
    const { upload } = await halfVideo();
    for (const person of [ben, tom, dana, nobody]) {
      expect((await send(person, upload, 400, SIZE)).status).toBe(403);
      expect((await ask(person, 'DELETE', upload)).status).toBe(403);
    }
    expect(await progress(carla, upload)).toMatchObject({ status: 200, offset: '400' });
  });

  // Der Speicher von Supabase prüft bei dieser Abfrage keine Rechte; ändern lässt sich das von hier aus nicht (Frage aus
  // der Umsetzung in #74). Der Test hält fest, dass sie nicht mehr verrät als Größe, Stand, Dateityp und die Adresse selbst.
  it('beim Abfragen des Stands erfährt man nur Größe, Stand, Dateityp und was schon in der Adresse steht', async () => {
    const { path, upload } = await halfVideo();
    const { status, headers, body } = await progress(ben, upload);
    expect(status).toBe(200);
    expect(body).toBe('');
    const known = headers.get('upload-metadata')!.split(',').map((part) => part.split(' '));
    expect(Object.fromEntries(known.map(([key, value]) => [key, Buffer.from(value!, 'base64').toString()]))).toEqual({
      bucketName: VIDEOS,
      objectName: path,
      contentType: 'video/mp4',
      cacheControl: 'max-age=3600',
    });
    expect(Buffer.from(upload.slice(1), 'base64url').toString()).toContain(path);
  });
});

describe('V111 an der App vorbei ein fortsetzbares Hochladen anlegen, wie in einem Stück abgelehnt', () => {
  it('unter Carlas Feld, in einem fremden Spiel, zu einem Feld ohne Video, ohne Anmeldung', async () => {
    const gameId = await runningGame();
    expect((await begin(ben, await pathFor(gameId, carla))).status).toBe(403);
    expect((await begin(dana, await pathFor(gameId, dana))).status).toBe(403);
    expect((await begin(ben, await pathFor(gameId, ben, 2))).status).toBe(403);
    expect((await begin(nobody, await pathFor(gameId, ben))).status).toBe(403);
    expect((await begin(ben, await pathFor(gameId, ben))).status).toBe(201);
  });

  it('mit mehr als 25 MB; genau 25 MB gehen', async () => {
    const gameId = await runningGame();
    const limit = 25 * 1024 * 1024;
    expect((await begin(ben, await pathFor(gameId, ben), limit + 1)).status).toBe(413);
    expect((await begin(ben, await pathFor(gameId, ben), limit)).status).toBe(201);
  });
});

it('V112 ein halbes Video kann niemand ansehen, und es erledigt kein Feld', async () => {
  const { gameId, path } = await halfVideo();
  for (const { client } of [carla, ben, tom, dana, nobody]) {
    expect((await client.storage.from(VIDEOS).download(path)).error).not.toBeNull();
    expect((await client.storage.from(VIDEOS).createSignedUrl(path, 60)).error).not.toBeNull();
  }
  expect((await add(carla, gameId, path)).error?.message).toBe('photo_missing');
  expect(await checkedAt(gameId, carla)).toBeNull();
});

it('V113 Tom entfernt Carla, während ihr Video hochlädt: Der Speicher nimmt nichts mehr an, das Feld zählt nicht', async () => {
  const { gameId, path, upload } = await halfVideo();
  expect((await tom.client.rpc('remove_player', { game: gameId, player: carla.id })).error).toBeNull();
  expect((await send(carla, upload, 400, SIZE)).status).toBe(403);
  expect((await add(carla, gameId, path)).error?.message).toBe('not_allowed');
});

describe('G194 das Spiel endet, während das Video wartet', () => {
  it('in der Nachfrist geht es weiter und zählt', async () => {
    const { gameId, path, upload } = await halfVideo();
    const made = new Date().toISOString();
    expect((await tom.client.rpc('end_game', { game: gameId })).error).toBeNull();
    expect((await send(carla, upload, 400, SIZE)).status).toBe(204);
    expect((await add(carla, gameId, path, made)).error).toBeNull();
    expect(await checkedAt(gameId, carla)).not.toBeNull();
  });

  it('danach nimmt der Speicher nichts mehr an, und die Datenbank sagt, dass das Spiel vorbei ist', async () => {
    const { gameId, path, upload } = await halfVideo();
    await endGame(gameId, 2);
    expect((await send(carla, upload, 400, SIZE)).status).toBe(403);
    expect((await add(carla, gameId, path)).error?.message).toBe('game_ended');
  });
});
