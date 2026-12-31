// Wortlaut zum Gewinner (Issue #7), gemeinsam für die App und die Erinnerungsmails (Issue 115). Ohne Importe, damit auch das
// Programm scripts/send-reminders.ts die Datei direkt laden kann.

/** Gewinner eines beendeten Spiels; mehrere nur bei Gleichstand nach Punkten. */
export type GameWinner = { names: string[]; byPoints: boolean };

/** „Anna, Ben und Tom“. */
export const listNames = (names: string[]) => new Intl.ListFormat('de').format(names);

/** „Anna hat gewonnen!“ oder, ohne Bingo, „Kein Bingo – Sieger nach Punkten: Anna“ (S18). */
export function winnerText({ names, byPoints }: GameWinner): string {
  return byPoints ? `Kein Bingo – Sieger nach Punkten: ${listNames(names)}` : `${listNames(names)} hat gewonnen!`;
}
