import { isAuthRetryableFetchError } from '@supabase/supabase-js';

/** Ob ein Fehler „keine Verbindung“ bedeutet: Vom Server kam keine brauchbare Antwort. */
export function isConnectionLoss(error: unknown): boolean {
  return isAuthRetryableFetchError(error) || (error instanceof Error && /fetch|network|load failed/i.test(error.message));
}
