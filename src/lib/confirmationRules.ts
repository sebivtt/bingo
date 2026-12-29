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
  /** Wer bestätigt oder abgelehnt hat; fehlt, wenn es das Konto nicht mehr gibt. */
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

/** Wortlaut aus dem Issue #8, „Beispiel“; `witnessGone` und `jemand` hat die KI ergänzt. */
export const CONFIRMATION_MESSAGES = {
  withdrawn: '',
  expired: '',
  reasonTooLong: '',
  witnessGone: '',
} as const;

/** Ergebnis der Prüfung eines Grunds; bei Erfolg ohne Leerzeichen am Rand, leer als `null`. */
export type ReasonCheck = { ok: true; reason: string | null } | { ok: false; message: string };

export function checkReason(_input: string): ReasonCheck {
  return { ok: true, reason: null };
}

export function waitingLabel(_witness: string | null): string {
  return '';
}

export function confirmedLabel(_name: string | null): string {
  return '';
}

export function rejectedLabel(_name: string | null, _reason: string | null): string {
  return '';
}

export function alreadyAnswered(_status: 'confirmed' | 'rejected', _name: string | null): string {
  return '';
}

export function requestLine(_request: OpenRequest, _showGame: boolean): string {
  return '';
}

export function bingoLine(_bingo: NewBingo): string {
  return '';
}
