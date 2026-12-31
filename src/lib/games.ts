import { MESSAGES, messageFor, type ActionResult } from './auth';
import { connectionLost } from './connection';
import { copyTitle } from './copyRules';
import { GAME_MESSAGES, type Game, type GameSettings, type ProofType } from './gameRules';
import { sessionReady } from './session';
import { supabase } from './supabase';

// Zugang der App zu den Spielen (Issue #32). Welche Spiele jemand sieht und ändern darf, entscheidet die Datenbank
// selbst (supabase/migrations/20261205120000_games.sql); die App fragt nur ab und zeigt Meldungen.

type GameRow = {
  id: string;
  creator_id: string;
  title: string;
  size: number;
  free_cell: boolean;
  shuffle_per_player: boolean;
  tasks_visible_before_start: boolean;
  default_proof_types: ProofType[];
  ends_on: string | null;
  started_at: string | null;
  ended_at: string | null;
  created_at: string;
};

const COLUMNS =
  'id, creator_id, title, size, free_cell, shuffle_per_player, tasks_visible_before_start, default_proof_types, ends_on, started_at, ended_at, created_at';

function fromRow(row: GameRow): Game {
  return {
    id: row.id,
    creatorId: row.creator_id,
    title: row.title,
    size: row.size,
    freeCell: row.free_cell,
    shufflePerPlayer: row.shuffle_per_player,
    tasksVisibleBeforeStart: row.tasks_visible_before_start,
    defaultProofTypes: row.default_proof_types,
    endsOn: row.ends_on,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    createdAt: row.created_at,
  };
}

function toRow(settings: Partial<GameSettings>): Partial<GameRow> {
  const row: Partial<GameRow> = {};
  if (settings.title !== undefined) row.title = settings.title;
  if (settings.size !== undefined) row.size = settings.size;
  if (settings.freeCell !== undefined) row.free_cell = settings.freeCell;
  if (settings.shufflePerPlayer !== undefined) row.shuffle_per_player = settings.shufflePerPlayer;
  if (settings.tasksVisibleBeforeStart !== undefined) row.tasks_visible_before_start = settings.tasksVisibleBeforeStart;
  if (settings.defaultProofTypes !== undefined) row.default_proof_types = settings.defaultProofTypes;
  if (settings.endsOn !== undefined) row.ends_on = settings.endsOn;
  return row;
}

/** Meldung zu einem Fehler der Datenbank; ein abgelehntes Enddatum (z. B. kurz nach Mitternacht) bekommt seinen Satz. */
function gameMessage(error: unknown): string {
  if (typeof error === 'object' && error !== null && (error as { message?: unknown }).message === 'ends_on_not_in_future') {
    return GAME_MESSAGES.endDateNotFuture;
  }
  return messageFor(error, MESSAGES.failed);
}

type Query<T> = () => PromiseLike<{ data: T; error: unknown }>;

/**
 * Führt eine Abfrage aus und macht aus jedem Fehler, auch einem geworfenen, eine Meldung. Meldet das Gerät selbst
 * „kein Netz“, gibt es die Meldung sofort: Supabase wiederholt Leseabfragen sonst rund 7 Sekunden lang. Bei
 * wackligem Netz, das das Gerät noch als verbunden meldet, helfen diese Wiederholungen dagegen. Dieselbe Meldung gibt
 * es, wenn eine abgelaufene Anmeldung im Funkloch nicht erneuert werden kann (#75). Ohne Verbindung erscheint oben der
 * Hinweis (#40).
 */
export async function run<T>(query: Query<T>): Promise<{ data: T | null; error: ActionResult }> {
  const result = await attempt(query);
  if (result.error === MESSAGES.offline) connectionLost();
  return result;
}

async function attempt<T>(query: Query<T>): Promise<{ data: T | null; error: ActionResult }> {
  try {
    if (!(await sessionReady())) return { data: null, error: MESSAGES.offline };
    const { data, error } = await query();
    return error ? { data: null, error: gameMessage(error) } : { data, error: null };
  } catch (error) {
    return { data: null, error: gameMessage(error) };
  }
}

const listeners = new Set<() => void>();

/** Ruft `listener` nach jeder gelungenen Änderung auf; liefert das Abmelden, passend für `useEffect`. */
export function onChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Wie `run`, für alles, was etwas ändert: Danach ist der gespeicherte Stand auf dem Handy veraltet und wird neu geladen
 * (#40); sonst fehlte ohne Netz der eigene letzte Haken.
 */
export async function runChange<T>(query: Query<T>): Promise<{ data: T | null; error: ActionResult }> {
  const result = await run(query);
  if (!result.error) for (const listener of listeners) listener();
  return result;
}

/** Alle Spiele, in denen die angemeldete Person mitspielt (Szenario A1, A8); sortiert wird in der App. */
export async function listGames(): Promise<{ games: Game[]; error: ActionResult }> {
  const { data, error } = await run(() => supabase.from('games').select(COLUMNS));
  return { games: ((data ?? []) as GameRow[]).map(fromRow), error };
}

/** Ein Spiel; `null`, wenn es fehlt oder die angemeldete Person es nicht sehen darf. */
export async function loadGame(id: string): Promise<{ game: Game | null; error: ActionResult }> {
  const { data, error } = await run(() => supabase.from('games').select(COLUMNS).eq('id', id).maybeSingle());
  return { game: data ? fromRow(data as GameRow) : null, error };
}

/**
 * Legt ein Spiel an. Die Kennung `id` erzeugt die App vorher und behält sie bei Wiederholungen: Kam ein erster
 * Versuch an, obwohl die Antwort im Funkloch verloren ging, scheitert der zweite an der Kennung, und es bleibt bei
 * einem Spiel (Szenario G4). Dann wird das schon angelegte Spiel geladen.
 */
export async function createGame(id: string, settings: GameSettings): Promise<{ game: Game | null; error: ActionResult }> {
  const created = await runChange(() => supabase.from('games').insert({ id, ...toRow(settings) }).select(COLUMNS).single());
  if (created.data) return { game: fromRow(created.data as GameRow), error: null };
  const existing = await loadGame(id);
  return existing.game ? existing : { game: null, error: created.error };
}

/**
 * Kopiert ein Spiel als Vorlage in ein neues mit der Kennung `id` (Issue #13); die Datenbank prüft, wer das darf. Wie beim
 * Anlegen bleibt `id` bei Wiederholungen gleich: Gibt es die Kopie schon, ist auch der zweite Versuch gelungen (G54).
 */
export async function copyGame(source: Game, id: string): Promise<ActionResult> {
  const args = { game: source.id, copy: id, new_title: copyTitle(source.title) };
  const { error } = await runChange(() => supabase.rpc('copy_game', args));
  // Ohne Verbindung gleich die Meldung: Nachsehen dauerte im Funkloch rund 7 Sekunden (siehe `run`), der nächste Versuch klärt es.
  if (!error || error === MESSAGES.offline) return error;
  return (await loadGame(id)).game ? null : error;
}

/** Speichert nur die geänderten Einstellungen, damit zwei Geräte sich nicht gegenseitig überschreiben (G4). */
export async function updateGame(id: string, change: Partial<GameSettings>): Promise<{ game: Game | null; error: ActionResult }> {
  const { data, error } = await runChange(() => supabase.from('games').update(toRow(change)).eq('id', id).select(COLUMNS).single());
  return { game: data ? fromRow(data as GameRow) : null, error };
}

/** Löscht ein Spiel; die Datenbank erlaubt das nur dem Ersteller und nur vor dem Start. */
export async function deleteGame(id: string): Promise<ActionResult> {
  const { data, error } = await runChange(() => supabase.from('games').delete().eq('id', id).select('id'));
  if (error) return error;
  // Nichts gelöscht heißt: Die Datenbank hat es nicht erlaubt, etwa weil das Spiel inzwischen gestartet ist.
  return data && data.length > 0 ? null : MESSAGES.failed;
}
