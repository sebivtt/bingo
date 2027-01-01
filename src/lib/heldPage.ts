// Was gerade offen oder angefangen ist und deshalb beim Nachladen stehen bleiben soll (Issues 80 und 185). Der Stand der
// Spielseite (`gameStore.ts`) sieht hier nach, bevor er die Seite wechselt.

/**
 * `window`: Ein Fenster ist offen; gestartet oder beendet erscheint erst danach. `typing`: Ein Text ist angefangen; die Seite
 * baut sich erst danach neu auf. `settings`: Die Einstellungen sind offen; nach einer Ablehnung bleiben sie mit der Meldung
 * stehen. `input`: Der Ersteller gibt etwas ein; gibt es das Spiel nicht mehr, verlässt ihn die Seite erst danach.
 */
export type Hold = 'window' | 'typing' | 'settings' | 'input';

const holds = new Map<symbol, Hold>();
const listeners = new Set<() => void>();

/** Ab jetzt ist das hier offen; die Rückgabe meldet es wieder ab. */
export function holdPage(what: Hold): () => void {
  const key = Symbol(what);
  holds.set(key, what);
  return () => {
    holds.delete(key);
    // Erst danach: „Speichern und weiter“ schließt ein Fenster und öffnet im selben Zug das nächste.
    queueMicrotask(() => {
      for (const listener of listeners) listener();
    });
  };
}

/** Ob so etwas gerade offen ist. */
export function isHeld(what: Hold): boolean {
  return [...holds.values()].includes(what);
}

/** Ruft `listener` auf, sobald etwas geschlossen ist; liefert das Abmelden. */
export function onRelease(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
