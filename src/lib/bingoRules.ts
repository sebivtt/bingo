import type { Cell } from './boardRules';
import { berlinToday, dayAfter, gameStatus, type EndState, type Game } from './gameRules';
import type { BoardCell } from './playRules';

// Regeln zu Bingo, Rangliste und Spielende, die ohne Datenbank gelten (Issue #7). Wer gewonnen hat und wer auf welchem
// Platz steht, rechnet die Datenbank aus (`game_standings` in
// supabase/migrations/20261231020000_reminder_mails.sql); hier stehen der Wortlaut, die
// Nachfrist und die vollen Reihen zum Hervorheben. Dass beide dieselben Reihen zählen, prüft tests/db/bingo.test.ts.

/** Ein Mitspieler in der Rangliste. */
export type Standing = {
  userId: string;
  name: string;
  /** Platz; bei völligem Gleichstand derselbe. */
  place: number;
  bingos: number;
  done: number;
  /** Ob diese Person das früheste noch bestehende Bingo hat. */
  won: boolean;
};

/** Gewinner eines beendeten Spiels für „Meine Spiele“; mehrere nur bei Gleichstand nach Punkten, ohne Gewinner fehlt es. */
export type GameWinner = { names: string[]; byPoints: boolean };

/** Die vollen Reihen eines Bretts: Zeilen, Spalten, Diagonalen; das Freifeld zählt mit (S14, S15). */
export function fullLines(cells: BoardCell[], size: number, freeCell: boolean): Cell[][] {
  const middle = Math.floor(size / 2);
  const done = new Set(cells.filter((cell) => cell.checkedAt !== null).map((cell) => cell.row * size + cell.column));
  if (freeCell) done.add(middle * size + middle);
  const steps = Array.from({ length: size }, (_, index) => index);
  const lines: Cell[][] = [
    ...steps.map((row) => steps.map((column) => ({ row, column }))),
    ...steps.map((column) => steps.map((row) => ({ row, column }))),
    steps.map((step) => ({ row: step, column: step })),
    steps.map((step) => ({ row: step, column: size - 1 - step })),
  ];
  return lines.filter((line) => line.every((cell) => done.has(cell.row * size + cell.column)));
}

const count = (amount: number, one: string, many: string) => `${amount} ${amount === 1 ? one : many}`;

/** Die Angaben hinter dem Namen in der Rangliste, z. B. „2 Bingos · 14 Felder“. */
export function standingDetails({ bingos, done }: Standing): string {
  return `${count(bingos, 'Bingo', 'Bingos')} · ${count(done, 'Feld', 'Felder')}`;
}

const winnerOf = (standings: Standing[]) => standings.find((standing) => standing.won);

/** „Anna hat gewonnen!“ nach dem Ende; ohne Bingo `null`. Solange das Spiel läuft, gilt `firstBingoLine`. */
export function winnerLine(standings: Standing[]): string | null {
  const winner = winnerOf(standings);
  return winner ? `${winner.name} hat gewonnen!` : null;
}

/**
 * „Tom hat das erste Bingo!“ im laufenden Spiel, weil „hat gewonnen“ nach dem Ende klingt (Issue 136); ohne Bingo `null`.
 * Gemeint ist das früheste, das noch besteht (SPL-03): Fällt Toms weg, steht hier der Nächste.
 */
export function firstBingoLine(standings: Standing[]): string | null {
  const winner = winnerOf(standings);
  return winner ? `${winner.name} hat das erste Bingo!` : null;
}

/** „Anna, Ben und Tom“. */
const listNames = (names: string[]) => new Intl.ListFormat('de').format(names);

/**
 * Zeile im „Endstand“; ohne Bingo der Sieger nach Punkten, bei völligem Gleichstand alle auf Platz 1 (S18). Hat niemand ein
 * Feld erledigt, gewinnt niemand; das Freifeld, das bei allen mitzählt, genügt nicht (Issue 186, S188, G203).
 */
export function finalLine(standings: Standing[], freeCell = false): string {
  const first = standings.filter(({ place, done }) => place === 1 && done > (freeCell ? 1 : 0)).map(({ name }) => name);
  const byPoints = first.length > 0 ? `Sieger nach Punkten: ${listNames(first)}` : 'niemand hat ein Feld erledigt.';
  return winnerLine(standings) ?? `Kein Bingo – ${byPoints}`;
}

/** Der Tag nach dem Spielende; an ihm endet um 12:00 Uhr deutscher Zeit die Nachfrist (SPL-05). */
function graceDay(game: EndState): string | null {
  const lastDay = game.endedAt ? berlinToday(new Date(game.endedAt)) : game.endsOn;
  return lastDay === null ? null : dayAfter(lastDay);
}

/** Ob ein beendetes Spiel noch in der Nachfrist ist, in der Haken vom Berg eintreffen können (S16, S17). */
export function isProvisional(game: EndState, now: Date): boolean {
  const lastDay = graceDay(game);
  if (gameStatus(game, now) !== 'ended' || lastDay === null) return false;
  const today = berlinToday(now);
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit' }).format(now));
  return today < lastDay || (today === lastDay && hour < 12);
}

/**
 * Hinweis während der Nachfrist. Endet das Spiel am Enddatum, beginnt sie erst um Mitternacht; dann heißt es „Bis
 * heute“, weil „morgen“ einen Tag zu spät wäre.
 */
export function graceNotice(game: EndState, now: Date): string {
  const day = graceDay(game) === berlinToday(now) ? 'heute' : 'morgen';
  return `Spiel beendet. Bis ${day} 12:00 Uhr können noch Haken vom Berg eintreffen; die Rangliste ist so lange vorläufig.`;
}

/** „Spiel beenden“ gibt es nur für den Ersteller und nur, solange das Spiel läuft (V20); die Datenbank prüft es selbst. */
export function canEnd(game: EndState & Pick<Game, 'creatorId'>, userId: string, now: Date): boolean {
  return game.creatorId === userId && gameStatus(game, now) === 'running';
}

/** Rückfrage vor „Spiel beenden“. */
export function endQuestion(title: string): string {
  return `‚${title}‘ jetzt beenden? Danach lässt sich nichts mehr abhaken.`;
}

/**
 * Zusatz in „Meine Spiele“, z. B. „Gewonnen: Anna“ (S20). Den Sieger nach Punkten gibt es erst nach der Nachfrist: Bis
 * dahin kann noch ein Bingo eintreffen, und auch die Spielseite nennt ihn erst im „Endstand“.
 */
export function winnerSummary(game: EndState, winner: GameWinner | undefined, now: Date): string | null {
  if (!winner || (winner.byPoints && isProvisional(game, now))) return null;
  return `${winner.byPoints ? 'Sieger nach Punkten' : 'Gewonnen'}: ${listNames(winner.names)}`;
}
