import { MESSAGES, type ActionResult } from './auth';
import type { Cell, Task } from './boardRules';
import type { ProofType } from './gameRules';
import { run, runChange, unlessGone, orNotPreparing, whyNotPreparing } from './games';
import { supabase } from './supabase';

// Zugang der App zu den Aufgaben (Issue #33). Wer sie sehen und ändern darf und was nach dem Start gesperrt ist,
// entscheidet die Datenbank selbst (supabase/migrations/20261205150000_tasks.sql); die App fragt nur ab.

type TaskRow = {
  id: string;
  row_index: number | null;
  column_index: number | null;
  text: string;
  keyword: string | null;
  proof_types: ProofType[];
};

const COLUMNS = 'id, row_index, column_index, text, keyword, proof_types';

function fromRow(row: TaskRow): Task {
  return {
    id: row.id,
    row: row.row_index,
    column: row.column_index,
    text: row.text,
    keyword: row.keyword,
    proofTypes: row.proof_types,
  };
}

/** Was im Fenster eines Felds gespeichert wird. */
export type TaskInput = { text: string; keyword: string | null; proofTypes: ProofType[] };

/** Alle Aufgaben eines Spiels, die die angemeldete Person sehen darf; vor dem Start bei ausgeschaltetem Schalter keine. */
export async function loadTasks(gameId: string): Promise<{ tasks: Task[]; error: ActionResult }> {
  const { data, error } = await run(() => supabase.from('tasks').select(COLUMNS).eq('game_id', gameId));
  return { tasks: ((data ?? []) as TaskRow[]).map(fromRow), error };
}

/** Meldung, wenn ein anderes Gerät das Feld inzwischen mit einer anderen Aufgabe gefüllt hat (Issue 150). */
export const CELL_TAKEN = 'Auf diesem Feld steht inzwischen eine andere Aufgabe.';

/** Ob die Datenbank abgelehnt hat, weil auf dem Feld schon eine andere Aufgabe steht (Regel `one_task_per_cell`). */
function isCellTaken(error: unknown): boolean {
  const { message } = (error ?? {}) as { message?: unknown };
  return typeof message === 'string' && message.includes('one_task_per_cell');
}

/**
 * Speichert die Aufgabe eines Felds. Ein leeres Feld bekommt eine neue Aufgabe; deren Kennung erzeugt die App
 * vorher, damit eine nach einem Funkloch wiederholte Eingabe keine zweite ergibt (wie beim Anlegen eines Spiels):
 * Ging die Antwort verloren, obwohl die Aufgabe ankam, scheitert die Wiederholung, und die App ändert die vorhandene.
 * Gibt es eine vorhandene Aufgabe nicht mehr, weil ein anderes Gerät das Feld geleert hat, kommt sie mit derselben
 * Kennung neu aufs Feld. Ob das Feld frei ist, entscheidet die Datenbank; sonst heißt es `CELL_TAKEN` (Issue 150).
 */
export async function saveTask(
  gameId: string,
  cell: Cell,
  id: string,
  isNew: boolean,
  input: TaskInput,
): Promise<{ task: Task | null; error: ActionResult }> {
  const fields = { text: input.text, keyword: input.keyword, proof_types: input.proofTypes };
  const change = () => runChange(() => supabase.from('tasks').update(fields).eq('id', id).select(COLUMNS).maybeSingle());
  if (!isNew) {
    const { data, error } = await change();
    if (data) return { task: fromRow(data as TaskRow), error: null };
    if (error) return { task: null, error: await orNotPreparing(gameId, error) };
  }

  const row = { id, game_id: gameId, row_index: cell.row, column_index: cell.column, ...fields };
  let taken = false;
  const created = await runChange(async () => {
    const response = await supabase.from('tasks').insert(row).select(COLUMNS).single();
    taken = isCellTaken(response.error);
    return response;
  });
  if (created.data) return { task: fromRow(created.data as TaskRow), error: null };
  if (taken) return { task: null, error: CELL_TAKEN };
  const existing = await run(() => supabase.from('tasks').select('id').eq('id', id).maybeSingle());
  if (!existing.data) return { task: null, error: await orNotPreparing(gameId, existing.error ?? created.error) };
  const { data, error } = await change();
  if (data) return { task: fromRow(data as TaskRow), error: null };
  return { task: null, error: await orNotPreparing(gameId, error ?? MESSAGES.failed) };
}

/**
 * Speichert nach dem Start nur Text und Stichwort (BRT-05): Den Nachweis mitzuschicken, lehnte die Datenbank dann
 * auch ab, wenn er gleich bliebe.
 */
export async function correctTask(id: string, input: Omit<TaskInput, 'proofTypes'>): Promise<{ task: Task | null; error: ActionResult }> {
  const { data, error } = await runChange(() =>
    supabase.from('tasks').update({ text: input.text, keyword: input.keyword }).eq('id', id).select(COLUMNS).single(),
  );
  return { task: data ? fromRow(data as TaskRow) : null, error };
}

/**
 * „Feld leeren“: löscht die Aufgabe; die Datenbank erlaubt das nur dem Ersteller und nur vor dem Start. `alreadyGone`: Sie
 * war schon weg, etwa auf einem anderen Gerät geleert; das ist kein Fehler, nur ist das Brett hier dann veraltet (Issue 60).
 */
export async function deleteTask(gameId: string, id: string): Promise<{ error: ActionResult; alreadyGone: boolean }> {
  const { data, error: failed } = await runChange(() => supabase.from('tasks').delete().eq('id', id).select('id'));
  if (failed || data?.length) return { error: failed, alreadyGone: false };
  // Zuerst das Spiel: Nach dem Start verbirgt die Datenbank Aufgaben unter „Nicht mehr auf dem Brett“ auch vor dem
  // Ersteller; nicht zu finden heißt dann nicht geleert (Prüfung zu Issue 60, Befund 1).
  const error =
    (await whyNotPreparing(gameId)) ??
    (await unlessGone(MESSAGES.failed, () => supabase.from('tasks').select('id').eq('id', id).maybeSingle()));
  return { error, alreadyGone: !error };
}

/** „Tauschen“: zwei Felder wechseln in einem Schritt den Platz, samt Stichwort und Nachweis (B4). */
export async function swapCells(gameId: string, from: Cell, to: Cell): Promise<ActionResult> {
  const args = { game: gameId, from_row: from.row, from_column: from.column, to_row: to.row, to_column: to.column };
  return orNotPreparing(gameId, (await runChange(() => supabase.rpc('swap_cells', args))).error);
}

/**
 * Holt eine Aufgabe aus „Nicht mehr auf dem Brett“ zurück auf ein leeres Feld (B5). Nach dem Start sieht auch der Ersteller
 * solche Aufgaben nicht mehr: Die Änderung trifft dann keine Zeile und meldet keinen Fehler (Issue 80).
 */
export async function placeTask(gameId: string, id: string, cell: Cell): Promise<ActionResult> {
  const position = { row_index: cell.row, column_index: cell.column };
  const { data, error } = await runChange(() => supabase.from('tasks').update(position).eq('id', id).select('id'));
  return error || data?.length ? error : whyNotPreparing(gameId);
}

/** Anzeigename des Erstellers für „Tom bereitet das Brett noch vor.“; `null`, wenn er nicht gelesen werden kann. */
export async function loadCreatorName(creatorId: string): Promise<{ name: string | null; error: ActionResult }> {
  const { data, error } = await run(() =>
    supabase.from('profiles').select('display_name').eq('id', creatorId).maybeSingle(),
  );
  return { name: (data as { display_name: string } | null)?.display_name ?? null, error };
}
