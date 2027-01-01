const HOUR_MS = 60 * 60 * 1000;

/**
 * Wie weit eine angefangene Anmeldung noch gilt, `sentAt` nach dem letzten Code (Issue #83, H3): eine Stunde lang der Code
 * (`otp_expiry` in supabase/config.jsonc), danach bis zu 24 Stunden nur noch die eingetippte Mail-Adresse.
 */
export function signInStage(sentAt: number, now: number): 'code' | 'email' | 'gone' {
  const age = now - sentAt;
  if (age < HOUR_MS) return 'code';
  return age < 24 * HOUR_MS ? 'email' : 'gone';
}
