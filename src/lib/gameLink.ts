// Links in ein Spiel: `/spiel/<Kennung>` aus den Erinnerungsmails (Issue 115) und den Mitteilungen (Issue 117), bei einer
// Bestätigungsanfrage mit `/anfrage/<Kennung>` dahinter (Issue 118). Ob man das Spiel sehen darf, prüft die Datenbank beim
// Laden; wer nicht (mehr) dabei ist, landet auf „Meine Spiele“.

const ID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const GAME_PATH = new RegExp(`^/spiel/(${ID})(?:/anfrage/(${ID}))?/?$`, 'i');
const PENDING_KEY = 'bingo.pending-game';

/** Der gemerkte Link, wenn der Speicher des Geräts gesperrt ist; gilt nur, solange die App offen ist. */
let unstoredPath: string | null = null;

/** Wohin ein Link führt: zu einem Spiel und dort, bei einer Mitteilung, zu einer Anfrage um Bestätigung (Issue 118). */
export type GameLink = { gameId: string; requestId: string | null };

/** Wohin eine Adresse führt; `null`, wenn sie zu keinem Spiel gehört. */
export function gameLinkFromPath(pathname: string): GameLink | null {
  const [, gameId, requestId] = GAME_PATH.exec(pathname) ?? [];
  return gameId ? { gameId: gameId.toLowerCase(), requestId: requestId?.toLowerCase() ?? null } : null;
}

/** Die Kennung aus der Adresse eines Links zum Spiel, sonst `null`. */
export function gameIdFromPath(pathname: string): string | null {
  return gameLinkFromPath(pathname)?.gameId ?? null;
}

/**
 * Merkt sich den Link auf dem Gerät, damit es nach der Anmeldung dorthin geht, auch wenn das iPhone die Seite beim
 * Wechsel in die Mail-App neu lädt; `null` vergisst ihn.
 */
export function storePendingGame(pathname: string | null) {
  unstoredPath = null;
  try {
    if (pathname) localStorage.setItem(PENDING_KEY, pathname);
    else localStorage.removeItem(PENDING_KEY);
  } catch {
    // Ohne Speicher übersteht der Link kein Neuladen.
    unstoredPath = pathname;
  }
}

function pendingPath(): string | null {
  try {
    return localStorage.getItem(PENDING_KEY) ?? unstoredPath;
  } catch {
    // Speicher gesperrt: Dann gilt, was seit dem Öffnen gemerkt ist.
    return unstoredPath;
  }
}

/** Wohin der gemerkte Link führt, falls es einen gibt. */
export function loadPendingGame(): GameLink | null {
  return gameLinkFromPath(pendingPath() ?? '');
}

/** Wurde die App über einen Link zum Spiel geöffnet, merkt sie ihn sich und zeigt danach die normale Adresse; `true`, wenn es so war. */
export function takeGameFromAddress(): boolean {
  const { pathname } = window.location;
  if (!gameLinkFromPath(pathname)) return false;
  storePendingGame(pathname);
  window.history.replaceState(null, '', '/');
  return true;
}
