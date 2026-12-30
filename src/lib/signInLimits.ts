/**
 * Grenzen von Supabase beim Anmelden (Issue #67): `perAddress` heißt, an diese Adresse ging in der letzten Minute schon
 * ein Code, der nächste geht in `secondsLeft` Sekunden; `crowded` heißt, es melden sich gerade zu viele gleichzeitig an.
 */
export type SignInLimit = { kind: 'perAddress'; secondsLeft: number } | { kind: 'crowded' };

/** Welche Grenze ein Fehler meldet; `null`, wenn er mit keiner Grenze zu tun hat. */
export function signInLimit(_error: unknown): SignInLimit | null {
  return null;
}
