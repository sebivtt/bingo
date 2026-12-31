/** Gerüst (Issue #115): ob der letzte Lauf der Erinnerungsmails von heute ist. */
export function isUpToDate(ranAt: Date, now: Date): boolean {
  return ranAt <= now;
}
