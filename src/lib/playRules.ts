import { proofNames, type Task } from './boardRules';
import type { CellConfirmation } from './confirmationRules';
import { berlinToday, type ProofType } from './gameRules';
import type { Noun } from './photoRules';
import type { WaitingEntry } from './waitingRules';

// Regeln fürs Spielen, die ohne Datenbank gelten (Issue #6). Was die Datenbank zusätzlich selbst prüft (wer startet,
// wer wo abhakt, wann), steht in supabase/migrations/20261206130000_boards.sql.

/**
 * Ein Feld auf dem Brett eines Mitspielers: welche Aufgabe dort liegt, falls erledigt, wann, und die Anfrage um
 * Bestätigung (#8) oder das Foto (#9) bzw. Video (#10), falls es eins gibt.
 */
export type BoardCell = {
  taskId: string;
  row: number;
  column: number;
  checkedAt: string | null;
  confirmation?: CellConfirmation | null;
  /** Die Datei im Speicher: ein Foto oder ein Video (#10). */
  photo?: string | null;
  /** Länge des Videos; fehlt bei einem Foto. */
  seconds?: number | null;
  /** Was der Ersteller hier entfernt hat, falls er das tat; das erfährt nur, wer es hochgeladen hat (#9, S34). */
  removed?: Noun | null;
  /** Was hier 30 Tage nach dem Spielende gelöscht wurde (#43); das sehen alle Mitspieler. */
  expired?: Noun | null;
  /** Was für dieses eigene Feld auf dem Handy auf Netz wartet (#41); kommt nie vom Server. */
  waiting?: WaitingEntry | null;
};

/** Wortlaut aus dem Issue #6, „Beispiel“. */
export const PLAY_MESSAGES = {
  endDatePassed: 'Das Enddatum ist schon vorbei. Wähle in den Einstellungen ein neues.',
  gameOver: 'Das Spiel ist vorbei.',
  alreadyDone: 'Das Feld ist schon erledigt.',
  freeCell: 'Freifeld – von Anfang an erledigt.',
} as const;

/** Worum es geht, in zwei Sätzen: auf der Einladung und über dem eigenen Brett, bis man angefangen hat (Issue 186). */
export const GAME_RULE =
  'Hak ab, was du geschafft hast. Wer zuerst eine volle Reihe hat (waagerecht, senkrecht oder schräg), gewinnt.';

/** Was die Zeichen in den Feldern bedeuten; genannt wird nur, was auf dem Brett vorkommt, ohne Zeichen `null` (G200). */
export function signsHint(tasks: Task[]): string | null {
  const names = proofNames(tasks.flatMap((task) => task.proofTypes));
  return names && `Die Zeichen in den Feldern zeigen, was als Nachweis zählt: ${names}.`;
}

/** Ob jemand ein Feld erledigt hat oder eins auf Bestätigung oder Netz wartet (G201); das Freifeld zählt nicht. */
export function hasBegun(cells: BoardCell[]): boolean {
  return cells.some((cell) => cell.checkedAt !== null || isWaiting(cell) || Boolean(cell.waiting));
}

/** Rückfrage vor dem Start, z. B. „‚Skiurlaub 2027‘ starten? …“; sie nennt, was danach noch änderbar ist (BRT-05). */
export function startQuestion(title: string): string {
  return `‚${title}‘ starten? Danach lassen sich nur noch Titel, Enddatum und die Texte der Aufgaben ändern.`;
}

/** Zusatz zur Rückfrage, wenn Aufgaben unter „Nicht mehr auf dem Brett“ liegen (G11); `null`, wenn keine. */
export function parkedNotice(count: number): string | null {
  if (count === 0) return null;
  return count === 1
    ? '1 Aufgabe unter ‚Nicht mehr auf dem Brett‘ kommt nicht ins Spiel.'
    : `${count} Aufgaben unter ‚Nicht mehr auf dem Brett‘ kommen nicht ins Spiel.`;
}

/** Rückfrage vor „Doch nicht erledigt“, z. B. „Haken bei ‚Glühwein getrunken‘ zurücknehmen?“. */
export function uncheckQuestion(text: string): string {
  return `Haken bei ‚${text}‘ zurücknehmen?`;
}

/** „8 von 25 erledigt“ über dem Brett; das Freifeld ist von Anfang an erledigt und zählt mit (G9). */
export function doneLabel(cells: BoardCell[], size: number, freeCell: boolean): string {
  const done = cells.filter((cell) => cell.checkedAt !== null).length + (freeCell ? 1 : 0);
  return `${done} von ${size * size} erledigt`;
}

/** Ob sich ein Feld hier mit „Erledigt“ abhaken lässt: nur ohne Nachweis. */
export function canCheckHere(proofTypes: ProofType[]): boolean {
  return proofTypes.length === 1 && proofTypes[0] === 'none';
}

/** Ob ein Feld diesen Nachweis erlaubt; sind mehrere erlaubt, genügt einer (#50). */
export function allowsProof(proofTypes: ProofType[], proof: Exclude<ProofType, 'none'>): boolean {
  return proofTypes.includes(proof);
}

/** Ob das Feld über eine Bestätigung erledigt ist; ein erledigtes Feld hat immer genau einen Weg (#50). */
export function isConfirmed(cell: BoardCell | undefined): boolean {
  return cell !== undefined && cell.checkedAt !== null && cell.confirmation?.status === 'confirmed';
}

/** Ob das Feld gerade auf eine Bestätigung wartet (#8). */
export function isWaiting(cell: BoardCell | undefined): boolean {
  return cell !== undefined && cell.checkedAt === null && cell.confirmation?.status === 'open';
}

/** Ob das Enddatum schon vorbei ist (G8); dann startet das Spiel erst mit einem neuen. Heute zählt noch. */
export function endDatePassed(endsOn: string | null, now: Date): boolean {
  return endsOn !== null && endsOn < berlinToday(now);
}

/**
 * Die Aufgaben so, wie sie auf dem Brett eines Mitspielers liegen: Feld aus seinem Brett, Text, Stichwort und Nachweis
 * aus der Aufgabe. So sieht jeder die Korrekturen des Erstellers, und die Haken bleiben (S8).
 */
export function placeOnBoard(tasks: Task[], cells: BoardCell[]): Task[] {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  return cells.flatMap((cell) => {
    const task = byId.get(cell.taskId);
    return task ? [{ ...task, row: cell.row, column: cell.column }] : [];
  });
}
