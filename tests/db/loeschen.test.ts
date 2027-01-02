// Fotos und Videos 30 Tage nach dem Spielende löschen (Issue #43, Szenarien S64, S67, V51, V53, G47–G49, G51). Läuft
// gegen die lokale Supabase (`npm run db:start`) und startet das nächtliche Löschen wirklich (scripts/delete-expired.ts).
// Tom (Ersteller), Anna, Ben, Dana (nicht im Spiel) und alle Adressen sind erfunden, die Fotos und Videos nur ein paar
// Bytes. 3×3 ohne eigene Anordnung: „Aufgabe 1“ bis „Aufgabe 3“ erlauben Foto und Video, der Rest verlangt nichts.
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  addPlayer,
  addTasks,
  adminClient,
  anonymousClient,
  berlinDate,
  createAccount,
  createGameFor,
  deleteExpired,
  endGame,
  fullBoard,
  localSupabase,
  signedInClient,
  uniqueEmail,
} from '../support/local-supabase';
import { runSql } from '../support/sign-in';
import { reason } from '../support/refusal';

type Name = 'Tom' | 'Anna' | 'Ben' | 'Dana';
type Person = { client: SupabaseClient; id: string };
type FeedRow = { user_id: string; task_text: string | null; photo: string | null; expired: string | null };

// Jeder Start des nächtlichen Programms dauert ein paar Sekunden, manche Tests starten es zweimal.
vi.setConfig({ testTimeout: 30_000 });

const NAMES = ['Tom', 'Anna', 'Ben', 'Dana'] as const;
let people: Record<Name, Person>;
const db = new pg.Client({ connectionString: localSupabase().DB_URL });

beforeAll(async () => {
  await db.connect();
  const entries = await Promise.all(
    NAMES.map(async (name) => {
      const email = uniqueEmail(name.toLowerCase());
      const id = await createAccount(email, name);
      return [name, { client: await signedInClient(email), id }] as const;
    }),
  );
  people = Object.fromEntries(entries) as Record<Name, Person>;
});
afterAll(() => db.end());

/** Laufendes Spiel von Tom mit Anna und Ben, vor zwei Tagen gestartet. */
async function runningGame(): Promise<string> {
  const gameId = await createGameFor(people.Tom.id, { size: 3, shuffle_per_player: false });
  await addTasks(gameId, fullBoard(3).map((task, index) => ({ ...task, proof_types: index < 3 ? ['photo', 'video'] : ['none'] })));
  for (const name of ['Anna', 'Ben'] as const) await addPlayer(gameId, people[name].id);
  const started = new Date(Date.now() - 48 * 3_600_000).toISOString();
  const { error } = await adminClient().from('games').update({ started_at: started }).eq('id', gameId);
  if (error) throw error;
  return gameId;
}

async function taskId(gameId: string, cell: number): Promise<string> {
  const { data, error } = await adminClient().from('tasks').select('id').eq('game_id', gameId).eq('text', `Aufgabe ${cell}`).single();
  if (error) throw error;
  return (data as { id: string }).id;
}

const upload = async ({ client }: Person, bucket: string, path: string, type: string) =>
  (await client.storage.from(bucket).upload(path, new Blob(['erfunden'], { type }), { contentType: type })).error;

async function addPhoto(person: Person, gameId: string, cell: number): Promise<string> {
  const task = await taskId(gameId, cell);
  const photo = `${gameId}/${person.id}/${task}/${randomUUID()}.jpg`;
  expect(await upload(person, 'evidence', photo, 'image/jpeg')).toBeNull();
  expect((await person.client.rpc('add_photo', { task, photo })).error).toBeNull();
  return photo;
}

async function addVideo(person: Person, gameId: string, cell: number): Promise<string> {
  const task = await taskId(gameId, cell);
  const video = `${gameId}/${person.id}/${task}/${randomUUID()}.mp4`;
  expect(await upload(person, 'evidence', video.replace('.mp4', '.thumb.jpg'), 'image/jpeg')).toBeNull();
  expect(await upload(person, 'evidence-videos', video, 'video/mp4')).toBeNull();
  expect((await person.client.rpc('add_video', { task, video, seconds: 20 })).error).toBeNull();
  return video;
}

/** Was im Speicher unter diesem Spiel liegt, aus beiden Bereichen. */
async function filesOf(gameId: string): Promise<string[]> {
  const { rows } = await db.query<{ name: string }>('select name from storage.objects where starts_with(name, $1) order by name', [`${gameId}/`]);
  return rows.map((row) => row.name);
}

const feed = async ({ client }: Person, gameId: string) => ((await client.rpc('game_feed', { game: gameId })).data ?? []) as FeedRow[];
const lastDays = async ({ client }: Person, gameId: string) => {
  const { data, error } = await client.rpc('evidence_deadlines');
  expect(error).toBeNull();
  return (data as { game_id: string; last_day: string }[]).filter((row) => row.game_id === gameId).map((row) => row.last_day);
};
const signedLink = async ({ client }: Person, path: string) =>
  (await client.storage.from(path.endsWith('.mp4') ? 'evidence-videos' : 'evidence').createSignedUrl(path, 3600)).data?.signedUrl ?? null;

/** Als hätte Tom von Hand beendet, zu diesem Zeitpunkt deutscher Zeit. */
const endByHand = (gameId: string, day: string, time: string) =>
  runSql("update public.games set ended_at = ($2 || ' ' || $3)::timestamp at time zone 'Europe/Berlin' where id = $1", [gameId, day, time], { skipTriggers: true });

describe('erlaubt', () => {
  it('S67, G51 in der Nacht nach dem 30. Tag gehen Fotos, Videos und Vorschaubilder; Haken, Verlauf und Rangliste bleiben', async () => {
    const { Anna, Ben, Tom } = people;
    const gameId = await runningGame();
    await addPhoto(Anna, gameId, 1);
    await addVideo(Anna, gameId, 2);
    await addPhoto(Anna, gameId, 3);
    await addPhoto(Ben, gameId, 1);
    await Ben.client.rpc('check_cell', { task: await taskId(gameId, 4) });
    await endGame(gameId, 31);
    expect(await filesOf(gameId)).toHaveLength(5);
    const ranking = await Tom.client.rpc('leaderboard', { game: gameId });
    const board = await Ben.client.from('board_cells').select('*').eq('game_id', gameId).order('user_id').order('task_id');
    const before = await feed(Ben, gameId);

    expect(deleteExpired()).toMatchObject({ exitCode: 0 });

    expect(await filesOf(gameId)).toEqual([]);
    expect((await Tom.client.rpc('leaderboard', { game: gameId })).data).toEqual(ranking.data);
    expect((await Ben.client.from('board_cells').select('*').eq('game_id', gameId).order('user_id').order('task_id')).data).toEqual(board.data);
    // Alle Mitspieler sehen, was dort war, auch bei den anderen; sonst hat sich im Verlauf nichts geändert.
    for (const person of [Anna, Ben, Tom]) {
      const after = await feed(person, gameId);
      const kinds = before.map(({ photo }) => (photo === null ? null : photo.endsWith('.mp4') ? 'video' : 'photo'));
      expect(kinds.filter(Boolean)).toHaveLength(4);
      expect(after).toEqual(before.map((entry, index) => ({ ...entry, photo: null, seconds: null, expired: kinds[index] })));
      const { data } = await person.client.from('evidence').select('path, was_video').eq('game_id', gameId).eq('expired', true);
      expect(data).toHaveLength(4);
    }
  });

  it('S64 nach dem Beenden von Hand nennt die Datenbank allen Mitspielern den 30. Tag danach', async () => {
    const { Tom, Anna, Ben, Dana } = people;
    const gameId = await runningGame();
    await addPhoto(Anna, gameId, 1);
    expect(await lastDays(Tom, gameId)).toEqual([]);
    const lastDay = berlinDate(30);
    expect((await Tom.client.rpc('end_game', { game: gameId })).error).toBeNull();
    for (const person of [Tom, Anna, Ben]) expect(await lastDays(person, gameId)).toEqual([lastDay]);
    expect(await lastDays(Dana, gameId)).toEqual([]);
  });

  it('was sonst noch zu dem Spiel im Speicher liegt, geht mit: von Entfernten und nie Eingetragenes', async () => {
    const { Tom, Anna, Ben } = people;
    const gameId = await runningGame();
    await addPhoto(Ben, gameId, 1);
    expect(await upload(Anna, 'evidence', `${gameId}/${Anna.id}/${await taskId(gameId, 1)}/${randomUUID()}.jpg`, 'image/jpeg')).toBeNull();
    expect((await Tom.client.rpc('remove_player', { game: gameId, player: Ben.id })).error).toBeNull();
    await endGame(gameId, 31);
    expect(await filesOf(gameId)).toHaveLength(2);
    expect(deleteExpired()).toMatchObject({ exitCode: 0 });
    expect(await filesOf(gameId)).toEqual([]);
  });
});

describe('verboten', () => {
  it('V51 nach dem Löschen führt weder ein alter Link noch der direkte Weg zur Datei', async () => {
    const { Anna, Ben } = people;
    const gameId = await runningGame();
    const files = [await addPhoto(Anna, gameId, 1), await addVideo(Anna, gameId, 2)];
    await endGame(gameId, 31);
    const links = await Promise.all(files.map((path) => signedLink(Ben, path)));
    for (const link of links) expect((await fetch(link!)).ok).toBe(true);
    expect(deleteExpired()).toMatchObject({ exitCode: 0 });
    for (const link of links) expect((await fetch(link!)).ok).toBe(false);
    for (const path of files) {
      for (const person of [Anna, Ben]) {
        expect(await signedLink(person, path)).toBeNull();
        expect((await person.client.storage.from(path.endsWith('.mp4') ? 'evidence-videos' : 'evidence').download(path)).data).toBeNull();
      }
      // Auch die Verwaltung findet nichts mehr: Die Datei ist weg, nicht nur gesperrt.
      expect((await adminClient().storage.from(path.endsWith('.mp4') ? 'evidence-videos' : 'evidence').download(path)).data).toBeNull();
    }
  });

  it('V53 niemand, auch Tom nicht, verlängert die Frist, nimmt das Löschen zurück oder lädt neu hoch', async () => {
    const { Tom, Anna } = people;
    const gameId = await runningGame();
    const photo = await addPhoto(Anna, gameId, 1);
    await endGame(gameId, 31);
    const attempts = async () => {
      expect((await Tom.client.from('games').update({ ends_on: berlinDate(90) }).eq('id', gameId)).error?.message).toBe('game_ended');
      expect((await Tom.client.from('games').update({ ended_at: new Date().toISOString() }).eq('id', gameId)).error?.code).toBe('42501');
      expect((await Tom.client.rpc('end_game', { game: gameId })).error).toBeNull();
      for (const person of [Tom, Anna]) {
        for (const change of [{ expired: false }, { path: photo }]) {
          expect((await person.client.from('evidence').update(change).eq('game_id', gameId)).error?.code).toBe('42501');
        }
      }
      expect(reason(await upload(Anna, 'evidence', photo.replace(/[^/]+$/, `${randomUUID()}.jpg`), 'image/jpeg'))).toBe('403');
    };
    await attempts();
    expect(deleteExpired()).toMatchObject({ exitCode: 0 });
    expect(await filesOf(gameId)).toEqual([]);
    await attempts();
    expect((await Anna.client.rpc('remove_photo', { photo })).error?.message).toBe('photo_gone');
    expect(await filesOf(gameId)).toEqual([]);
  });

  it('das Löschen anstoßen oder die Liste der Dateien holen kann niemand über die Schnittstelle', async () => {
    for (const client of [anonymousClient(), people.Tom.client]) {
      expect((await client.rpc('expire_evidence')).error?.code).toBe('42501');
    }
    expect((await anonymousClient().rpc('evidence_deadlines')).error?.code).toBe('42501');
  });

  it('ohne Anmeldung löscht niemand ein Foto, das noch gilt, und sieht auch ein abgelaufenes nicht', async () => {
    const { Anna } = people;
    const storage = anonymousClient().storage.from('evidence');
    const [running, recent, late] = [await runningGame(), await runningGame(), await runningGame()];
    const photos = [await addPhoto(Anna, running, 1), await addPhoto(Anna, recent, 1), await addPhoto(Anna, late, 1)];
    await endGame(recent, 30);
    // Die Frist ist um, aber der nächtliche Ablauf war noch nicht da: Das Foto gilt noch.
    await endGame(late, 31);
    await storage.remove(photos);
    for (const gameId of [running, recent, late]) expect(await filesOf(gameId)).toHaveLength(1);
    await db.query('select public.expire_evidence()');
    expect((await storage.createSignedUrl(photos[2]!, 60)).data).toBeNull();
    expect((await storage.download(photos[2]!)).data).toBeNull();
    expect((await storage.list(`${late}/${Anna.id}`)).data).toEqual([]);
    await storage.remove(photos);
    expect([await filesOf(running), await filesOf(recent), await filesOf(late)]).toEqual([[photos[0]], [photos[1]], []]);
  });
});

describe('Grenzfälle', () => {
  it('am 30. Tag ist noch alles da, auch wenn von Hand kurz nach Mitternacht deutscher Zeit beendet wurde', async () => {
    const { Anna, Ben } = people;
    const [byDate, byHand, dayBefore] = [await runningGame(), await runningGame(), await runningGame()];
    const photos = [await addPhoto(Anna, byDate, 1), await addPhoto(Anna, byHand, 1)];
    await addPhoto(Anna, dayBefore, 1);
    await endGame(byDate, 30);
    // In der Weltzeit war es da noch der Tag davor.
    await endByHand(byHand, berlinDate(-30), '00:10');
    await endByHand(dayBefore, berlinDate(-31), '23:50');
    expect(deleteExpired()).toMatchObject({ exitCode: 0 });
    expect(await filesOf(byDate)).toEqual([photos[0]]);
    expect(await filesOf(byHand)).toEqual([photos[1]]);
    expect(await filesOf(dayBefore)).toEqual([]);
    for (const [index, gameId] of [byDate, byHand].entries()) {
      expect(await lastDays(Ben, gameId)).toEqual([berlinDate()]);
      expect((await fetch((await signedLink(Ben, photos[index]!))!)).ok).toBe(true);
    }
    expect(await lastDays(Ben, dayBefore)).toEqual([]);
  });

  it('G47 ohne Fotos und Videos gibt es kein Datum, auch wenn das einzige gelöscht ist', async () => {
    const { Tom, Anna } = people;
    const gameId = await runningGame();
    const photo = await addPhoto(Anna, gameId, 1);
    const lastDay = berlinDate(28);
    await endGame(gameId, 2);
    expect(await lastDays(Tom, gameId)).toEqual([lastDay]);
    expect((await Anna.client.rpc('remove_photo', { photo })).error).toBeNull();
    expect(await lastDays(Tom, gameId)).toEqual([]);
  });

  it('G48 ein Spiel ohne Enddatum, das nie beendet wird, behält alles', async () => {
    const { Anna } = people;
    const gameId = await runningGame();
    const photo = await addPhoto(Anna, gameId, 1);
    await runSql("update public.games set started_at = now() - interval '400 days' where id = $1", [gameId], { skipTriggers: true });
    expect(deleteExpired()).toMatchObject({ exitCode: 0 });
    expect(await filesOf(gameId)).toEqual([photo]);
    expect(await lastDays(Anna, gameId)).toEqual([]);
  });

  it('G49 ist der Speicher nicht erreichbar, endet der Ablauf rot; die nächste Nacht holt es nach', async () => {
    const { Anna } = people;
    const gameId = await runningGame();
    const photo = await addPhoto(Anna, gameId, 1);
    await endGame(gameId, 33);
    const failed = deleteExpired({ VITE_SUPABASE_URL: 'http://127.0.0.1:9' });
    expect(failed.exitCode).toBe(1);
    expect(failed.output).toContain('::error::');
    // Das Protokoll ist öffentlich: keine Kennungen, keine Zugangsdaten.
    expect(failed.output).not.toContain(gameId);
    expect(await filesOf(gameId)).toEqual([photo]);
    // Ansehen kann es schon niemand mehr.
    expect(await signedLink(Anna, photo)).toBeNull();
    expect(deleteExpired()).toMatchObject({ exitCode: 0 });
    expect(await filesOf(gameId)).toEqual([]);
  });

  it('G49 ist die Datenbank nicht erreichbar oder fehlt eine Angabe, endet der Ablauf rot, ohne das Passwort zu zeigen', () => {
    const failed = deleteExpired({ SUPABASE_DB_URL: 'postgresql://postgres:streng-geheim@127.0.0.1:9/postgres' });
    expect(failed.exitCode).toBe(1);
    expect(failed.output).toContain('::error::');
    expect(failed.output).not.toContain('streng-geheim');
    expect(deleteExpired({ SUPABASE_DB_URL: '' }).exitCode).toBe(1);
  });

  it('was der Ersteller vorher entfernt hat, gilt nicht als nach 30 Tagen gelöscht', async () => {
    const { Tom, Anna, Ben } = people;
    const gameId = await runningGame();
    const photo = await addPhoto(Anna, gameId, 1);
    await endGame(gameId, 31);
    expect((await Tom.client.rpc('remove_photo', { photo })).error).toBeNull();
    expect(deleteExpired()).toMatchObject({ exitCode: 0 });
    expect((await feed(Ben, gameId)).map(({ expired }) => expired)).toEqual([null]);
    expect((await Ben.client.from('evidence').select('*').eq('game_id', gameId)).data).toEqual([]);
    expect((await Anna.client.from('evidence').select('path, expired').eq('game_id', gameId)).data).toEqual([{ path: null, expired: false }]);
  });

  it('gibt es nichts zu löschen, endet der Ablauf grün; das öffentliche Protokoll sagt nur das (Prüfung, Befund 1)', () => {
    expect(deleteExpired()).toEqual({ exitCode: 0, output: 'Nichts zu löschen.\n' });
  });
});
