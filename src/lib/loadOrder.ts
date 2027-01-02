/** Wie ein Ladevorgang ausging: aus dem Netz, mit dem auf dem Handy gespeicherten Stand oder gar nicht. */
export type Outcome = 'fresh' | 'saved' | 'failed';

/** Der Ausgang zu einem Ergebnis von `loadOrSaved`. */
export const outcomeOf = ({ data, old }: { data: unknown; old: boolean }): Outcome => (data === null ? 'failed' : old ? 'saved' : 'fresh');

/**
 * Welche von mehreren Antworten zählt, wenn sich Ladevorgänge überholen (Issue #83, G215): Eine ältere ersetzt nie eine
 * neuere. Kommt sie dagegen zuerst an, erscheint sie, denn am Lift dauert auch der nächste Versuch. Scheitert ein Versuch von
 * vor dem letzten „Nochmal versuchen“, kommt keine Meldung, denn der neue läuft ja noch. Ein gespeicherter Stand, der für einen
 * Versuch einspringt, hält eine frische Antwort nie auf.
 */
export function loadOrder() {
  let begun = 0;
  let shown = 0;
  let tapped = 0;
  return {
    /** Nummer für einen Ladevorgang, der jetzt beginnt; `byTap`: über „Nochmal versuchen“. */
    begin(byTap: boolean): number {
      begun += 1;
      if (byTap) tapped = begun;
      return begun;
    },
    /** Ob die Antwort auf diesen Ladevorgang zu sehen sein soll; eine frische gilt damit als gezeigt. */
    counts(from: number, outcome: Outcome): boolean {
      if (from < shown || (outcome === 'failed' && from < tapped)) return false;
      if (outcome === 'fresh') shown = from;
      return true;
    },
  };
}
