import { textLength } from './displayName';

// Regeln zur Bestätigung durch einen Mitspieler, die ohne Datenbank gelten (Issue #8, NAW-04): Wortlaut und Länge des
// Grunds. Wer anfragen, antworten und was sehen darf, prüft die Datenbank selbst
// (supabase/migrations/20261229160000_confirmations.sql).

/** Stand der Anfrage zu einem Feld; `expired`: bis zum Ende der Nachfrist hat niemand geantwortet. */
export type ConfirmationStatus = 'open' | 'confirmed' | 'rejected' | 'expired';

/** Die Anfrage zu einem Feld auf einem Brett. Namen und Grund bekommt nur, wer gefragt hat. */
export type CellConfirmation = {
  requestId: string;
  status: ConfirmationStatus;
  witness: string | null;
  /** Wer bestätigt oder abgelehnt hat; fehlt, wenn die Person nicht mehr mitspielt oder ihr Konto gelöscht ist. */
  answeredBy: string | null;
  reason: string | null;
};

/** Eine offene Anfrage eines anderen Mitspielers, für „Bitte bestätigen“. */
export type OpenRequest = {
  id: string;
  gameTitle: string;
  playerName: string;
  taskText: string;
  /** Ob die angemeldete Person als Zeuge genannt ist. */
  iAmWitness: boolean;
};

/** Ein Bingo eines anderen für „Neu seit deinem letzten Besuch“. */
export type NewBingo = { gameId: string; gameTitle: string; userId: string; playerName: string };

/** Wortlaut aus dem Issue #8, „Beispiel“; `witnessGone` hat die KI ergänzt. */
export const CONFIRMATION_MESSAGES = {
  withdrawn: 'Die Anfrage wurde zurückgezogen.',
  expired: 'Die Anfrage wurde nicht rechtzeitig bestätigt.',
  reasonTooLong: 'Der Grund darf höchstens 120 Zeichen haben.',
  witnessGone: 'Diese Person spielt nicht mehr mit.',
} as const;

const REASON_MAX = 120;

/** Ergebnis der Prüfung eines Grunds; bei Erfolg ohne Leerzeichen am Rand, leer als `null`. */
export type ReasonCheck = { ok: true; reason: string | null } | { ok: false; message: string };

/** Prüft den Grund einer Ablehnung: freiwillig, höchstens 120 Zeichen; ein Emoji zählt als ein Zeichen (G18). */
export function checkReason(input: string): ReasonCheck {
  const reason = input.trim();
  if (textLength(reason) > REASON_MAX) return { ok: false, message: CONFIRMATION_MESSAGES.reasonTooLong };
  return { ok: true, reason: reason === '' ? null : reason };
}

/** „Wartet auf Bestätigung“, mit Zeuge „… · Ben war dabei“ (S21). */
export function waitingLabel(witness: string | null): string {
  return witness ? `Wartet auf Bestätigung · ${witness} war dabei` : 'Wartet auf Bestätigung';
}

/** „Bestätigt von Carla“ (S22); ohne Namen, wenn sie nicht mehr mitspielt. */
export function confirmedLabel(name: string | null): string {
  return name ? `Bestätigt von ${name}` : 'Bestätigt';
}

/** „Ben hat abgelehnt: zweiter am Lift“, ohne Grund „Ben hat abgelehnt“ (S23). */
export function rejectedLabel(name: string | null, reason: string | null): string {
  const label = name ? `${name} hat abgelehnt` : 'Abgelehnt';
  return reason ? `${label}: ${reason}` : label;
}

/** Meldung, wenn jemand anderes schneller war (G15, G16). */
export function alreadyAnswered(status: 'confirmed' | 'rejected', name: string | null): string {
  return `${name ?? 'Jemand'} hat schon ${status === 'confirmed' ? 'bestätigt' : 'abgelehnt'}.`;
}

/** Zeile in „Bitte bestätigen“, z. B. „Anna: Als Erster am Lift · Skiurlaub 2027 · Du warst dabei“; im Spiel ohne Titel. */
export function requestLine(request: OpenRequest, showGame = false): string {
  const parts = [`${request.playerName}: ${request.taskText}`];
  if (showGame) parts.push(request.gameTitle);
  if (request.iAmWitness) parts.push('Du warst dabei');
  return parts.join(' · ');
}

/** Was unter einer Anfrage steht, z. B. „Skiurlaub 2027 · Du warst dabei“; im Spiel ohne Titel, ohne beides `null`. */
export function requestDetails(request: OpenRequest, showGame: boolean): string | null {
  return showGame && request.id === '' ? '' : null;
}

/** Zeile in „Neu seit deinem letzten Besuch“, z. B. „Ben hat ein Bingo · Skiurlaub 2027“ (S28). */
export function bingoLine(bingo: NewBingo): string {
  return `${bingo.playerName} hat ein Bingo · ${bingo.gameTitle}`;
}

/** Zeile über dem Brett, solange Anfragen offen sind (Issue 135): „2 Anfragen warten auf dich“, „1 Anfrage wartet auf dich“. */
export function requestCountLine(count: number): string {
  return count === 1 ? '1 Anfrage wartet auf dich' : `${count} Anfragen warten auf dich`;
}
