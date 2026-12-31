/** Der letzte Start des Tages in Weltzeit, wie in supabase/migrations/20261231030000_start_reminders.sql. */
const LAST_START = { hour: 11, minute: 7 };

/** So lange darf ein Lauf brauchen, bis sein Ergebnis dasteht. */
const PATIENCE_MS = 10 * 60_000;

/**
 * Ob `ranAt` zum letzten fälligen Start gehört oder danach liegt (Issue #115). Das Alter allein reicht nicht: Im Winter
 * liefe der erste der beiden Läufe noch vor 12 Uhr, und fiele der zweite aus, merkte es niemand.
 */
export function isUpToDate(ranAt: Date, now: Date): boolean {
  const start = new Date(now);
  start.setUTCHours(LAST_START.hour, LAST_START.minute, 0, 0);
  if (start.getTime() + PATIENCE_MS > now.getTime()) start.setUTCDate(start.getUTCDate() - 1);
  return ranAt >= start;
}
