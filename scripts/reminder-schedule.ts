/** Der letzte Start der Erinnerungsmails am Tag, in Weltzeit, wie in supabase/migrations/20261231030000_start_reminders.sql. */
const LAST_START = { hour: 11, minute: 7 };

/** Der Start der Sicherung jede Nacht, wie in supabase/migrations/20261231050000_start_backup.sql. */
export const BACKUP_START = { hour: 1, minute: 47 };

/** So lange darf ein Lauf brauchen, bis sein Ergebnis dasteht. */
const PATIENCE_MS = 10 * 60_000;

/**
 * Ob `ranAt` zum letzten fälligen Start (`due`, Weltzeit) gehört oder danach liegt (Issues #115 und #116). Das Alter allein reicht nicht: Im Winter
 * liefe der erste der beiden Läufe noch vor 12 Uhr, und fiele der zweite aus, merkte es niemand; bei der Sicherung verdeckte
 * eine von Hand am Vortag die ausgefallene Nacht. Was gilt, ist damit nie älter als 24 Stunden und 10 Minuten.
 */
export function isUpToDate(ranAt: Date, now: Date, due = LAST_START): boolean {
  const start = new Date(now);
  start.setUTCHours(due.hour, due.minute, 0, 0);
  if (start.getTime() + PATIENCE_MS > now.getTime()) start.setUTCDate(start.getUTCDate() - 1);
  return ranAt >= start;
}
