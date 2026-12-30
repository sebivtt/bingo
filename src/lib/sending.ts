import { MESSAGES } from './auth';
import { checkCell } from './boards';
import { requestConfirmation } from './confirmations';
import { answerWithin } from './connection';
import { run } from './games';
import { sendEvidence } from './photos';
import type { EvidenceFile } from './queueStore';
import type { CallResult } from './refusals';
import type { SentFields } from './sent';
import { supabase } from './supabase';
import { problemOf, type Problem, type WaitingEntry } from './waitingRules';

// Der eine Weg, auf dem Haken, Fotos, Videos und Anfragen hinausgehen (Issue #41), sofort oder später aus der Warteschlange.

/**
 * Was beim Senden herauskam. `refused`: Der Server nimmt es nicht an, auch später nicht. `failed`: Es klappte trotz Netz
 * nicht; `stale` heißt dabei, dass inzwischen etwas anderes gilt und die Anzeige neu geladen gehört.
 */
export type Outcome =
  | { status: 'sent'; fields: SentFields }
  | { status: 'offline' }
  | { status: 'refused'; problem: Problem; error: string }
  | { status: 'failed'; error: string; stale: boolean };

type Answer = Pick<CallResult<unknown>, 'error' | 'refused' | 'reason'>;

/** Ordnet eine Antwort ein; `null` heißt, es kam keine. */
function outcomeOf(answer: Answer | null, fields: () => SentFields): Outcome {
  if (!answer || answer.error === MESSAGES.offline) return { status: 'offline' };
  if (!answer.error) return { status: 'sent', fields: fields() };
  const problem = problemOf(answer.reason);
  if (problem) return { status: 'refused', problem, error: answer.error };
  return { status: 'failed', error: answer.error, stale: answer.refused };
}

type Options = {
  /** Wie lange ein Haken oder eine Anfrage auf Antwort wartet, in Millisekunden. */
  patience: number;
  onProgress?: (percent: number) => void;
};

/**
 * Sendet einen Eintrag. Dank der festen Kennung darf man das beliebig oft tun, auch wenn nur die Antwort verloren ging
 * (G36).
 */
export async function sendEntry(entry: WaitingEntry, evidence: EvidenceFile | null, options: Options): Promise<Outcome> {
  if (evidence) {
    const result = await sendEvidence({ ...entry, evidence, replaces: null }, options.onProgress ?? (() => undefined));
    const { photo, seconds, checkedAt } = result;
    // Eine wartende oder abgelehnte Anfrage hat die Datenbank dabei gelöscht (#50, M3–M5).
    return outcomeOf(result, () => ({ photo, seconds, checkedAt, removed: null, confirmation: null }));
  }
  if (entry.kind === 'request') {
    const result = await answerWithin(requestConfirmation(entry), options.patience);
    const witness = entry.witness?.name ?? null;
    // Wer neu fragt, hat den Hinweis auf ein entferntes Foto gelesen (#50, M8).
    return outcomeOf(result, () => ({
      confirmation: { requestId: result?.data ?? entry.id, status: 'open', witness, answeredBy: null, reason: null },
      removed: null,
    }));
  }
  const result = await answerWithin(checkCell(entry), options.patience);
  return outcomeOf(result, () => ({ checkedAt: result?.data ?? entry.phoneTime, confirmation: null }));
}

/** Ob man aus diesem Spiel entfernt wurde, statt z. B. selbst auszutreten (V47); `null`, wenn sich das gerade nicht sagen lässt. */
export async function wasRemoved(gameId: string): Promise<boolean | null> {
  return (await run(() => supabase.rpc('was_removed', { game: gameId }))).data as boolean | null;
}
