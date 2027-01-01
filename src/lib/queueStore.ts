import type { Bookmark } from './resumable';
import { hasFile, type Problem, type WaitingEntry } from './waitingRules';

// Ablage der Warteschlange auf dem Handy (Issue #41): IndexedDB, der große Speicher des Browsers, weil Videos in den
// kleinen aus #40 nicht passen. Angaben und Dateien liegen getrennt, damit die Liste nicht jedes Video mitlädt.

const NAME = 'bingo';
const ENTRIES = 'entries';
const FILES = 'files';

/** Ein Foto oder Video, fertig zum Hochladen; `thumbnail` und `seconds` gibt es nur bei Videos. */
export type EvidenceFile = { file: Blob; ending: string; seconds: number | null; thumbnail: Blob | null };

/** Bytes statt `Blob`: In privaten Fenstern kann Safari keine `Blob`s speichern. */
type StoredFile = { file: ArrayBuffer; type: string; ending: string; seconds: number | null; thumbnail: ArrayBuffer | null };

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(ENTRIES, { keyPath: 'id' });
      request.result.createObjectStore(FILES);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Führt `work` in einem Schritt aus: ganz oder gar nicht. Öffnet jedes Mal neu, weil Safari offene Verbindungen verliert,
 * während die App im Hintergrund ist.
 */
async function inOneStep<T>(mode: IDBTransactionMode, work: (step: IDBTransaction) => IDBRequest<T> | null): Promise<T | null> {
  const database = await open();
  try {
    return await new Promise<T | null>((resolve, reject) => {
      const step = database.transaction([ENTRIES, FILES], mode);
      let request: IDBRequest<T> | null = null;
      step.oncomplete = () => resolve(request ? request.result : null);
      step.onabort = () => reject(step.error ?? new Error('Speichern abgebrochen'));
      try {
        request = work(step);
      } catch (error) {
        step.abort();
        reject(error as Error);
      }
    });
  } finally {
    database.close();
  }
}

/** Alle Einträge auf dem Handy. */
export async function readEntries(): Promise<WaitingEntry[]> {
  return (await inOneStep('readonly', (step) => step.objectStore(ENTRIES).getAll() as IDBRequest<WaitingEntry[]>)) ?? [];
}

/**
 * Legt einen Eintrag samt Datei ab und löscht im selben Schritt den, den er ersetzt; ohne Platz bleibt der alte. Wirft,
 * wenn es nicht geht (G40).
 */
export async function storeEntry(entry: WaitingEntry, evidence: EvidenceFile | null, replacedId: string | null): Promise<void> {
  const stored: StoredFile | null = evidence && {
    file: await evidence.file.arrayBuffer(),
    type: evidence.file.type,
    ending: evidence.ending,
    seconds: evidence.seconds,
    thumbnail: evidence.thumbnail && (await evidence.thumbnail.arrayBuffer()),
  };
  await inOneStep('readwrite', (step) => {
    if (replacedId) {
      step.objectStore(ENTRIES).delete(replacedId);
      step.objectStore(FILES).delete(replacedId);
    }
    step.objectStore(ENTRIES).put(entry);
    if (stored) step.objectStore(FILES).put(stored, entry.id);
    return null;
  });
}

/** Foto oder Video eines Eintrags; `null`, wenn keins (mehr) dazugehört. */
export async function readFile(entry: Pick<WaitingEntry, 'id' | 'kind'>): Promise<EvidenceFile | null> {
  if (!hasFile(entry)) return null;
  const stored = await inOneStep('readonly', (step) => step.objectStore(FILES).get(entry.id) as IDBRequest<StoredFile | undefined>);
  if (!stored) return null;
  return {
    file: new Blob([stored.file], { type: stored.type }),
    ending: stored.ending,
    seconds: stored.seconds,
    thumbnail: stored.thumbnail && new Blob([stored.thumbnail], { type: 'image/jpeg' }),
  };
}

/** Ergänzt einen Eintrag; ist er inzwischen gelöscht (abgemeldet), bleibt er es. */
async function note(id: string, fields: Pick<WaitingEntry, 'problem'> | Pick<WaitingEntry, 'upload'>): Promise<void> {
  await inOneStep('readwrite', (step) => {
    const entries = step.objectStore(ENTRIES);
    const found = entries.get(id) as IDBRequest<WaitingEntry | undefined>;
    found.onsuccess = () => {
      if (found.result) entries.put({ ...found.result, ...fields });
    };
    return null;
  });
}

/** Vermerkt, warum der Server einen Eintrag nicht annimmt. */
export const storeProblem = (id: string, problem: Problem) => note(id, { problem });

/**
 * Das angefangene Hochladen eines Eintrags (#74). Es liegt beim Eintrag und verschwindet mit ihm. Lässt es sich nicht lesen
 * oder speichern, beginnt das Video eben von vorn.
 */
export function uploadBookmark(id: string): Bookmark {
  const entry = () => inOneStep('readonly', (step) => step.objectStore(ENTRIES).get(id) as IDBRequest<WaitingEntry | undefined>);
  // Ohne Platz auf dem Handy gab es den Eintrag nie; das heißt nicht, dass ihn jemand verworfen hat.
  let existed = false;
  return {
    read: async () => {
      const found = await entry().catch(() => null);
      existed = Boolean(found);
      return found?.upload ?? null;
    },
    write: (upload) => note(id, { upload }).catch(() => undefined),
    discarded: async () => existed && (await entry().then((found) => !found, () => false)),
  };
}

/** Löscht Einträge samt ihren Dateien. */
export async function deleteEntries(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await inOneStep('readwrite', (step) => {
    for (const id of ids) {
      step.objectStore(ENTRIES).delete(id);
      step.objectStore(FILES).delete(id);
    }
    return null;
  });
}

/** Löscht die ganze Warteschlange (G39). */
export async function deleteQueue(): Promise<void> {
  await inOneStep('readwrite', (step) => {
    step.objectStore(ENTRIES).clear();
    step.objectStore(FILES).clear();
    return null;
  });
}
