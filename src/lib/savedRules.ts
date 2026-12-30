import { feedTime } from './feedRules';

// Regeln zum letzten Stand ohne Netz (Issue #40), ohne Browser und Datenbank.

/** Wie lange die App auf das Netz wartet, wenn sie einen gespeicherten Stand hat, z. B. im Funkloch mit „online“ (#75). */
export const PATIENCE_MS = 5000;

/** Hinweis oben in der App ohne Netz; `savedAt` ist der Zeitpunkt des gezeigten Stands, `null` ohne einen (G33). */
export function offlineLine(savedAt: number | null, now: Date): string {
  if (savedAt === null) return 'Ohne Netz · Noch nichts geladen. Öffne die App einmal mit Netz.';
  return `Ohne Netz · Stand von ${feedTime(new Date(savedAt).toISOString(), now)}`;
}

/** Spiele aus dem gespeicherten Stand, die es für diese Person nicht mehr gibt (G35). */
export function vanishedGames<T extends { id: string }>(saved: T[], current: { id: string }[]): T[] {
  return saved.filter((game) => !current.some((other) => other.id === game.id));
}
