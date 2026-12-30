import type { ActionResult } from './auth';
import { runChange } from './games';
import { supabase } from './supabase';

/** Feste Ablehnungen der Datenbank und ihr Satz in der App; `detail` ist z. B. der Name, den die Datenbank mitgibt. */
export type Refusals = Record<string, (detail: string | null) => string>;

/** Ergebnis eines Aufrufs; `refused`: Die Datenbank hat aus einem bekannten Grund abgelehnt, der Stand hier ist veraltet. */
export type CallResult<T> = { data: T | null; error: ActionResult; refused: boolean };

/** Der Satz zu einem Fehler der Datenbank; `null`, wenn er nicht zu den bekannten Ablehnungen gehört. */
function refusalOf(error: unknown, refusals: Refusals): string | null {
  const { message, details } = (error ?? {}) as { message?: unknown; details?: unknown };
  if (typeof message !== 'string' || !Object.hasOwn(refusals, message)) return null;
  return refusals[message]!(typeof details === 'string' && details !== '' ? details : null);
}

/**
 * Führt eine Funktion der Datenbank aus und macht aus einer bekannten Ablehnung ihren Satz; alles andere ist „keine
 * Verbindung“ oder „hat nicht geklappt“ (`runChange`).
 */
export async function callOrRefuse<T>(name: string, args: Record<string, unknown>, refusals: Refusals): Promise<CallResult<T>> {
  let refusal: string | null = null;
  const result = await runChange(async () => {
    const response = await supabase.rpc(name, args);
    refusal = refusalOf(response.error, refusals);
    return refusal ? { data: null, error: null } : response;
  });
  return refusal ? { data: null, error: refusal, refused: true } : { data: result.data as T | null, error: result.error, refused: false };
}
