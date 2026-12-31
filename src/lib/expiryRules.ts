import { berlinToday } from './gameRules';
import type { Noun } from './photoRules';

// Regeln zum Löschen der Fotos und Videos nach dem Spielende, die ohne Datenbank gelten (Issue #43, NAW-06): Wortlaut.
// Bis wann sie da sind, bestimmt die Datenbank (`evidence_last_day` in
// supabase/migrations/20261231010000_delete_evidence.sql).

/** „Fotos und Videos sind noch bis 11.04.2027 da. …“ (S64); `null` ohne letzten Tag oder wenn er vorbei ist. */
export function deadlineNotice(lastDay: string | null | undefined, now: Date): string | null {
  if (!lastDay || lastDay < berlinToday(now)) return null;
  const [year, month, day] = lastDay.split('-');
  return `Fotos und Videos sind noch bis ${day}.${month}.${year} da. Sichere sie vorher.`;
}

/** Statt eines gelöschten Fotos oder Videos in Verlauf und Karte (S67). */
export function expiredLabel(noun: Noun): string {
  return `${noun} nach 30 Tagen gelöscht`;
}
