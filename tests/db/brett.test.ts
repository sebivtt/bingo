// Rechte und Regeln für das Füllen des Bretts über die Datenbank-Schnittstelle (Issue #33, Szenarien B1–B9, V6–V10,
// G5, M1–M8). Läuft gegen die lokale Supabase (`npm run db:start`); Tom, Anna und Carla sind erfunden.
import type { SupabaseClient } from '@supabase/supabase-js';
import pg from 'pg';
import { beforeEach, describe, expect, it } from 'vitest';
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
  startGame,
  uniqueEmail,
  untilWaiting,
} from '../support/local-supabase';
import { cleanupFrom, runSql } from '../support/sign-in';
import { reason } from '../support/refusal';

let tomId: string;
let annaId: string;
let carlaId: string;
let tom: SupabaseClient;
let anna: SupabaseClient;
let carla: SupabaseClient;

/** Ein Spiel von Tom mit Anna als Mitspielerin. */
async function tomsGame(fields: Record<string, unknown> = {}) {
  const id = await createGameFor(tomId, fields);
  await addPlayer(id, annaId);
  return id;
}

type StoredTask = { id: string; row_index: number | null; column_index: number | null; text: string; keyword: string | null; proof_types: string[] };

/** Alle Aufgaben eines Spiels, wie sie wirklich in der Datenbank stehen, nach Feld sortiert. */
async function tasksInDatabase(gameId: string): Promise<StoredTask[]> {
  const { data, error } = await adminClient()
    .from('tasks')
    .select('id, row_index, column_index, text, keyword, proof_types')
    .eq('game_id', gameId)
    .order('row_index', { nullsFirst: false })
    .order('column_index')
    .order('text');
  if (error) throw error;
  return data as StoredTask[];
}

async function taskAt(gameId: string, row: number, column: number) {
  return (await tasksInDatabase(gameId)).find((task) => task.row_index === row && task.column_index === column);
}

/** Feld 1 tauscht mit Feld `to` (Zeile, Spalte ab 0), wie „Tauschen“ in der App. */
function swap(client: SupabaseClient, gameId: string, from: [number, number], to: [number, number]) {
  return client.rpc('swap_cells', { game: gameId, from_row: from[0], from_column: from[1], to_row: to[0], to_column: to[1] });
}

const LIFT = { row_index: 0, column_index: 0, text: 'Als Erster am Lift', keyword: 'Lift', proof_types: ['confirmation'] };
const GLÜHWEIN = { row_index: 2, column_index: 2, text: 'Glühwein getrunken', keyword: 'Glühwein', proof_types: ['none'] };

// Je Test neue Konten: Zusammen legen die Tests mehr als die 50 Spiele an, die ein Konto haben darf (#57).
beforeEach(async () => {
  const emails = [uniqueEmail('tom'), uniqueEmail('anna'), uniqueEmail('carla')] as const;
  tomId = await createAccount(emails[0], 'Tom');
  annaId = await createAccount(emails[1], 'Anna');
  carlaId = await createAccount(emails[2], 'Carla');
  tom = await signedInClient(emails[0]);
  anna = await signedInClient(emails[1]);
  carla = await signedInClient(emails[2]);
});

describe('Tom füllt das Brett (erlaubt)', () => {
  it('B1, B2 Tom trägt eine Aufgabe mit Nachweis in ein Feld ein und liest sie wieder', async () => {
    const id = await tomsGame();
    const { error } = await tom.from('tasks').insert({ game_id: id, ...LIFT });
    expect(error).toBeNull();
    const { data } = await tom.from('tasks').select('row_index, column_index, text, keyword, proof_types').eq('game_id', id);
    expect(data).toEqual([LIFT]);
  });

  it('M1, M2 ein Feld darf mehrere Nachweise verlangen', async () => {
    const id = await tomsGame();
    const types = ['photo', 'video', 'confirmation'];
    const { error } = await tom.from('tasks').insert({ game_id: id, ...LIFT, proof_types: ['photo', 'confirmation'] });
    expect(error).toBeNull();
    expect((await tom.from('tasks').update({ proof_types: types }).eq('game_id', id)).error).toBeNull();
    expect((await taskAt(id, 0, 0))?.proof_types).toEqual(types);
  });

  it('M3 „Keiner“ ersetzt die anderen Nachweise', async () => {
    const id = await tomsGame();
    await addTasks(id, [{ ...LIFT, proof_types: ['photo', 'confirmation'] }]);
    expect((await tom.from('tasks').update({ proof_types: ['none'] }).eq('game_id', id)).error).toBeNull();
    expect((await taskAt(id, 0, 0))?.proof_types).toEqual(['none']);
  });

  it('B3 Tom ändert das Stichwort', async () => {
    const id = await tomsGame({ size: 6 });
    await addTasks(id, [{ ...LIFT, keyword: 'Als' }]);
    expect((await tom.from('tasks').update({ keyword: 'Lift' }).eq('game_id', id)).error).toBeNull();
    expect((await taskAt(id, 0, 0))?.keyword).toBe('Lift');
  });

  it('B4, M4 Tauschen: Text, Stichwort und Nachweis wechseln mit', async () => {
    const id = await tomsGame();
    await addTasks(id, [{ ...LIFT, proof_types: ['photo', 'confirmation'] }, GLÜHWEIN]);
    expect((await swap(tom, id, [0, 0], [2, 2])).error).toBeNull();
    expect(await taskAt(id, 0, 0)).toMatchObject({ text: GLÜHWEIN.text, keyword: 'Glühwein', proof_types: ['none'] });
    expect(await taskAt(id, 2, 2)).toMatchObject({ text: LIFT.text, keyword: 'Lift', proof_types: ['photo', 'confirmation'] });
  });

  it('Tauschen mit einem leeren Feld verschiebt die Aufgabe dorthin', async () => {
    const id = await tomsGame();
    await addTasks(id, [LIFT]);
    expect((await swap(tom, id, [0, 0], [4, 4])).error).toBeNull();
    expect(await taskAt(id, 0, 0)).toBeUndefined();
    expect((await taskAt(id, 4, 4))?.text).toBe(LIFT.text);
  });

  it('B5 volles 5×5 auf 4×4: 9 Aufgaben ohne Platz, zurück auf 5×5 lassen sie sich zurückholen; nichts geht verloren', async () => {
    const id = await tomsGame();
    await addTasks(id, fullBoard(5));
    expect((await tom.from('games').update({ size: 4 }).eq('id', id)).error).toBeNull();
    const after = await tasksInDatabase(id);
    expect(after).toHaveLength(25);
    const parked = after.filter((task) => task.row_index === null);
    expect(parked).toHaveLength(9);
    expect(parked.every((task) => task.column_index === null)).toBe(true);
    expect(after.filter((task) => task.row_index !== null).every((task) => task.row_index! < 4 && task.column_index! < 4)).toBe(true);

    expect((await tom.from('games').update({ size: 5 }).eq('id', id)).error).toBeNull();
    const back = await tom.from('tasks').update({ row_index: 4, column_index: 4 }).eq('id', parked[0]!.id).select('id');
    expect(back.error).toBeNull();
    expect(back.data).toHaveLength(1);
    expect((await taskAt(id, 4, 4))?.id).toBe(parked[0]!.id);
  });

  it('G5 Freifeld zuschalten, während die Mitte eine Aufgabe hat: die Aufgabe hat keinen Platz mehr', async () => {
    const id = await tomsGame();
    await addTasks(id, [LIFT, GLÜHWEIN]);
    expect((await tom.from('games').update({ free_cell: true }).eq('id', id)).error).toBeNull();
    const tasks = await tasksInDatabase(id);
    expect(tasks.find((task) => task.text === GLÜHWEIN.text)).toMatchObject({ row_index: null, column_index: null });
    expect(tasks.find((task) => task.text === LIFT.text)).toMatchObject({ row_index: 0, column_index: 0 });
  });

  it('B7 dieselbe Aufgabe auf zwei Feldern wird gespeichert', async () => {
    const id = await tomsGame();
    await addTasks(id, [GLÜHWEIN]);
    const { error } = await tom.from('tasks').insert({ game_id: id, ...GLÜHWEIN, row_index: 0, column_index: 0 });
    expect(error).toBeNull();
    expect(await tasksInDatabase(id)).toHaveLength(2);
  });

  it('Tom leert ein Feld vor dem Start', async () => {
    const id = await tomsGame();
    await addTasks(id, [LIFT]);
    expect((await tom.from('tasks').delete().eq('game_id', id).select('id')).data).toHaveLength(1);
    expect(await tasksInDatabase(id)).toEqual([]);
  });

  it('M5 eine geänderte Voreinstellung ändert gefüllte Felder nicht', async () => {
    const id = await tomsGame({ default_proof_types: ['photo', 'confirmation'] });
    await addTasks(id, [{ ...LIFT, proof_types: ['photo', 'confirmation'] }]);
    expect((await tom.from('games').update({ default_proof_types: ['video'] }).eq('id', id)).error).toBeNull();
    expect((await taskAt(id, 0, 0))?.proof_types).toEqual(['photo', 'confirmation']);
  });

  it('ein gelöschtes Konto nimmt seine Spiele samt Aufgaben mit, auch ein laufendes (docs/betrieb.md)', async () => {
    const benId = await createAccount(uniqueEmail('ben'), 'Ben');
    const id = await createGameFor(benId);
    await addTasks(id, [LIFT]);
    await startGame(id);
    const { error } = await adminClient().auth.admin.deleteUser(benId);
    expect(error).toBeNull();
    expect(await tasksInDatabase(id)).toEqual([]);
  });

  it('wer ein Spiel löscht, löscht seine Aufgaben mit', async () => {
    const id = await tomsGame();
    await addTasks(id, [LIFT]);
    await tom.from('games').delete().eq('id', id);
    expect(await tasksInDatabase(id)).toEqual([]);
  });
});

describe('Regeln für ein Feld', () => {
  it('zwei Aufgaben auf demselben Feld werden abgelehnt', async () => {
    const id = await tomsGame();
    await addTasks(id, [LIFT]);
    const { error } = await tom.from('tasks').insert({ game_id: id, ...GLÜHWEIN, row_index: 0, column_index: 0 });
    expect(reason(error)).toBe('one_task_per_cell');
  });

  it('keine Aufgabe auf dem Freifeld oder außerhalb des Bretts', async () => {
    const id = await tomsGame({ free_cell: true });
    for (const [row, column, rule] of [
      [2, 2, 'cell_not_on_board'],
      [5, 0, 'cell_not_on_board'],
      [0, 5, 'cell_not_on_board'],
      [-1, 0, 'position_range'],
    ] as const) {
      const { error } = await tom.from('tasks').insert({ game_id: id, ...LIFT, row_index: row, column_index: column });
      expect(reason(error), `${row}/${column}`).toBe(rule);
    }
    // Mit einer Aufgabe auf Feld 1: Auf einem leeren Brett scheiterte schon das Tauschen zweier leerer Felder (Issue #88, F1).
    await addTasks(id, [LIFT]);
    expect(reason((await swap(tom, id, [0, 0], [2, 2])).error)).toBe('cell_not_on_board');
  });

  it('V9 Aufgabe und Stichwort haben eine Höchstlänge, auch über die Datenbank', async () => {
    const id = await tomsGame({ size: 6 });
    // Die genaue Grenze (120 und 12 Zeichen, ein Emoji zählt als eines) prüft die App; die Datenbank hält grob dagegen.
    expect(reason((await tom.from('tasks').insert({ game_id: id, ...LIFT, text: 'x'.repeat(481) })).error)).toBe('text_length');
    expect(reason((await tom.from('tasks').insert({ game_id: id, ...LIFT, keyword: 'x'.repeat(49) })).error)).toBe('keyword_length');
    expect(await tasksInDatabase(id)).toEqual([]);
  });

  it('leere Aufgabe, leeres Stichwort oder Leerzeichen am Rand werden abgelehnt', async () => {
    const id = await tomsGame({ size: 6 });
    for (const [change, rule] of [
      [{ text: '' }, 'text_length'],
      [{ text: '   ' }, 'text_trimmed'],
      [{ text: ' Lift' }, 'text_trimmed'],
      [{ keyword: '' }, 'keyword_length'],
      [{ keyword: 'Lift ' }, 'keyword_trimmed'],
    ] as const) {
      const { error } = await tom.from('tasks').insert({ game_id: id, ...LIFT, ...change });
      expect(reason(error), JSON.stringify(change)).toBe(rule);
    }
  });

  it('M7 „Keiner“ mit „Foto“, gar kein Nachweis oder ein unbekannter werden abgelehnt', async () => {
    const id = await tomsGame();
    for (const types of [['none', 'photo'], [], ['stempel'], ['photo', 'photo']]) {
      const { error } = await tom.from('tasks').insert({ game_id: id, ...LIFT, proof_types: types });
      expect(reason(error), JSON.stringify(types)).toBe('proof_types_valid');
    }
    await addTasks(id, [LIFT]);
    expect(reason((await tom.from('tasks').update({ proof_types: ['none', 'photo'] }).eq('game_id', id)).error)).toBe('proof_types_valid');
    expect((await taskAt(id, 0, 0))?.proof_types).toEqual(['confirmation']);
  });
});

describe('nach dem Start', () => {
  it('B8 Tom korrigiert Text und Stichwort; die Aufgabe bleibt dieselbe, Abgehaktes bleibt also abgehakt', async () => {
    const id = await tomsGame({ size: 6 });
    await addTasks(id, [{ ...GLÜHWEIN, text: 'Gluhwein getrunken', keyword: 'Gluhwein' }]);
    const before = await taskAt(id, 2, 2);
    await startGame(id);
    const { error } = await tom.from('tasks').update({ text: 'Glühwein getrunken', keyword: 'Glühwein' }).eq('id', before!.id);
    expect(error).toBeNull();
    expect(await taskAt(id, 2, 2)).toEqual({ ...before, text: 'Glühwein getrunken', keyword: 'Glühwein' });
  });

  it('V8, M8 kein Tauschen, Leeren, Hinzufügen, Verschieben und kein anderer Nachweis', async () => {
    const id = await tomsGame();
    await addTasks(id, [LIFT, GLÜHWEIN]);
    await startGame(id);
    const before = await tasksInDatabase(id);
    expect(reason((await swap(tom, id, [0, 0], [2, 2])).error)).toBe('game_started');
    await tom.from('tasks').delete().eq('game_id', id);
    expect(reason((await tom.from('tasks').insert({ game_id: id, ...LIFT, row_index: 4, column_index: 4 })).error)).toBe('game_started');
    expect(reason((await tom.from('tasks').update({ row_index: 4 }).eq('game_id', id)).error)).toBe('game_started');
    expect(reason((await tom.from('tasks').update({ row_index: null, column_index: null }).eq('game_id', id)).error)).toBe('game_started');
    expect(reason((await tom.from('tasks').update({ proof_types: ['photo'] }).eq('game_id', id)).error)).toBe('game_started');
    expect(await tasksInDatabase(id)).toEqual(before);
  });

  it('V10 eine Aufgabe lässt sich nicht auf leer setzen', async () => {
    const id = await tomsGame();
    await addTasks(id, [LIFT]);
    await startGame(id);
    expect(reason((await tom.from('tasks').update({ text: '' }).eq('game_id', id)).error)).toBe('text_length');
    expect((await taskAt(id, 0, 0))?.text).toBe(LIFT.text);
  });

  it('nach dem Start lässt sich das Stichwort nicht leeren (unabhängige Prüfung, Befund 1)', async () => {
    const id = await tomsGame({ size: 6 });
    await addTasks(id, [LIFT]);
    await startGame(id);
    expect(reason((await tom.from('tasks').update({ keyword: null }).eq('game_id', id)).error)).toBe('game_started');
    expect((await taskAt(id, 0, 0))?.keyword).toBe('Lift');
    expect((await tom.from('tasks').update({ keyword: 'Erster' }).eq('game_id', id)).error).toBeNull();
  });

  it('nach dem Ende ändert Tom auch den Text nicht mehr', async () => {
    const id = await tomsGame();
    await addTasks(id, [LIFT]);
    await endGame(id);
    expect(reason((await tom.from('tasks').update({ text: 'Nachträglich' }).eq('game_id', id)).error)).toBe('game_ended');
    expect((await taskAt(id, 0, 0))?.text).toBe(LIFT.text);
  });
});

describe('Mitspielerin Anna', () => {
  it('V6, M8 Schalter aus: Anna bekommt vor dem Start weder Aufgaben noch Nachweise', async () => {
    const id = await tomsGame({ tasks_visible_before_start: false });
    await addTasks(id, [LIFT]);
    expect((await anna.from('tasks').select('*').eq('game_id', id)).data).toEqual([]);
  });

  it('B9, M6 Schalter an: Anna liest Aufgaben und Nachweise vor dem Start', async () => {
    const id = await tomsGame({ tasks_visible_before_start: true });
    await addTasks(id, [{ ...LIFT, proof_types: ['photo', 'confirmation'] }]);
    const { data } = await anna.from('tasks').select('text, proof_types').eq('game_id', id);
    expect(data).toEqual([{ text: LIFT.text, proof_types: ['photo', 'confirmation'] }]);
  });

  it('nach dem Start liest Anna die Aufgaben auch bei ausgeschaltetem Schalter', async () => {
    const id = await tomsGame({ tasks_visible_before_start: false });
    await addTasks(id, [LIFT]);
    await startGame(id);
    expect((await anna.from('tasks').select('text').eq('game_id', id)).data).toEqual([{ text: LIFT.text }]);
  });

  it('V7, M8 Anna ändert, leert, füllt und tauscht kein Feld, auch bei eingeschaltetem Schalter', async () => {
    const id = await tomsGame({ tasks_visible_before_start: true });
    await addTasks(id, [LIFT, GLÜHWEIN]);
    const before = await tasksInDatabase(id);
    await anna.from('tasks').update({ text: 'Annas Aufgabe', proof_types: ['photo'] }).eq('game_id', id);
    await anna.from('tasks').delete().eq('game_id', id);
    expect(reason((await anna.from('tasks').insert({ game_id: id, ...LIFT, row_index: 4, column_index: 4 })).error)).toBe('42501');
    // Zum Ändern sind ihr die Felder verborgen, deshalb meldet die Datenbank sie als leer.
    expect(reason((await swap(anna, id, [0, 0], [2, 2])).error)).toBe('cells_empty');
    expect(reason((await swap(anna, id, [0, 0], [4, 4])).error)).toBe('cells_empty');
    expect(await tasksInDatabase(id)).toEqual(before);
  });

  it('Anna liest den Anzeigenamen des Erstellers („Tom bereitet das Brett noch vor.“)', async () => {
    await tomsGame();
    const { data } = await anna.from('profiles').select('display_name').eq('id', tomId);
    expect(data).toEqual([{ display_name: 'Tom' }]);
  });
});

describe('Fremde Carla (V7)', () => {
  it('Carla sieht keine Aufgaben, auch nicht bei eingeschaltetem Schalter oder nach dem Start', async () => {
    const id = await tomsGame({ tasks_visible_before_start: true });
    await addTasks(id, [LIFT]);
    expect((await carla.from('tasks').select('*').eq('game_id', id)).data).toEqual([]);
    await startGame(id);
    expect((await carla.from('tasks').select('*').eq('game_id', id)).data).toEqual([]);
  });

  it('Carla ändert, leert, füllt und tauscht nichts', async () => {
    const id = await tomsGame();
    await addTasks(id, [LIFT]);
    const before = await tasksInDatabase(id);
    await carla.from('tasks').update({ text: 'Carlas Aufgabe' }).eq('game_id', id);
    await carla.from('tasks').delete().eq('game_id', id);
    expect(reason((await carla.from('tasks').insert({ game_id: id, ...LIFT, row_index: 1, column_index: 1 })).error)).toBe('42501');
    expect(reason((await swap(carla, id, [0, 0], [1, 1])).error)).toBe('cells_empty');
    expect(await tasksInDatabase(id)).toEqual(before);
  });

  it('Carla liest Toms Anzeigenamen nicht', async () => {
    await tomsGame();
    expect((await carla.from('profiles').select('display_name').eq('id', tomId)).data).toEqual([]);
  });

  it('Gegenprobe: Carla legt in ihrem eigenen Spiel Aufgaben an', async () => {
    const own = await createGameFor(carlaId);
    expect((await carla.from('tasks').insert({ game_id: own, ...LIFT })).error).toBeNull();
  });

  it('ohne Anmeldung liest und schreibt niemand Aufgaben', async () => {
    const id = await tomsGame({ tasks_visible_before_start: true });
    await addTasks(id, [LIFT]);
    const visitor = anonymousClient();
    expect((await visitor.from('tasks').select('*')).data ?? []).toEqual([]);
    expect(reason((await visitor.from('tasks').insert({ game_id: id, ...LIFT, row_index: 1 })).error)).toBe('42501');
  });
});

describe('gleichzeitige Anfragen (CONTRIBUTING.md, Abschnitt 6)', () => {
  it('zwei Geräte füllen gleichzeitig dasselbe leere Feld: genau eine Aufgabe steht dort', async () => {
    const id = await tomsGame();
    const results = await Promise.all([
      tom.from('tasks').insert({ game_id: id, ...LIFT }),
      tom.from('tasks').insert({ game_id: id, ...GLÜHWEIN, row_index: 0, column_index: 0 }),
    ]);
    expect(results.filter((result) => result.error === null)).toHaveLength(1);
    expect(await tasksInDatabase(id)).toHaveLength(1);
  });

  it('zwei Tauschvorgänge gleichzeitig: keine Aufgabe geht verloren, kein Feld ist doppelt belegt', async () => {
    const id = await tomsGame();
    await addTasks(id, fullBoard(5).slice(0, 3));
    await Promise.all([swap(tom, id, [0, 0], [0, 1]), swap(tom, id, [0, 1], [0, 2]), swap(tom, id, [0, 2], [4, 4])]);
    const tasks = await tasksInDatabase(id);
    expect(tasks.map((task) => task.text).sort()).toEqual(['Aufgabe 1', 'Aufgabe 2', 'Aufgabe 3']);
    const cells = tasks.map((task) => `${task.row_index}/${task.column_index}`);
    expect(new Set(cells).size).toBe(3);
  });
});

describe('Verkleinern oder Freifeld und gleichzeitig ändern (#58)', () => {
  // Feld, das wegfällt, je nachdem, was Tom am Handy umstellt.
  const settings = [
    { setting: 'Verkleinern auf 4×4', sql: 'update public.games set size = 4 where id = $1', cell: [4, 4] },
    { setting: 'Freifeld zuschalten', sql: 'update public.games set free_cell = true where id = $1', cell: [2, 2] },
  ];
  // Was er gleichzeitig am iPad mit diesem Feld tut; `text` ist die Aufgabe, die dorthin soll.
  const changes = [
    {
      change: 'Füllen',
      text: 'Neu',
      change_sql: "insert into public.tasks (game_id, row_index, column_index, text, proof_types) values ($1, $2, $3, 'Neu', array['none'])",
    },
    { change: 'Tauschen', text: LIFT.text, change_sql: 'select public.swap_cells($1, 0, 0, $2, $3)' },
    {
      change: 'Zurückholen',
      text: 'Ohne Feld',
      change_sql: "update public.tasks set row_index = $2, column_index = $3 where game_id = $1 and text = 'Ohne Feld'",
    },
  ];
  const cases = settings.flatMap((setting) => changes.map((change) => ({ ...setting, ...change })));

  async function gameWithTasks(): Promise<string> {
    const id = await tomsGame();
    await addTasks(id, [LIFT, { row_index: null, column_index: null, text: 'Ohne Feld' }]);
    return id;
  }

  it.each(cases)('G1, G3, G4 erst $setting, dann $change auf das wegfallende Feld: abgelehnt, alles bleibt', async (test) => {
    const id = await gameWithTasks();
    const before = await tasksInDatabase(id);
    const resizing = await sessionAs(tomId);
    await resizing.query(test.sql, [id]);
    const changing = await sessionAs(tomId);
    const changed = finish(changing, test.change_sql, [id, ...test.cell]);
    await Promise.race([changed, untilWaiting(changing)]);
    expect(await finish(resizing, 'select 1')).toBeNull();
    expect(await changed).toBe('cell_not_on_board');
    expect(await tasksInDatabase(id)).toEqual(before);
  });

  it.each(cases)('G2, G3, G4 erst $change auf das wegfallende Feld, dann $setting: die Aufgabe liegt unter „Nicht mehr auf dem Brett“', async (test) => {
    const id = await gameWithTasks();
    const changing = await sessionAs(tomId);
    await changing.query(test.change_sql, [id, ...test.cell]);
    const resizing = await sessionAs(tomId);
    const resized = finish(resizing, test.sql, [id]);
    await Promise.race([resized, untilWaiting(resizing)]);
    expect(await finish(changing, 'select 1')).toBeNull();
    expect(await resized).toBeNull();
    const moved = (await tasksInDatabase(id)).find((task) => task.text === test.text);
    expect(moved).toMatchObject({ row_index: null, column_index: null });
  });

  it.each(settings)('G10 $setting und Tauschen treffen sich genau in der Mitte: einer scheitert, keine Aufgabe verirrt sich', async ({ sql, cell }) => {
    const id = await tomsGame();
    await addTasks(id, [LIFT, { row_index: cell[0]!, column_index: cell[1]!, text: 'Fällt weg' }]);
    const swapping = await sessionAs(tomId);
    // Der erste Schritt von swap_cells; hier angehalten, bevor der Tausch das Spiel sperrt.
    await swapping.query('select id from public.tasks where game_id = $1 and row_index = $2 and column_index = $3 for update', [id, ...cell]);
    const resizing = await sessionAs(tomId);
    const resized = finish(resizing, sql, [id]);
    await untilWaiting(resizing);
    const swapped = finish(swapping, 'select public.swap_cells($1, 0, 0, $2, $3)', [id, ...cell]);
    const errors = await Promise.all([resized, swapped]);
    expect(errors.filter((error) => error === 'deadlock detected')).toHaveLength(1);
    expect(errors.filter((error) => error === null)).toHaveLength(1);
    // Scheitert das Umstellen, holt Tom es nach; danach steht in jedem Fall nur noch eine Aufgabe auf dem Brett.
    if (errors[0] !== null) await runSql(sql, [id]);
    const tasks = await tasksInDatabase(id);
    expect(tasks.map((task) => task.text).sort()).toEqual(['Als Erster am Lift', 'Fällt weg']);
    expect(tasks.map((task) => [task.row_index, task.column_index])).toEqual([[0, 0], [null, null]]);
  });

  it('G6 schon verirrte Aufgaben kommen unter „Nicht mehr auf dem Brett“, aber nur vor dem Start', async () => {
    const small = await tomsGame({ size: 4 });
    const withFreeCell = await tomsGame({ free_cell: true });
    const running = await tomsGame({ size: 4 });
    await addTasks(small, [LIFT]);
    await addTasks(withFreeCell, [LIFT]);
    await startGame(running);
    // So kam es früher durch zwei Geräte; die Prüfungen lehnen es zu Recht ab, deshalb an ihnen vorbei.
    const stray = "insert into public.tasks (game_id, row_index, column_index, text, proof_types) values ($1, $2, $3, 'Verirrt', array['none'])";
    await runSql(stray, [small, 4, 4], { skipTriggers: true });
    await runSql(stray, [withFreeCell, 2, 2], { skipTriggers: true });
    await runSql(stray, [running, 4, 4], { skipTriggers: true });
    await runSql(cleanupFrom('20261229190000_lock_game_on_task_change.sql', /update public\.tasks t[\s\S]*?;/));
    for (const id of [small, withFreeCell]) {
      expect(await taskAt(id, 0, 0)).toMatchObject({ text: LIFT.text });
      expect((await tasksInDatabase(id)).find((task) => task.text === 'Verirrt')).toMatchObject({ row_index: null, column_index: null });
    }
    expect(await taskAt(running, 4, 4)).toMatchObject({ text: 'Verirrt' });
  });
});

// Direkt in der Datenbank, weil es um Rechte geht, die die Schnittstelle gar nicht erst anbietet.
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

  it('angemeldete Personen haben an Aufgaben nur die vergebenen Rechte, ohne Anmeldung keine', async () => {
    const tables = await query<{ grantee: string; privileges: string }>(`
      select grantee, string_agg(privilege_type, ',' order by privilege_type) as privileges
      from information_schema.role_table_grants
      where table_schema = 'public' and table_name = 'tasks' and grantee in ('anon', 'authenticated')
      group by grantee order by grantee`);
    expect(tables).toEqual([{ grantee: 'authenticated', privileges: 'DELETE,SELECT' }]);
    const columns = await query<{ privilege_type: string; columns: string }>(`
      select privilege_type, string_agg(column_name, ',' order by column_name) as columns
      from information_schema.column_privileges
      where table_schema = 'public' and table_name = 'tasks' and grantee = 'authenticated'
        and privilege_type in ('INSERT', 'UPDATE')
      group by privilege_type order by privilege_type`);
    expect(columns).toEqual([
      { privilege_type: 'INSERT', columns: 'column_index,game_id,id,keyword,proof_types,row_index,text' },
      { privilege_type: 'UPDATE', columns: 'column_index,keyword,proof_types,row_index,text' },
    ]);
  });

  it('eine Aufgabe wandert nicht in ein anderes Spiel', async () => {
    const id = await tomsGame();
    const other = await tomsGame();
    await addTasks(id, [LIFT]);
    expect(reason((await tom.from('tasks').update({ game_id: other }).eq('game_id', id)).error)).toBe('42501');
    expect(await tasksInDatabase(id)).toHaveLength(1);
  });
});
