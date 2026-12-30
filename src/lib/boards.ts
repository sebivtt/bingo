import { MESSAGES, type ActionResult } from './auth';
import { loadBoardConfirmations } from './confirmations';
import { run } from './games';
import { PHOTO_MESSAGES, type Noun } from './photoRules';
import { PLAY_MESSAGES, type BoardCell } from './playRules';
import { callOrRefuse, type Refusals } from './refusals';
import { supabase } from './supabase';
import { VIDEO_MESSAGES } from './videoRules';

// Zugang der App zu den Brettern (Issue #6). Wer startet, wer wo abhakt und wer welche Bretter sieht, entscheidet die
// Datenbank selbst (supabase/migrations/20261206130000_boards.sql); die App fragt nur und zeigt die Meldungen.

type PhotoRow = { task_id: string; path: string | null; seconds: number | null; was_video: boolean };

type Row = { task_id: string; row_index: number; column_index: number; checked_at: string | null };

/**
 * Das Brett einer Person in einem Spiel samt Anfragen um Bestätigung (#8) und Fotos (#9) oder Videos (#10); leer, wenn das Spiel noch
 * nicht läuft oder man es nicht sehen darf.
 */
export async function loadBoard(gameId: string, userId: string): Promise<{ cells: BoardCell[]; error: ActionResult }> {
  const [{ data, error }, requests, photos] = await Promise.all([
    run(() =>
      supabase
        .from('board_cells')
        .select('task_id, row_index, column_index, checked_at')
        .eq('game_id', gameId)
        .eq('user_id', userId),
    ),
    loadBoardConfirmations(gameId, userId),
    run(() => supabase.from('evidence').select('task_id, path, seconds, was_video').eq('game_id', gameId).eq('user_id', userId)),
  ]);
  const photoOf = new Map(((photos.data ?? []) as PhotoRow[]).map((row) => [row.task_id, row]));
  // Ein Eintrag ohne Datei heißt: Der Ersteller hat das Foto oder Video entfernt.
  const removedOf = (row: PhotoRow | undefined): Noun | null => (row?.path === null ? (row.was_video ? 'Video' : 'Foto') : null);
  const cells = ((data ?? []) as Row[]).map((row) => ({
    taskId: row.task_id,
    row: row.row_index,
    column: row.column_index,
    checkedAt: row.checked_at,
    confirmation: requests.confirmations.get(row.task_id) ?? null,
    photo: photoOf.get(row.task_id)?.path ?? null,
    seconds: photoOf.get(row.task_id)?.seconds ?? null,
    removed: removedOf(photoOf.get(row.task_id)),
  }));
  return { cells, error: error ?? requests.error ?? photos.error };
}

/** Ablehnungen der Datenbank mit eigenem Satz in der App. */
const REFUSALS: Refusals = {
  ends_on_passed: () => PLAY_MESSAGES.endDatePassed,
  // Etwa nach Mitternacht auf einer noch offenen Seite.
  game_ended: () => PLAY_MESSAGES.gameOver,
  // Auf einem anderen Gerät ist das Feld inzwischen mit Foto oder Video erledigt (#50, M12).
  photo_changed: () => PHOTO_MESSAGES.changed,
  video_changed: () => VIDEO_MESSAGES.changed,
};

/** „Spiel starten“: Die Datenbank prüft Ersteller, leere Felder und Enddatum selbst. */
export async function startGame(gameId: string): Promise<ActionResult> {
  return (await callOrRefuse('start_game', { game: gameId }, REFUSALS)).error;
}

/**
 * „Erledigt“: hakt die Aufgabe auf dem eigenen Brett ab und liefert den gespeicherten Zeitpunkt. Für Bingo und Rangliste
 * zählt der Zeitpunkt auf dem Handy (SPL-03); unplausible ersetzt die Datenbank durch die Ankunft (#7, V24).
 */
export async function checkCell(
  taskId: string,
): Promise<{ checkedAt: string | null; error: ActionResult; refused: boolean }> {
  const { data, error, refused } = await callOrRefuse<string>(
    'check_cell',
    { task: taskId, phone_time: new Date().toISOString() },
    REFUSALS,
  );
  if (error) return { checkedAt: null, error, refused };
  return data ? { checkedAt: data, error: null, refused } : { checkedAt: null, error: MESSAGES.failed, refused };
}

/**
 * „Doch nicht erledigt“: nimmt den Haken auf dem eigenen Brett zurück, auch einen bestätigten (#8, S25). `refused`:
 * Inzwischen gilt etwas anderes, die Anzeige gehört neu geladen.
 */
export async function uncheckCell(taskId: string): Promise<{ checkedAt: null; error: ActionResult; refused: boolean }> {
  const { error, refused } = await callOrRefuse('uncheck_cell', { task: taskId }, REFUSALS);
  return { checkedAt: null, error, refused };
}
