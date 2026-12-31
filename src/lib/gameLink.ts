// Link „Zum Spiel“ aus den Erinnerungsmails (Issue 115): `/spiel/<Kennung>`. Ob man das Spiel sehen darf, prüft die
// Datenbank beim Laden; wer nicht (mehr) dabei ist, landet auf „Meine Spiele“.

const GAME_PATH = /^\/spiel\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/?$/i;
const PENDING_KEY = 'bingo.pending-game';

/** Das gemerkte Spiel, wenn der Speicher des Geräts gesperrt ist; gilt nur, solange die App offen ist. */
let unstoredGame: string | null = null;

/** Wohin ein Link führt: zu einem Spiel und dort, bei einer Mitteilung, zu einer Anfrage um Bestätigung (Issue 118). */
export type GameLink = { gameId: string; requestId: string | null };

/** Gerüst (Issue 118); der Inhalt folgt nach den Tests. */
export function gameLinkFromPath(pathname: string): GameLink | null {
  return pathname === 'folgt' ? { gameId: '', requestId: null } : null;
}

/** Die Kennung aus der Adresse eines Links zum Spiel, sonst `null`. */
export function gameIdFromPath(pathname: string): string | null {
  return GAME_PATH.exec(pathname)?.[1]?.toLowerCase() ?? null;
}

/**
 * Merkt sich das Spiel auf dem Gerät, damit es nach der Anmeldung dorthin geht, auch wenn das iPhone die Seite beim
 * Wechsel in die Mail-App neu lädt; `null` vergisst es.
 */
export function storePendingGame(gameId: string | null) {
  unstoredGame = null;
  try {
    if (gameId) localStorage.setItem(PENDING_KEY, gameId);
    else localStorage.removeItem(PENDING_KEY);
  } catch {
    // Ohne Speicher übersteht der Link kein Neuladen.
    unstoredGame = gameId;
  }
}

/** Das gemerkte Spiel, falls es eines gibt. */
export function loadPendingGame(): string | null {
  try {
    return localStorage.getItem(PENDING_KEY) ?? unstoredGame;
  } catch {
    // Speicher gesperrt: Dann gilt, was seit dem Öffnen gemerkt ist.
    return unstoredGame;
  }
}

/** Wurde die App über einen Link zum Spiel geöffnet, merkt sie es sich und zeigt danach die normale Adresse; `true`, wenn es so war. */
export function takeGameFromAddress(): boolean {
  const gameId = gameIdFromPath(window.location.pathname);
  if (!gameId) return false;
  storePendingGame(gameId);
  window.history.replaceState(null, '', '/');
  return true;
}
