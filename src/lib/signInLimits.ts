import { isAuthApiError } from '@supabase/supabase-js';

/**
 * Grenzen von Supabase beim Anmelden (Issue #67): `perAddress` heißt, an diese Adresse ging in der letzten Minute schon
 * ein Code, der nächste geht in `secondsLeft` Sekunden; `crowded` heißt, es melden sich gerade zu viele gleichzeitig an.
 */
export type SignInLimit = { kind: 'perAddress'; secondsLeft: number } | { kind: 'crowded' };

/**
 * Welche Grenze ein Fehler meldet; `null`, wenn er mit keiner Grenze zu tun hat. Die Minute je Adresse und die
 * Stundengrenze haben denselben Fehlercode, nur der englische Text unterscheidet sie. Ein unbekannter Text gilt als
 * Andrang, damit die App nie einen Code verspricht, der nicht kam.
 */
export function signInLimit(error: unknown): SignInLimit | null {
  if (!isAuthApiError(error) || error.status !== 429) return null;
  const seconds = /^For security purposes, you can only request this after (\d+) seconds?\b/.exec(error.message)?.[1];
  return seconds === undefined ? { kind: 'crowded' } : { kind: 'perAddress', secondsLeft: Number(seconds) };
}
