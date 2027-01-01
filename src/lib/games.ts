import { MESSAGES, messageFor, type ActionResult } from './auth';
import { answerWithin, connectionLost, connectionProven } from './connection';
import { copyTitle } from './copyRules';
import { GAME_MESSAGES, type Game, type GameSettings, type ProofType } from './gameRules';
import { INVITE_MESSAGES } from './inviteRules';
import { beginLoad } from './saved';
import { PATIENCE_MS } from './savedRules';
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

/**
 * Meldung zu einem Fehler der Datenbank. Einen eigenen Satz bekommen ein abgelehntes Enddatum (z. B. kurz nach Mitternacht),
 * ein Spiel, das inzwischen gestartet (Issue 80) oder vorbei ist, etwa auf einer über Mitternacht offenen Seite (Issue 60,
 * G115), und die Obergrenzen für Spiele und Aufgaben (Issue 57).
 */
function gameMessage(error: unknown): string {
  const { message } = (error ?? {}) as { message?: unknown };
  if (message === 'ends_on_not_in_future') return GAME_MESSAGES.endDateNotFuture;
  if (message === 'game_started') return GAME_MESSAGES.alreadyStarted;
  if (message === 'game_ended') return INVITE_MESSAGES.ended;
  if (message === 'too_many_games') return GAME_MESSAGES.tooManyGames;
  if (message === 'too_many_tasks') return GAME_MESSAGES.tooManyTasks;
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

/**
 * Warum sich in einem Spiel nichts mehr speichern lässt: vorbei (`over`) oder gelöscht (`gone`, Issue 152). Gefragt wird
 * die Datenbank, weil die Uhr des Handys falsch gehen kann (Issue 79, G118). `null`, wenn es noch läuft, aber auch, wenn
 * sie nicht rechtzeitig antwortet: So lange nimmt die Seite keinen Tipp an, deshalb auch ohne Wiederholungen (Prüfung M1).
 */
export async function whyClosed(id: string): Promise<'over' | 'gone' | null> {
  const query = () => supabase.from('games').select('game_has_ended').eq('id', id).retry(false).maybeSingle();
  const result = await answerWithin(run(query), PATIENCE_MS);
  if (!result || result.error) return null;
  const game = result.data as { game_has_ended: boolean } | null;
  if (!game) return 'gone';
  return game.game_has_ended ? 'over' : null;
}

/** Ob die Meldung heißt, dass das Spiel nicht mehr in Vorbereitung ist; dann ist die offene Seite veraltet (Issue 80). */
export function isNoLongerPreparing(message: string): boolean {
  return message === GAME_MESSAGES.alreadyStarted || message === INVITE_MESSAGES.ended;
}

/**
 * Sieht nach, ob ein Spiel nicht mehr in Vorbereitung ist, und liefert dann die Meldung dazu. Nötig, wo die Zugriffsregeln
 * eine Änderung nach dem Start ohne Fehler übergehen (Issue 80). `null`: noch in Vorbereitung oder nicht mehr da.
 */
export async function whyNotPreparing(id: string): Promise<ActionResult> {
  const { data, error } = await run(() => supabase.from('games').select('started_at, game_has_ended').eq('id', id).maybeSingle());
  if (error) return error;
  const game = data as { started_at: string | null; game_has_ended: boolean } | null;
  if (!game?.started_at) return null;
  return game.game_has_ended ? INVITE_MESSAGES.ended : GAME_MESSAGES.alreadyStarted;
}

/**
 * Die Meldung zu einer gescheiterten Änderung am Brett: Ist das Spiel inzwischen gestartet, gilt dieser Grund. Die Datenbank
 * nennt ihn nicht, wenn es die Aufgabe seit vor dem Start nicht mehr gibt (Prüfung zu Issue 80, M2).
 */
export async function orNotPreparing(id: string, error: ActionResult): Promise<ActionResult> {
  if (!error || error === MESSAGES.offline || isNoLongerPreparing(error)) return error;
  return (await whyNotPreparing(id)) ?? error;
}

const listeners = new Set<() => void>();
/** Die letzte gelungene Änderung, gezählt wie die Ladevorgänge (`beginLoad`), und was noch auf Antwort wartet (Issue 166). */
let changedAt = 0;
const changing = new Set<Promise<unknown>>();

/** Meldet eine gelungene Änderung. */
function announceChange() {
  changedAt = beginLoad();
  for (const listener of listeners) listener();
}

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
  const answer = run(query);
  changing.add(answer);
  const result = await answer;
  changing.delete(answer);
  if (!result.error) announceChange();
  return result;
}

/** Lädt noch einmal, wenn währenddessen eine eigene Änderung gelang: Das Geladene kennt sie vielleicht nicht (Issue 166). */
export async function loadAfterChanges<T>(
  load: () => Promise<{ data: T | null; error: ActionResult }>,
): Promise<{ data: T | null; error: ActionResult }> {
  const before = changedAt;
  const result = await load();
  return result.error || before === changedAt ? result : loadAfterChanges(load);
}

/** Die letzte gelungene Änderung als Nummer; ein Ladevorgang mit höherer Nummer kennt sie (Issue 166). */
export function lastChange(): number {
  return changedAt;
}

/** Ruft `done` nach jeder Änderung auf, die jetzt unterwegs ist und gelingt; eine hängende hält die anderen nicht auf (Issue 166). */
export function afterPendingChanges(done: () => void) {
  const before = changedAt;
  for (const answer of changing) void answer.then(() => before !== changedAt && done());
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
 * Holt nach einem Verbindungsfehler den gespeicherten Stand: Nur die Datenbank weiß, ob die Änderung ankam (Issue 82).
 * `null`, wenn das nicht gleich gelingt, deshalb ohne Wiederholungen. Gelingt es, laden auch die offenen Seiten neu.
 */
export async function lookUpGame(id: string): Promise<Game | null> {
  const query = () => supabase.from('games').select(COLUMNS).eq('id', id).retry(false).maybeSingle();
  const result = await answerWithin(run(query), PATIENCE_MS);
  if (!result || result.error) return null;
  // Die Änderung kann angekommen sein; wer vorher gelesen hat, liest noch einmal (Prüfung M1). Zuerst, damit das Neuladen gleich danach schon zählt.
  announceChange();
  connectionProven();
  return result.data ? fromRow(result.data as GameRow) : null;
}

/**
 * Legt ein Spiel an. Die Kennung `id` erzeugt die App vorher und behält sie bei Wiederholungen: Kam ein erster
 * Versuch an, obwohl die Antwort im Funkloch verloren ging, scheitert der zweite an der Kennung, und es bleibt bei
 * einem Spiel (Szenario G4). Dann wird das schon angelegte Spiel geladen. Scheitert auch das, gilt dessen Meldung: Der
 * Satz zur Obergrenze wäre falsch, wenn das 50. Spiel schon da ist (Issue 57, G136).
 */
export async function createGame(id: string, settings: GameSettings): Promise<{ game: Game | null; error: ActionResult }> {
  const created = await runChange(() => supabase.from('games').insert({ id, ...toRow(settings) }).select(COLUMNS).single());
  if (created.data) return { game: fromRow(created.data as GameRow), error: null };
  const existing = await loadGame(id);
  return existing.game ? existing : { game: null, error: existing.error ?? created.error };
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
  const existing = await loadGame(id);
  return existing.game ? null : (existing.error ?? error);
}

/** Speichert nur die geänderten Einstellungen, damit zwei Geräte sich nicht gegenseitig überschreiben (G4). */
export async function updateGame(id: string, change: Partial<GameSettings>): Promise<{ game: Game | null; error: ActionResult }> {
  const { data, error } = await runChange(() => supabase.from('games').update(toRow(change)).eq('id', id).select(COLUMNS).single());
  return { game: data ? fromRow(data as GameRow) : null, error };
}

/**
 * Sieht nach einer Ablehnung nach, ob schon erledigt ist, was jemand wollte (Issue 60): Die Datenbank antwortet auf „schon
 * weg“ und „nicht erlaubt“ gleich. `query` sucht, was weg sein soll. Ist es noch da, bleibt es bei der Meldung `refused`;
 * lässt es sich nicht nachsehen, kommt die Meldung dazu.
 */
export async function unlessGone(refused: string, query: Query<unknown>): Promise<ActionResult> {
  const { data, error } = await run(query);
  if (error) return error;
  return data ? refused : null;
}

/** Sucht ein Spiel; findet es nicht, wenn es weg ist oder die angemeldete Person nicht mehr mitspielt. */
export const findGame = (id: string) => supabase.from('games').select('id').eq('id', id).maybeSingle();

/**
 * Ob es ein Spiel für die angemeldete Person sicher nicht mehr gibt (Issue 171). Bei einem Fehler oder ohne Netz `false`.
 * Wartet, anders als `whyClosed`, beliebig lange auf die Antwort; nur für Nachsehen im Hintergrund.
 */
export async function isGone(id: string): Promise<boolean> {
  const { data, error } = await run(() => findGame(id));
  return !error && !data;
}

/**
 * Löscht ein Spiel; die Datenbank erlaubt das nur dem Ersteller und nur vor dem Start. War es schon gelöscht, etwa auf
 * einem anderen Gerät, ist das kein Fehler (Issue 60, S121).
 */
export async function deleteGame(id: string): Promise<ActionResult> {
  const { data, error } = await runChange(() => supabase.from('games').delete().eq('id', id).select('id'));
  if (error || data?.length) return error;
  return unlessGone(MESSAGES.failed, () => findGame(id));
}
