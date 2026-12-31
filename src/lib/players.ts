import { MESSAGES, type ActionResult } from './auth';
import { findGame, run, runChange, unlessGone } from './games';
import { deleteLeftovers } from './photos';
import { supabase } from './supabase';

// Zugang der App zur Mitspielerliste (Issue #37, EIN-02). Wer was sehen und ändern darf, entscheidet die Datenbank
// selbst (supabase/migrations/20261205190000_manage_players.sql); die App fragt nur und zeigt die Meldungen.

/** Eine Person in der Liste „Mitspieler“ oder, nur beim Ersteller, „Entfernt“; Mail-Adressen gibt es hier nicht. */
export type ListedPlayer = { userId: string; name: string; removed: boolean };

/** Wortlaut aus dem Issue #37, „Beispiel“. */
export const PLAYER_MESSAGES = {
  confirmLeave: 'Wirklich austreten? Dein Stand und deine Beweise werden gelöscht.',
  confirmRenew: 'Neuen Link und Code erstellen? Die alten gehen dann nicht mehr. Wer schon dabei ist, bleibt dabei.',
} as const;

/** Rückfrage vor dem Entfernen, z. B. „Ben entfernen? Sein Stand und seine Beweise werden gelöscht.“ */
export function confirmRemoveText(name: string): string {
  return `${name} entfernen? Sein Stand und seine Beweise werden gelöscht.`;
}

type Row = { user_id: string; display_name: string | null; removed: boolean };

/** Mitspieler eines Spiels in der Reihenfolge des Beitretens, beim Ersteller danach die Entfernten. */
export async function loadPlayers(gameId: string): Promise<{ players: ListedPlayer[]; error: ActionResult }> {
  const { data, error } = await run(() => supabase.rpc('list_players', { game: gameId }));
  const rows = (data ?? []) as Row[];
  // Ohne Anzeigenamen kommt niemand über die App ins Spiel; der Strich hält nur die Liste lesbar.
  return { players: rows.map((row) => ({ userId: row.user_id, name: row.display_name ?? '–', removed: row.removed })), error };
}

/**
 * Entfernt jemanden aus dem eigenen Spiel (M2); die Datenbank erlaubt es nur dem Ersteller und bis zum Spielende.
 * `alreadyGone`: Die Person war schon nicht mehr dabei, meist weil sie gerade selbst ausgetreten ist (Prüfung, B2);
 * das ist kein Fehler, sie kommt dann nur nicht unter „Entfernt“. Ihre Fotos löscht die App gleich aus dem Speicher (#9, G23).
 */
export async function removePlayer(gameId: string, userId: string): Promise<{ error: ActionResult; alreadyGone: boolean }> {
  let alreadyGone = false;
  const { error } = await runChange(async () => {
    const result = await supabase.rpc('remove_player', { game: gameId, player: userId });
    alreadyGone = result.error?.message === 'not_a_player';
    return alreadyGone ? { data: null, error: null } : result;
  });
  if (!error) void deleteLeftovers();
  return { error, alreadyGone };
}

/** Lässt eine entfernte Person wieder zu; beitreten muss sie danach selbst (M4). */
export async function readmitPlayer(gameId: string, userId: string): Promise<ActionResult> {
  return (await runChange(() => supabase.rpc('readmit_player', { game: gameId, player: userId }))).error;
}

/**
 * Austreten aus einem Spiel, das man nicht leitet (M5). War man schon nicht mehr dabei, etwa weil die erste Antwort im
 * Funkloch verloren ging, ist das kein Fehler (Issue 60, S120).
 */
export async function leaveGame(gameId: string): Promise<ActionResult> {
  const { error } = await runChange(() => supabase.rpc('leave_game', { game: gameId }));
  // Ohne Verbindung gleich die Meldung, wie beim Kopieren (`copyGame`).
  if (!error || error === MESSAGES.offline) return error;
  return unlessGone(error, () => findGame(gameId));
}

/** Neuer Link und Code (M6); liefert den neuen Code. */
export async function renewInvite(gameId: string): Promise<{ code: string | null; error: ActionResult }> {
  const { data, error } = await runChange(() => supabase.rpc('renew_invite', { game: gameId }));
  return { code: typeof data === 'string' ? data : null, error };
}
