import { berlinToday, dayAfter } from './gameRules';
import type { Noun } from './photoRules';

// Regeln zum Verlauf, die ohne Datenbank gelten (Issue #9, NAW-05): Wortlaut und Uhrzeit. Was im Verlauf steht und wer
// ihn sieht, bestimmt die Datenbank (`game_feed` in supabase/migrations/20261231010000_delete_evidence.sql).

/** Ein Eintrag im Verlauf: ein erledigtes Feld oder ein Bingo. */
export type FeedEntry = {
  /** Eindeutig je Eintrag; zusammen mit dem Zeitpunkt die Stelle, ab der „Mehr laden“ weitermacht. */
  key: string;
  kind: 'cell' | 'bingo';
  happenedAt: string;
  playerName: string;
  /** Fehlt bei einem Bingo. */
  taskText: string | null;
  confirmed: boolean;
  /** Fehlt, wenn die Person nicht mehr mitspielt. */
  confirmedBy: string | null;
  /** Foto oder Video im Speicher; fehlt ohne oder wenn es gelöscht wurde. */
  photo: string | null;
  /** Länge des Videos (#10); fehlt bei einem Foto. */
  seconds?: number | null;
  /** Was hier 30 Tage nach dem Spielende gelöscht wurde (#43). */
  expired?: Noun | null;
};

/** So viele Einträge auf einmal (G24). */
export const FEED_PAGE = 20;

/** Höchstens so viele liefert die Datenbank auf einmal (`game_feed`). */
const FEED_LIMIT = 200;

/**
 * Wie viele Einträge beim Neuladen zu holen sind (G24): so viele, wie schon aufgeklappt waren. Einer unter der Grenze
 * der Datenbank, weil die App nach einem mehr fragt, um zu wissen, ob es weitergeht; sonst verschwände „Mehr laden“.
 */
export function refreshAmount(shown: number): number {
  return Math.min(Math.max(FEED_PAGE, shown), FEED_LIMIT - 1);
}

/** Wortlaut aus dem Issue #9, „Beispiel“. */
export const FEED_MESSAGES = { empty: 'Noch nichts geschafft. Los geht’s!' } as const;

/** Zeile im Verlauf, z. B. „Anna hat ‚Als Erster am Lift‘ geschafft · bestätigt von Carla“ (S36). */
export function feedLine(entry: FeedEntry): string {
  if (entry.kind === 'bingo') return `${entry.playerName} hat ein Bingo!`;
  const line = `${entry.playerName} hat ‚${entry.taskText ?? '–'}‘ geschafft`;
  if (!entry.confirmed) return line;
  return entry.confirmedBy ? `${line} · bestätigt von ${entry.confirmedBy}` : `${line} · bestätigt`;
}

/** Uhrzeit nach deutscher Zeit: „heute 14:32“, „gestern 09:10“, davor mit Datum „06.03. 09:10“. */
export function feedTime(happenedAt: string, now: Date): string {
  const date = new Date(happenedAt);
  const time = new Intl.DateTimeFormat('de', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' }).format(date);
  const day = berlinToday(date);
  if (day === berlinToday(now)) return `heute ${time}`;
  if (dayAfter(day) === berlinToday(now)) return `gestern ${time}`;
  return `${day.slice(8, 10)}.${day.slice(5, 7)}. ${time}`;
}
