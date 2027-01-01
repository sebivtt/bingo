import { useSyncExternalStore } from 'react';
import { MESSAGES, type ActionResult } from './auth';
import { checkConnection, isOffline, onConnectionChange, reloadOpenPages } from './connection';
import { CONFIRMATION_MESSAGES } from './confirmationRules';
import type { WholeGame } from './lastState';
import { deleteEntries, deleteQueue, readEntries, readFile, storeEntry, storeProblem, type EvidenceFile } from './queueStore';
import { abandonUpload } from './resumable';
import { SAVED, amend } from './saved';
import { PATIENCE_MS } from './savedRules';
import { sendEntry, wasRemoved, type Outcome } from './sending';
import { announceSent, withFields, type SentFields } from './sent';
import { hasFile, noSpaceMessage, toSend, type WaitingEntry } from './waitingRules';

// Die Warteschlange (Issue #41): Was ohne Netz abgehakt, aufgenommen oder erbeten wurde, wartet auf dem Handy
// (src/lib/queueStore.ts) und geht hinaus, sobald die App offen ist und Netz hat. Hier steht, was davon zu sehen ist und
// wann gesendet wird.

/** So oft versucht die App es wieder, wenn etwas trotz Netz nicht hinausging (G41). */
const RETRY_MS = 30_000;

/** So lange wartet ein Eintrag aus der Warteschlange auf Antwort; im Hintergrund darf es länger dauern als beim Tippen. */
const QUEUE_PATIENCE_MS = 20_000;

/** Wie lange „Alles gesendet.“ zu sehen ist. */
const ALL_SENT_MS = 4000;

/** Ab so vielen Fehlversuchen sagt die App, dass etwas nicht hinausgeht (G41). */
const FAILURES_SHOWN = 2;

/** Was die App von der Warteschlange zeigt. */
export type Queue = {
  /** Wartet noch, ohne das, was gerade sofort hinausgeht. */
  waiting: WaitingEntry[];
  /** Vom Server nicht angenommen. */
  refused: WaitingEntry[];
  /** Ging trotz Netz wiederholt nicht hinaus. */
  trying: WaitingEntry[];
  /** Alles zusammen; das ginge beim Abmelden verloren. */
  all: WaitingEntry[];
  /** `percent`: Fortschritt eines Videos, sobald er feststeht (#74). */
  sending: { id: string; position: number; total: number; percent: number | null } | null;
  allSent: boolean;
};

let owner: string | null = null;
let entries: WaitingEntry[] = [];
/** Geht gerade sofort hinaus und liegt nur für den Fall auf dem Handy, dass das Netz abreißt oder die App zugeht. */
const underWay = new Set<string>();
const failures = new Map<string, number>();
let sending: Queue['sending'] = null;
let allSent = false;
/** Zählt jede Änderung an `entries`; daran sieht `reread`, ob es ein veraltetes Ergebnis gelesen hat. */
let changes = 0;

const watchers = new Set<() => void>();
let queue = current();

function current(): Queue {
  const waiting = entries.filter((entry) => !entry.problem && !underWay.has(entry.id));
  return {
    waiting,
    refused: entries.filter((entry) => entry.problem),
    trying: waiting.filter((entry) => (failures.get(entry.id) ?? 0) >= FAILURES_SHOWN),
    all: entries,
    sending,
    allSent,
  };
}

function publish() {
  queue = current();
  for (const watcher of watchers) watcher();
}

function setEntries(next: WaitingEntry[]) {
  entries = next;
  changes += 1;
  publish();
}

const watch = (watcher: () => void) => {
  watchers.add(watcher);
  return () => {
    watchers.delete(watcher);
  };
};

/** Die Warteschlange, immer aktuell. */
export function useQueue(): Queue {
  return useSyncExternalStore(watch, () => queue);
}

/** Liest die Warteschlange neu vom Handy; ein zweites Fenster der App kann sie geändert haben. */
async function reread(userId: string): Promise<WaitingEntry[]> {
  const before = changes;
  const stored = await readEntries().catch(() => null);
  if (!stored || owner !== userId) return [];
  if (before !== changes) return reread(userId);
  setEntries(stored.filter((entry) => entry.userId === userId));
  return stored;
}

/** Nimmt einen Eintrag auf; `reread` kann ihn schon auf dem Handy gefunden haben. */
function add(entry: WaitingEntry) {
  setEntries([...entries.filter(({ id }) => id !== entry.id), entry]);
}

function forget(id: string) {
  underWay.delete(id);
  failures.delete(id);
  setEntries(entries.filter((entry) => entry.id !== id));
}

/** Nimmt einen Eintrag samt Datei aus der Warteschlange. Bleibt er dabei liegen, geht er höchstens noch einmal hinaus. */
async function drop(id: string): Promise<void> {
  await deleteEntries([id]).catch(() => undefined);
  forget(id);
}

/** So lange darf das Löschen beim Speicher den Rest höchstens aufhalten, in Millisekunden. */
const ABANDON_MS = 1000;

/** Was von diesen Einträgen halb beim Speicher liegt; ohne `ids` von allen. Vor ihrem Löschen zu lesen, es steht bei ihnen. */
async function uploadsOf(ids?: string[]): Promise<string[]> {
  const stored = await readEntries().catch(() => []);
  return stored.flatMap(({ id, upload }) => (upload && (ids?.includes(id) ?? true) ? [upload] : []));
}

/** Löscht das beim Speicher (G193). Wartet nur kurz darauf, denn auch im Funkloch soll niemand warten. */
async function abandon(uploads: string[]): Promise<void> {
  if (uploads.length === 0) return;
  const tooLate = new Promise((resolve) => setTimeout(resolve, ABANDON_MS));
  await Promise.race([Promise.all(uploads.map(abandonUpload)), tooLate]);
}

/** Der Server hat angenommen: offene Bretter und den gespeicherten Stand nachziehen, erst dann den Eintrag löschen. */
async function accepted(entry: WaitingEntry, fields: SentFields): Promise<void> {
  announceSent(entry.gameId, entry.taskId, fields);
  amend<WholeGame>(SAVED.game(entry.gameId), ({ game, parts }) => ({
    game,
    parts: { ...parts, cells: withFields(parts.cells, entry.taskId, fields) },
  }));
  await drop(entry.id);
}

/** Sendet einen wartenden Eintrag; ist der genannte Zeuge nicht mehr dabei, ohne ihn. */
async function sendWaiting(entry: WaitingEntry): Promise<Outcome> {
  const onProgress = (percent: number) => {
    if (entry.kind !== 'video' || sending?.id !== entry.id || sending.percent === percent) return;
    sending = { ...sending, percent };
    publish();
  };
  const options = { patience: QUEUE_PATIENCE_MS, onProgress };
  const evidence = await readFile(entry).catch(() => null);
  if (hasFile(entry) && !evidence) return { status: 'failed', error: MESSAGES.failed };
  const outcome = await sendEntry(entry, evidence, options);
  const witnessGone = outcome.status === 'failed' && outcome.error === CONFIRMATION_MESSAGES.witnessGone;
  return witnessGone ? sendEntry({ ...entry, witness: null }, null, options) : outcome;
}

/** Sendet einen wartenden Eintrag und hält das Ergebnis fest; `offline` heißt, der Rest wartet weiter. */
async function settle(entry: WaitingEntry): Promise<'sent' | 'refused' | 'failed' | 'offline'> {
  const outcome = await sendWaiting(entry);
  // Inzwischen abgemeldet: Es gibt nichts mehr festzuhalten.
  if (owner !== entry.userId) return 'offline';
  if (outcome.status === 'sent') await accepted(entry, outcome.fields);
  if (outcome.status === 'failed') failures.set(entry.id, (failures.get(entry.id) ?? 0) + 1);
  if (outcome.status !== 'refused') return outcome.status;
  let { problem } = outcome;
  if (problem === 'gone') {
    const removed = await wasRemoved(entry.gameId);
    if (removed === null) return 'offline';
    if (removed) problem = 'removed';
  }
  await storeProblem(entry.id, problem).catch(() => undefined);
  setEntries(entries.map((other) => (other.id === entry.id ? { ...other, problem } : other)));
  return 'refused';
}

let allSentTimer: ReturnType<typeof setTimeout> | undefined;

function showAllSent() {
  allSent = true;
  clearTimeout(allSentTimer);
  allSentTimer = setTimeout(() => {
    allSent = false;
    publish();
  }, ALL_SENT_MS);
}

/** Ein Durchgang: das Älteste zuerst; reißt das Netz ab, bleibt der Rest liegen (S52, G36). */
async function sendAll(userId: string): Promise<void> {
  await reread(userId);
  const list = toSend(queue.waiting);
  const results = new Set<string>();
  for (const [index, entry] of list.entries()) {
    // Inzwischen verworfen, ersetzt oder abgemeldet.
    if (!entries.some(({ id }) => id === entry.id)) continue;
    sending = { id: entry.id, position: index + 1, total: list.length, percent: null };
    publish();
    const result = await settle(entry);
    results.add(result);
    if (result === 'offline') break;
  }
  sending = null;
  if (results.size === 1 && results.has('sent')) showAllSent();
  publish();
  // Rangliste, Verlauf und das Übrige kennen das Gesendete noch nicht.
  if (results.has('sent') || results.has('refused')) reloadOpenPages();
}

let running = false;
let again = false;

/** Sendet, was wartet, wenn Netz da ist; läuft schon ein Durchgang, folgt danach noch einer. */
async function flush(): Promise<void> {
  again = running;
  if (running || !owner || isOffline()) return;
  running = true;
  try {
    await sendAll(owner);
  } finally {
    running = false;
  }
  if (again) void flush();
}

/** Bittet das Gerät, die Warteschlange bei Platzmangel zu behalten; was es antwortet, ändert für niemanden etwas (S59, G43). */
function askToKeep() {
  try {
    navigator.storage?.persist?.().catch(() => undefined);
  } catch {
    // Das Gerät kennt die Bitte nicht.
  }
}

const sameField = (a: WaitingEntry, b: WaitingEntry) => a.gameId === b.gameId && a.taskId === b.taskId;

/**
 * Ab jetzt wartet der Eintrag sichtbar. Kam zum selben Feld inzwischen etwas anderes dazu, während er noch hinausging, bleibt
 * nur einer: ein Foto oder Video vor einer Anfrage, wie in M19.
 */
async function wait(entry: WaitingEntry): Promise<void> {
  underWay.delete(entry.id);
  add(entry);
  const others = queue.waiting.filter((other) => other.id !== entry.id && sameField(other, entry));
  const beaten = !hasFile(entry) && others.some(hasFile) ? [entry] : others;
  const uploads = await uploadsOf(beaten.map(({ id }) => id));
  for (const { id } of beaten) await drop(id);
  void abandon(uploads);
  askToKeep();
  // Ohne Netz sieht das zuerst nach, ob es zurück ist; dann geht es von selbst weiter.
  void (isOffline() ? checkConnection() : flush());
}

/** Was nach dem Absenden gilt; `error` ist die Meldung für die Karte. */
export type Submitted =
  | { status: 'sent' | 'waiting' }
  | { status: 'refused' | 'failed'; error: string };

const noSpace = ({ kind }: WaitingEntry): Submitted => ({ status: 'failed', error: noSpaceMessage(kind) });

/** Legt einen Eintrag auf dem Handy ab; `false`, wenn dort kein Platz ist. */
const keep = (entry: WaitingEntry, evidence: EvidenceFile | null, replaced?: WaitingEntry) =>
  storeEntry(entry, evidence, replaced?.id ?? null).then(() => true, () => false);

/** Lässt einen Eintrag warten; wartet zum selben Feld schon einer, tritt er an dessen Stelle. */
async function submitLater(entry: WaitingEntry, evidence: EvidenceFile | null, replaced?: WaitingEntry): Promise<Submitted> {
  const uploads = replaced ? await uploadsOf([replaced.id]) : [];
  if (!(await keep(entry, evidence, replaced))) return noSpace(entry);
  void abandon(uploads);
  if (replaced) forget(replaced.id);
  // Inzwischen abgemeldet: Die Warteschlange ist schon gelöscht, also auch dieser Eintrag (G39).
  if (owner === entry.userId) await wait(entry);
  else await drop(entry.id);
  return { status: 'waiting' };
}

/** Sendet einen Eintrag sofort; reißt dabei das Netz ab, wartet er. Lehnt der Server ab, bleibt nichts zurück. */
async function submitNow(entry: WaitingEntry, evidence: EvidenceFile | null, onProgress?: (percent: number) => void): Promise<Submitted> {
  underWay.add(entry.id);
  const kept = await keep(entry, evidence);
  if (kept) add(entry);
  const outcome = await sendEntry(entry, evidence, { patience: PATIENCE_MS, onProgress });
  if (outcome.status === 'sent') {
    await accepted(entry, outcome.fields);
    return { status: 'sent' };
  }
  // Inzwischen abgemeldet: Dann ist die Warteschlange schon gelöscht.
  if (outcome.status === 'offline' && kept && owner === entry.userId) {
    await wait(entry);
    return { status: 'waiting' };
  }
  await drop(entry.id);
  if (outcome.status === 'offline') return noSpace(entry);
  return { status: outcome.status, error: outcome.error };
}

/**
 * Sendet einen neuen Eintrag oder lässt ihn auf Netz warten. Er liegt schon vor dem Senden auf dem Handy, damit er auch
 * dann nicht verloren geht, wenn die App mittendrin zugeht. Wartet zu diesem Feld schon etwas, tritt er an dessen Stelle:
 * ein Foto oder Video mit dem ersten Zeitpunkt (S56), nach einer Anfrage mit seinem eigenen (M19).
 */
export function submit(added: WaitingEntry, evidence: EvidenceFile | null, onProgress?: (percent: number) => void): Promise<Submitted> {
  const entry = evidence ? { ...added, fileName: `${added.id}.${evidence.ending}` } : added;
  const replaced = queue.waiting.find((other) => sameField(other, entry));
  if (!replaced) return isOffline() ? submitLater(entry, evidence) : submitNow(entry, evidence, onProgress);
  const phoneTime = hasFile(replaced) && hasFile(entry) ? replaced.phoneTime : entry.phoneTime;
  const replacedFiles = [...(replaced.replacedFiles ?? []), ...(replaced.fileName ? [replaced.fileName] : [])];
  return submitLater({ ...entry, phoneTime, replacedFiles }, evidence, replaced);
}

/** Wartet, bis dieser Eintrag nicht mehr gerade gesendet wird. */
export function notSending(id: string): Promise<void> {
  return new Promise((resolve) => {
    const look = () => {
      if (sending?.id === id) return;
      stop();
      resolve();
    };
    const stop = watch(look);
    look();
  });
}

/** „Nicht senden“, „Verwerfen“ und nach dem Sichern: löscht Eintrag und Datei vom Handy (S57, V46). */
export async function discard(id: string): Promise<ActionResult> {
  if (sending?.id === id) return null;
  const uploads = await uploadsOf([id]);
  // Beim Lesen kann das Senden begonnen haben.
  if (sending?.id === id) return null;
  try {
    await deleteEntries([id]);
  } catch {
    return MESSAGES.failed;
  }
  forget(id);
  void abandon(uploads);
  return null;
}

/** Löscht die ganze Warteschlange, beim Abmelden (G39). */
export async function clearQueue(): Promise<void> {
  owner = null;
  setEntries([]);
  const uploads = await uploadsOf();
  // Lässt sich der Speicher gerade nicht öffnen, löscht ihn spätestens das nächste andere Konto.
  await deleteQueue().catch(() => undefined);
  // Vor dem Abmelden: Danach dürfte die App es nicht mehr löschen.
  await abandon(uploads);
}

/**
 * Beginnt für dieses Konto zu senden, solange die App offen ist: jetzt, sobald das Netz zurück ist, beim Zurückkehren und
 * sonst alle 30 Sekunden, falls noch etwas wartet. Was ein anderes Konto hinterlassen hat, wird gelöscht. Liefert das
 * Beenden, passend für `useEffect`.
 */
export function startQueue(userId: string): () => void {
  owner = userId;
  void reread(userId).then(async (stored) => {
    const foreign = stored.filter((entry) => entry.userId !== userId).map(({ id }) => id);
    await deleteEntries(foreign).catch(() => undefined);
    await flush();
  });
  const returned = () => {
    if (document.visibilityState === 'visible') void flush();
  };
  const timer = setInterval(() => {
    if (queue.waiting.length > 0) returned();
  }, RETRY_MS);
  document.addEventListener('visibilitychange', returned);
  const stopWatching = onConnectionChange(() => void flush());
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', returned);
    stopWatching();
    owner = null;
    setEntries([]);
  };
}
