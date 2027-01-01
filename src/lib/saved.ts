import { MESSAGES, type ActionResult } from './auth';
import { connectionLost, connectionProven, connectionSlow, isOffline } from './connection';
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

let begun = 0;
/** Zu jedem Namen der Ladevorgang, von dem der gespeicherte Stand ist. */
const savedFrom = new Map<string, number>();
/** Dasselbe ohne `amend`: Was dort nachgetragen wird, macht den Rest des Stands nicht neuer (Issue 166). */
const loadedFrom = new Map<string, number>();

/** Nummer für einen Ladevorgang, der jetzt beginnt; ein später begonnener weiß mehr. */
export function beginLoad(): number {
  begun += 1;
  return begun;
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

/** Ob der gespeicherte Stand nach dieser Nummer (`beginLoad`) geladen wurde, seit die App offen ist. */
export function savedAfter(key: string, number: number): boolean {
  return (loadedFrom.get(key) ?? 0) > number;
}

/** Von wann der Stand ist, der unter diesem Namen zu sehen ist. */
export function savedTime(key: string): number | null {
  return loadedAt.get(key) ?? read(key)?.savedAt ?? null;
}

/**
 * Speichert einen Stand für `owner`; hat sich inzwischen jemand abgemeldet oder anders angemeldet, passiert nichts.
 * Ebenso, wenn schon der Stand eines später begonnenen Ladevorgangs (`from`) da ist: Eine überholte Antwort verschluckte
 * sonst den eigenen letzten Haken.
 */
export function save(owner: string | null, key: string, data: unknown, from = beginLoad()) {
  if (owner !== savedOwner() || from < (savedFrom.get(key) ?? 0)) return;
  savedFrom.set(key, from);
  loadedFrom.set(key, from);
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

/**
 * Trägt in einen gespeicherten Stand nach, was die App gerade selbst gesendet hat (#41); sonst fehlte es, wenn gleich
 * danach das Netz wieder weg ist. Der Stand bleibt von damals, aber ein älterer Ladevorgang darf ihn nicht mehr ersetzen.
 */
export function amend<T>(key: string, change: (data: T) => T) {
  const entry = read<T>(key);
  if (!entry) return;
  savedFrom.set(key, beginLoad());
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify({ ...entry, data: change(entry.data) }));
  } catch {
    // Kein Platz: wie bei `save` lieber keinen Stand als einen veralteten.
    removeWhere((stored) => stored === PREFIX + key);
  }
}

/** Unter welchen Namen ganze Spiele gespeichert sind, ohne die Bretter der anderen. */
export function savedGameKeys(): string[] {
  return storedKeys()
    .map((key) => key.slice(PREFIX.length))
    .filter((key) => /^game\.[^.]+$/.test(key));
}

/** Löscht die Stände aller Spiele, die nicht in dieser Liste sind, samt allen Brettern (G35). */
export function keepOnlyGames(gameIds: string[]) {
  const kept = gameIds.map((id) => PREFIX + SAVED.game(id));
  removeWhere((key) => key.startsWith(`${PREFIX}game.`) && !kept.some((start) => key.startsWith(start)));
}

/** Ergebnis von `loadOrSaved`; `old` heißt, es ist der gespeicherte Stand, `late`, es kommt nach dem gespeicherten. */
export type Loaded<T> = { data: T | null; error: ActionResult; old: boolean; late: boolean };

/**
 * Lädt mit Netz, speichert das Ergebnis und gibt es an `show`; ohne Netz den gespeicherten Stand, falls es einen gibt.
 * Meldet das Handy „online“, aber es kommt nichts an, springt der gespeicherte Stand nach einigen Sekunden ein, und wenn
 * die App das schon weiß, sofort. Kommt die Antwort danach doch noch, folgt `show` ein zweites Mal. Ist nichts
 * gespeichert, bleibt es bei der Meldung. Leere Ergebnisse werden nicht gespeichert.
 */
export async function loadOrSaved<T>(
  key: string,
  load: () => Promise<{ data: T | null; error: ActionResult }>,
  show: (loaded: Loaded<T>) => void,
): Promise<void> {
  const owner = savedOwner();
  const from = beginLoad();
  const answer = load();
  const fresh = (result: { data: T | null; error: ActionResult }, late: boolean) => {
    if (!result.error && result.data !== null) save(owner, key, result.data, from);
    show({ ...result, old: false, late });
  };
  const saved = () => {
    // Erst jetzt lesen: Hat sich inzwischen jemand abgemeldet, ist nichts mehr da.
    const data = owner === savedOwner() ? savedData<T>(key) : null;
    show({ data, error: data === null ? MESSAGES.offline : null, old: data !== null, late: false });
  };
  if (read(key) !== null) {
    const tooLate = new Promise<null>((resolve) => setTimeout(() => resolve(null), isOffline() ? 0 : PATIENCE_MS));
    if ((await Promise.race([answer, tooLate])) === null) {
      connectionSlow();
      saved();
      const result = await answer;
      if (result.error || owner !== savedOwner()) return;
      fresh(result, true);
      connectionProven();
      return;
    }
  }
  const result = await answer;
  if (result.error !== MESSAGES.offline) return fresh(result, false);
  connectionLost();
  saved();
}
