/** Wechselt die Seite; `endedGame` ist das Spiel, dessen Eingetipptes dabei wegfiel, weil es schon vorbei ist (Issue 79). */
export type Leave = (endedGame?: string) => void;

/** Bekommt, wohin es gehen soll, und geht dorthin, sobald nichts mehr verloren geht. */
type Guard = (leave: Leave) => void;

let guard: Guard | null = null;

/**
 * Meldet an, dass gerade etwas Eingetipptes verloren ginge, wenn die App von sich aus die Seite wechselt (Issue 133, G96).
 * Die Rückgabe meldet es wieder ab.
 */
export function guardLeaving(next: Guard): () => void {
  guard = next;
  return () => {
    if (guard === next) guard = null;
  };
}

/** Wechselt die Seite, ohne dass man darin auf „Zurück“ getippt hat, etwa nach dem Tipp auf eine Mitteilung. */
export function leaveSafely(leave: Leave): void {
  if (guard) guard(leave);
  else leave();
}
