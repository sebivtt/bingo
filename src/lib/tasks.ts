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

/** Meldung, wenn das Brett auf einem anderen Gerät verkleinert wurde und das Feld wegfiel (Issue 185, G177). */
export const CELL_GONE = 'Dieses Feld gibt es nicht mehr. Das Brett ist jetzt kleiner.';

/** Warum die Datenbank ein Feld nicht hergibt: Dort steht schon eine andere Aufgabe (Regel `one_task_per_cell`), oder es fehlt. */
type Refusal = 'taken' | 'not-on-board' | null;

function refusalOf(error: unknown): Refusal {
  const { message } = (error ?? {}) as { message?: unknown };
  if (typeof message !== 'string') return null;
  if (message.includes('one_task_per_cell')) return 'taken';
  return message === 'cell_not_on_board' ? 'not-on-board' : null;
}

/** Wie `runChange`, für alles, was eine Aufgabe auf ein Feld setzt; merkt sich, warum die Datenbank das ablehnt. */
async function runPlacing<T>(query: () => PromiseLike<{ data: T; error: unknown }>) {
  let refusal: Refusal = null;
  const result = await runChange(async () => {
    const response = await query();
    refusal = refusalOf(response.error);
    return response;
  });
  return { ...result, refusal: refusal as Refusal };
}

/** Die Meldung zu einer Ablehnung. Ein Feld kann auch fehlen, weil es jetzt das Freifeld ist; dann gilt der Satz zur Größe nicht. */
async function messageOf(gameId: string, cell: Cell, refusal: Refusal, error: ActionResult): Promise<ActionResult> {
  if (refusal === 'taken') return CELL_TAKEN;
  if (refusal !== 'not-on-board') return orNotPreparing(gameId, error);
  const { data } = await run(() => supabase.from('games').select('size').eq('id', gameId).maybeSingle());
  const size = (data as { size: number } | null)?.size;
  return size !== undefined && (cell.row >= size || cell.column >= size) ? CELL_GONE : error;
}

/** Was sich an einer Aufgabe geändert hat, damit zwei Geräte sich nicht gegenseitig überschreiben; leer, wenn nichts. */
export function changedFields(task: Task, input: TaskInput): Partial<TaskInput> {
  return {
    ...(input.text !== task.text && { text: input.text }),
    ...(input.keyword !== task.keyword && { keyword: input.keyword }),
    ...(input.proofTypes.join() !== task.proofTypes.join() && { proofTypes: input.proofTypes }),
  };
}

const toRow = ({ proofTypes, ...rest }: Partial<TaskInput>) => ({ ...rest, ...(proofTypes && { proof_types: proofTypes }) });

/**
 * Speichert die Aufgabe eines Felds; `known` ist sie, wie das Fenster sie kennt, `undefined` bei einem leeren Feld. An einer
 * vorhandenen ändert sich nur, was anders ist (Issue 185, S171). Ein leeres Feld bekommt eine neue Aufgabe; deren Kennung erzeugt die App
 * vorher, damit eine nach einem Funkloch wiederholte Eingabe keine zweite ergibt (wie beim Anlegen eines Spiels):
 * Ging die Antwort verloren, obwohl die Aufgabe ankam, scheitert die Wiederholung, und die App ändert die vorhandene.
 * Gibt es eine vorhandene Aufgabe nicht mehr, weil ein anderes Gerät das Feld geleert hat, kommt sie mit derselben
 * Kennung neu aufs Feld. Ob das Feld frei ist, entscheidet die Datenbank; sonst heißt es `CELL_TAKEN` (Issue 150).
 */
export async function saveTask(
  gameId: string,
  cell: Cell,
  id: string,
  known: Task | undefined,
  input: TaskInput,
): Promise<{ task: Task | null; error: ActionResult }> {
  const change = (fields: Partial<TaskInput>) =>
    runChange(() => supabase.from('tasks').update(toRow(fields)).eq('id', id).select(COLUMNS).maybeSingle());
  if (known) {
    const { data, error } = await change(changedFields(known, input));
    if (data) return { task: fromRow(data as TaskRow), error: null };
    if (error) return { task: null, error: await orNotPreparing(gameId, error) };
  }

  const row = { id, game_id: gameId, row_index: cell.row, column_index: cell.column, ...toRow(input) };
  const created = await runPlacing(() => supabase.from('tasks').insert(row).select(COLUMNS).single());
  if (created.data) return { task: fromRow(created.data as TaskRow), error: null };
  if (created.refusal) return { task: null, error: await messageOf(gameId, cell, created.refusal, created.error) };
  const existing = await run(() => supabase.from('tasks').select('id').eq('id', id).maybeSingle());
  if (!existing.data) return { task: null, error: await orNotPreparing(gameId, existing.error ?? created.error) };
  const { data, error } = await change(input);
  if (data) return { task: fromRow(data as TaskRow), error: null };
  return { task: null, error: await orNotPreparing(gameId, error ?? MESSAGES.failed) };
}

/**
 * Speichert nach dem Start nur Text und Stichwort (BRT-05), und davon nur, was anders ist: Den Nachweis mitzuschicken,
 * lehnte die Datenbank dann auch ab, wenn er gleich bliebe.
 */
export async function correctTask(known: Task, input: TaskInput): Promise<{ task: Task | null; error: ActionResult }> {
  const fields = { ...changedFields(known, input), proofTypes: undefined };
  const { data, error } = await runChange(() =>
    supabase.from('tasks').update(toRow(fields)).eq('id', known.id).select(COLUMNS).single(),
  );
  return { task: data ? fromRow(data as TaskRow) : null, error };
}

/**
 * „Feld leeren“: löscht die Aufgabe; die Datenbank erlaubt das nur dem Ersteller und nur vor dem Start. `place`: wo
 * sie zuletzt lag, denn ein anderes Gerät kann sie getauscht haben (Issue 173). `null`: Sie war schon weg, etwa auf einem
 * anderen Gerät geleert; das ist kein Fehler, nur ist das Brett hier dann veraltet (Issue 60).
 */
export async function deleteTask(
  gameId: string,
  id: string,
): Promise<{ error: ActionResult; place: Pick<Task, 'row' | 'column'> | null }> {
  const { data, error: failed } = await runChange(() => supabase.from('tasks').delete().eq('id', id).select(COLUMNS));
  const deleted = (data as TaskRow[] | null)?.[0];
  if (failed || deleted) return { error: failed, place: deleted ? fromRow(deleted) : null };
  // Zuerst das Spiel: Nach dem Start verbirgt die Datenbank Aufgaben unter „Nicht mehr auf dem Brett“ auch vor dem
  // Ersteller; nicht zu finden heißt dann nicht geleert (Prüfung zu Issue 60, Befund 1).
  const error =
    (await whyNotPreparing(gameId)) ??
    (await unlessGone(MESSAGES.failed, () => supabase.from('tasks').select('id').eq('id', id).maybeSingle()));
  return { error, place: null };
}

/** „Tauschen“: zwei Felder wechseln in einem Schritt den Platz, samt Stichwort und Nachweis (B4). */
export async function swapCells(gameId: string, from: Cell, to: Cell): Promise<ActionResult> {
  const args = { game: gameId, from_row: from.row, from_column: from.column, to_row: to.row, to_column: to.column };
  const { error, refusal } = await runPlacing(() => supabase.rpc('swap_cells', args));
  // Fehlt eines der beiden Felder, liegt es außerhalb; es genügt die äußerste Zeile und Spalte.
  const furthest = { row: Math.max(from.row, to.row), column: Math.max(from.column, to.column) };
  return error && messageOf(gameId, furthest, refusal, error);
}

/**
 * Holt eine Aufgabe aus „Nicht mehr auf dem Brett“ zurück auf ein leeres Feld (B5). Nach dem Start sieht auch der Ersteller
 * solche Aufgaben nicht mehr: Die Änderung trifft dann keine Zeile und meldet keinen Fehler (Issue 80). Hat ein anderes
 * Gerät das Feld inzwischen gefüllt, heißt es `CELL_TAKEN` (Issue 185, G179).
 */
export async function placeTask(gameId: string, id: string, cell: Cell): Promise<ActionResult> {
  const position = { row_index: cell.row, column_index: cell.column };
  const { data, error, refusal } = await runPlacing(() => supabase.from('tasks').update(position).eq('id', id).select('id'));
  if (refusal) return messageOf(gameId, cell, refusal, error);
  return error || data?.length ? error : whyNotPreparing(gameId);
}
