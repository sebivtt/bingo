import { isAuthRetryableFetchError } from '@supabase/supabase-js';

/**
 * Bei Datenbank-Abfragen meldet Supabase eine abgerissene Verbindung nicht als `Error`, sondern als einfaches Objekt mit
 * leerer Kennung. Lehnt dagegen die Datenbank ab, steht dort immer eine Kennung wie „42501“.
 */
function isUnansweredQuery(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '';
}

/** Ob ein Fehler „keine Verbindung“ bedeutet, auch wenn das Gerät „online“ meldet: Vom Server kam keine brauchbare Antwort. */
export function isConnectionLoss(error: unknown): boolean {
  return (
    isAuthRetryableFetchError(error) ||
    isUnansweredQuery(error) ||
    (error instanceof Error && /fetch|network|load failed/i.test(error.message))
  );
}
