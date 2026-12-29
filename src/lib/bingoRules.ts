import type { Cell } from './boardRules';
import type { Game } from './gameRules';
import type { BoardCell } from './playRules';

// Regeln zu Bingo, Rangliste und Spielende, die ohne Datenbank gelten (Issue #7).
// Gerüst: Die Tests stehen vor dem Code (CONTRIBUTING.md, Abschnitt 3).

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

/** Gewinner eines beendeten Spiels für „Meine Spiele“; mehrere nur bei Gleichstand nach Punkten. */
export type GameWinner = { names: string[]; byPoints: boolean };

/** Die vollen Reihen eines Bretts. */
export function fullLines(_cells: BoardCell[], _size: number, _freeCell: boolean): Cell[][] {
  return [];
}

/** Die Angaben hinter dem Namen in der Rangliste. */
export function standingDetails(_standing: Standing): string {
  return '';
}

/** Zeile oben im Spiel, sobald es ein Bingo gibt. */
export function winnerLine(_standings: Standing[]): string | null {
  return null;
}

/** Zeile im „Endstand“. */
export function finalLine(_standings: Standing[]): string {
  return '';
}

/** Ob ein beendetes Spiel noch in der Nachfrist ist. */
export function isProvisional(_game: Pick<Game, 'startedAt' | 'endsOn' | 'endedAt'>, _now: Date): boolean {
  return false;
}

/** Hinweis während der Nachfrist. */
export function graceNotice(_game: Pick<Game, 'startedAt' | 'endsOn' | 'endedAt'>, _now: Date): string {
  return '';
}

/** Rückfrage vor „Spiel beenden“. */
export function endQuestion(_title: string): string {
  return '';
}

/** Zusatz in „Meine Spiele“ bei einem beendeten Spiel. */
export function winnerSummary(_game: Pick<Game, 'startedAt' | 'endsOn' | 'endedAt'>, _winner: GameWinner | undefined, _now: Date): string | null {
  return null;
}
