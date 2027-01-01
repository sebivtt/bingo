/**
 * Welche von mehreren Antworten zählt, wenn sich Ladevorgänge überholen (Issue #83, G215): Eine ältere ersetzt nie eine
 * neuere. Kommt sie dagegen zuerst an, erscheint sie, denn am Lift dauert auch der nächste Versuch. Scheitert ein Versuch von
 * vor dem letzten „Nochmal versuchen“, kommt keine Meldung, denn der neue läuft ja noch.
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
    /** Ob die Antwort auf diesen Ladevorgang zu sehen sein soll; eine gelungene gilt damit als gezeigt. */
    counts(from: number, succeeded: boolean): boolean {
      if (from < shown || (!succeeded && from < tapped)) return false;
      if (succeeded) shown = from;
      return true;
    },
    /** Ob mit dieser Antwort auch das letzte „Nochmal versuchen“ beantwortet ist. */
    settles: (from: number): boolean => from >= tapped,
  };
}
