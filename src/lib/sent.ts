import type { BoardCell } from './playRules';

// Was die App gerade selbst gesendet hat (Issue #41): damit offene Bretter es sofort zeigen und kein Ladevorgang, der
// vorher begann, das Feld noch einmal als offen zeigt.

/** Die Angaben eines Felds, die sich durch das Senden ändern. */
export type SentFields = Partial<BoardCell>;

type Listener = (gameId: string, taskId: string, fields: SentFields) => void;

const counts = new Map<string, number>();
const listeners = new Set<Listener>();

/** Wie oft für dieses Spiel schon etwas gesendet wurde, seit die App offen ist. */
export function sentCount(gameId: string): number {
  return counts.get(gameId) ?? 0;
}

/** Meldet ein eigenes Feld, das der Server angenommen hat. */
export function announceSent(gameId: string, taskId: string, fields: SentFields): void {
  counts.set(gameId, sentCount(gameId) + 1);
  for (const listener of listeners) listener(gameId, taskId, fields);
}

/** Ruft `listener` bei jedem angenommenen Feld auf; liefert das Abmelden, passend für `useEffect`. */
export function onSent(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Die Felder mit den neuen Angaben zu einer Aufgabe. */
export function withFields(cells: BoardCell[], taskId: string, fields: SentFields): BoardCell[] {
  return cells.map((cell) => (cell.taskId === taskId ? { ...cell, ...fields } : cell));
}
