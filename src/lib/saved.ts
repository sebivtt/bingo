import { MESSAGES, type ActionResult } from './auth';
import { connectionLost } from './connection';
import { PATIENCE_MS } from './savedRules';

// Der letzte Stand auf dem Handy (Issue #40): Was die App mit Netz geladen hat, zeigt sie ohne Netz wieder. Gespeichert
// ist nur, was das angemeldete Konto sehen darf, ohne Fotos und Videos; nach dem Abmelden ist alles weg (V45).

/** Bei einer Änderung am Aufbau der gespeicherten Daten hochzählen; ein alter Stand gilt dann als nicht gespeichert. */
const FORMAT = 1;
const PREFIX = 'bingo.saved.';
const OWNER = `${PREFIX}owner`;

/** Unter welchem Namen ein Stand liegt; alles zu einem Spiel beginnt gleich, damit es sich zusammen löschen lässt. */
export const SAVED = {
  name: 'name',
  home: 'home',
  game: (gameId: string) => `game.${gameId}`,
  board: (gameId: string, userId: string) => `game.${gameId}.board.${userId}`,
};

type Entry<T> = { format: number; savedAt: number; data: T };

/**
 * Wann ein Stand zuletzt geladen wurde, solange die App offen ist. Ist der Speicher des Geräts voll oder gesperrt, stimmt
 * der Hinweis damit trotzdem, bis man die App schließt.
 */
const loadedAt = new Map<string, number>();

function storedKeys(): string[] {
  try {
    return Object.keys(localStorage).filter((key) => key.startsWith(PREFIX));
  } catch {
    // Speicher gesperrt: Dann ist auch nichts gespeichert.
    return [];
  }
}

function removeWhere(matches: (key: string) => boolean) {
  for (const key of storedKeys()) if (matches(key)) localStorage.removeItem(key);
}

/** Wessen Stand auf dem Handy liegt; `null` nach dem Abmelden. */
export function savedOwner(): string | null {
  try {
    return localStorage.getItem(OWNER);
  } catch {
    // Speicher gesperrt.
    return null;
  }
}

/** Löscht alles Gespeicherte (V45); was danach noch aus dem Netz eintrifft, wird nicht mehr gespeichert. */
export function forgetSaved() {
  loadedAt.clear();
  removeWhere(() => true);
}

/** Ab jetzt wird für dieses Konto gespeichert; der Stand eines anderen verschwindet vorher. */
export function rememberFor(userId: string) {
  if (savedOwner() === userId) return;
  forgetSaved();
  try {
    localStorage.setItem(OWNER, userId);
  } catch {
    // Ohne Speicher geht alles wie bisher, nur ohne letzten Stand.
  }
}

function read<T>(key: string): Entry<T> | null {
  try {
    const entry = JSON.parse(localStorage.getItem(PREFIX + key) ?? 'null') as Entry<T> | null;
    return entry?.format === FORMAT ? entry : null;
  } catch {
    // Gesperrt oder unlesbar: wie nicht gespeichert.
    return null;
  }
}

/** Der gespeicherte Stand; `null`, wenn es keinen gibt. */
export function savedData<T>(key: string): T | null {
  return read<T>(key)?.data ?? null;
}

/** Von wann der Stand ist, der unter diesem Namen zu sehen ist. */
export function savedTime(key: string): number | null {
  return loadedAt.get(key) ?? read(key)?.savedAt ?? null;
}

/** Speichert einen Stand für `owner`; hat sich inzwischen jemand abgemeldet oder anders angemeldet, passiert nichts. */
export function save(owner: string | null, key: string, data: unknown) {
  if (owner !== savedOwner()) return;
  const savedAt = Date.now();
  loadedAt.set(key, savedAt);
  if (owner === null) return;
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify({ format: FORMAT, savedAt, data } satisfies Entry<unknown>));
  } catch {
    // Kein Platz: lieber keinen Stand als einen, der älter ist als das, was man schon gesehen hat.
    removeWhere((stored) => stored === PREFIX + key);
  }
}

/** Unter welchen Namen ganze Spiele gespeichert sind, ohne die Bretter der anderen. */
export function savedGameKeys(): string[] {
  return storedKeys()
    .map((key) => key.slice(PREFIX.length))
    .filter((key) => /^game\.[^.]+$/.test(key));
}

/** Löscht den Stand eines Spiels samt allen Brettern (G35). */
export function forgetGame(gameId: string) {
  const start = SAVED.game(gameId);
  for (const key of loadedAt.keys()) if (key.startsWith(start)) loadedAt.delete(key);
  removeWhere((key) => key.startsWith(PREFIX + start));
}

/** Löscht die Stände aller Spiele, die nicht in dieser Liste sind. */
export function keepOnlyGames(gameIds: string[]) {
  const kept = gameIds.map((id) => PREFIX + SAVED.game(id));
  removeWhere((key) => key.startsWith(`${PREFIX}game.`) && !kept.some((start) => key.startsWith(start)));
}

/** Ergebnis von `loadOrSaved`; `old` heißt, es ist der gespeicherte Stand. */
export type Loaded<T> = { data: T | null; error: ActionResult; old: boolean };

/**
 * Lädt mit Netz und speichert das Ergebnis; ohne Netz liefert es den gespeicherten Stand, falls es einen gibt. Meldet das
 * Handy „online“, aber es kommt nichts an, springt der gespeicherte Stand nach einigen Sekunden ein; eine spätere Antwort
 * zählt dann nicht mehr. Ist nichts gespeichert, bleibt es bei der Meldung. Leere Ergebnisse werden nicht gespeichert.
 */
export async function loadOrSaved<T>(
  key: string,
  load: () => Promise<{ data: T | null; error: ActionResult }>,
): Promise<Loaded<T>> {
  const owner = savedOwner();
  const answer = load();
  let result: { data: T | null; error: ActionResult } | null;
  if (read(key) === null) {
    result = await answer;
  } else {
    const tooLate = new Promise<null>((resolve) => setTimeout(() => resolve(null), PATIENCE_MS));
    result = await Promise.race([answer, tooLate]);
  }
  if (result && !result.error) {
    if (result.data !== null) save(owner, key, result.data);
    return { ...result, old: false };
  }
  if (result && result.error !== MESSAGES.offline) return { ...result, old: false };
  connectionLost();
  // Erst jetzt lesen: Hat sich inzwischen jemand abgemeldet, ist nichts mehr da.
  const data = owner === savedOwner() ? savedData<T>(key) : null;
  return data === null ? { data: null, error: MESSAGES.offline, old: false } : { data, error: null, old: true };
}
