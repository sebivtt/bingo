import { MESSAGES, type ActionResult } from './auth';
import {
  CONFIRMATION_MESSAGES,
  alreadyAnswered,
  type CellConfirmation,
  type ConfirmationStatus,
  type NewBingo,
  type OpenRequest,
} from './confirmationRules';
import { run } from './games';
import { PHOTO_MESSAGES } from './photoRules';
import { PLAY_MESSAGES } from './playRules';
import { callOrRefuse, type CallResult, type Refusals } from './refusals';
import { supabase } from './supabase';
import { VIDEO_MESSAGES } from './videoRules';

// Zugang der App zu Anfragen um Bestätigung und zu „Neu seit deinem letzten Besuch“ (Issue #8). Wer fragen, antworten
// und was sehen darf, entscheidet die Datenbank selbst (supabase/migrations/20261229160000_confirmations.sql).

type OpenRow = {
  id: string;
  game_title: string;
  player_name: string | null;
  task_text: string;
  i_am_witness: boolean;
};

type BoardRow = {
  task_id: string;
  request_id: string;
  status: ConfirmationStatus;
  witness_name: string | null;
  answered_by_name: string | null;
  reason: string | null;
};

type VisitData = {
  since: string | null;
  until: string;
  bingos: { game_id: string; game_title: string; user_id: string; player_name: string | null }[];
};

/** Ablehnungen der Datenbank mit eigenem Satz (Issue #8, „Meldungen“); der Name kommt von der Datenbank mit. */
const REFUSALS: Refusals = {
  already_confirmed: (name) => alreadyAnswered('confirmed', name),
  already_rejected: (name) => alreadyAnswered('rejected', name),
  request_withdrawn: () => CONFIRMATION_MESSAGES.withdrawn,
  request_expired: () => CONFIRMATION_MESSAGES.expired,
  witness_not_player: () => CONFIRMATION_MESSAGES.witnessGone,
  game_ended: () => PLAY_MESSAGES.gameOver,
  // Auf einem anderen Gerät ist das Feld inzwischen mit Foto oder Video erledigt (#50).
  photo_changed: () => PHOTO_MESSAGES.changed,
  video_changed: () => VIDEO_MESSAGES.changed,
};

/** Ergebnis einer Änderung; `refused`: Inzwischen gilt etwas anderes, die Anzeige gehört neu geladen. */
export type ConfirmationResult = { error: ActionResult; refused: boolean };

/** Anfragen auf dem Brett einer Person, nach Aufgabe; auf fremden Brettern nur die wartenden, ohne Namen und Grund. */
export async function loadBoardConfirmations(
  gameId: string,
  userId: string,
): Promise<{ confirmations: Map<string, CellConfirmation>; error: ActionResult }> {
  const { data, error } = await run(() => supabase.rpc('board_confirmations', { game: gameId, player: userId }));
  const entries = ((data ?? []) as BoardRow[]).map(
    (row): [string, CellConfirmation] => [
      row.task_id,
      {
        requestId: row.request_id,
        status: row.status,
        witness: row.witness_name,
        answeredBy: row.answered_by_name,
        reason: row.reason,
      },
    ],
  );
  return { confirmations: new Map(entries), error };
}

/** „Bitte bestätigen“: offene Anfragen der anderen in der richtigen Reihenfolge, aus allen Spielen oder aus einem. */
export async function loadOpenRequests(gameId?: string): Promise<{ requests: OpenRequest[]; error: ActionResult }> {
  const { data, error } = await run(() => supabase.rpc('open_requests', gameId ? { game: gameId } : {}));
  const requests = ((data ?? []) as OpenRow[]).map((row) => ({
    id: row.id,
    gameTitle: row.game_title,
    playerName: row.player_name ?? '–',
    taskText: row.task_text,
    iAmWitness: row.i_am_witness,
  }));
  return { requests, error };
}

type NewRequest = { id: string; taskId: string; phoneTime: string; witness: { userId: string } | null };

/** „Um Bestätigung bitten“ mit Zeitpunkt und fester Kennung vom Handy (wie `checkCell`); liefert die Kennung der Anfrage. */
export async function requestConfirmation({ id, taskId, phoneTime, witness }: NewRequest): Promise<CallResult<string>> {
  const result = await callOrRefuse<string>(
    'request_confirmation',
    { task: taskId, witness: witness?.userId ?? null, phone_time: phoneTime, entry: id },
    REFUSALS,
  );
  return result.error || result.data ? result : { ...result, error: MESSAGES.failed };
}

/** „Anfrage zurückziehen“. */
export function withdrawRequest(requestId: string): Promise<ConfirmationResult> {
  return callOrRefuse('withdraw_request', { request: requestId }, REFUSALS);
}

/** „Bestätigen“. */
export function confirmRequest(requestId: string): Promise<ConfirmationResult> {
  return callOrRefuse('answer_request', { request: requestId, confirm: true }, REFUSALS);
}

/** „Ablehnen“, wahlweise mit Grund. */
export function rejectRequest(requestId: string, reason: string | null): Promise<ConfirmationResult> {
  return callOrRefuse('answer_request', { request: requestId, confirm: false, rejection_reason: reason }, REFUSALS);
}

/** Nach dem Tipp auf eine Mitteilung: warum sich die Anfrage nicht mehr beantworten lässt, sonst `null` (Issue 118, G58, G69). */
export async function whyRequestIsGone(requestId: string): Promise<string | null> {
  const { error, refused } = await callOrRefuse('check_request', { request: requestId }, REFUSALS);
  // Ohne Netz oder bei einer Störung weiß es niemand; dass der Stand alt ist, zeigt die Seite selbst.
  return refused ? error : null;
}

/** Neue Bingos seit einem Besuch: `since` ist der verwendete Zeitpunkt, `until` der, den `markVisit` vermerkt. */
export type Visit = { since: string | null; until: string | null; bingos: NewBingo[] };

/** Neue Bingos der anderen seit `since`, ohne Angabe seit dem letzten vermerkten Besuch (S28). */
export async function loadNewBingos(since: string | null): Promise<{ visit: Visit; error: ActionResult }> {
  const { data, error } = await run(() => supabase.rpc('new_bingos', { seen_since: since }));
  const { bingos = [], ...times } = (data ?? {}) as Partial<VisitData>;
  return {
    visit: {
      since: times.since ?? null,
      until: times.until ?? null,
      bingos: bingos.map((row) => ({
        gameId: row.game_id,
        gameTitle: row.game_title,
        userId: row.user_id,
        playerName: row.player_name ?? '–',
      })),
    },
    error,
  };
}

/**
 * Vermerkt den Besuch, nachdem die Startseite zu sehen war. Scheitert das, stehen dieselben Bingos beim nächsten Öffnen
 * noch einmal da; eine Meldung dazu hülfe niemandem.
 */
export async function markVisit(until: string): Promise<void> {
  await run(() => supabase.rpc('mark_visit', { seen_until: until }));
}
