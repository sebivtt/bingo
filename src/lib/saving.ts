import { MESSAGES, type ActionResult } from './auth';
import { answerWithin, isOffline } from './connection';
import { download } from './download';
import { run } from './games';
import { forgetLink, photoLinks } from './photos';

// Fotos und Videos vom Speicher über das Teilen-Menü in die Mediathek (Issue #42, NAW-06). Wer eine Datei laden darf,
// prüfen Datenbank und Speicher selbst (`may_see_evidence`); hier entsteht nur derselbe befristete Link wie beim Ansehen.

/** So lange dürfen die Links auf sich warten lassen, in Millisekunden; im Funkloch kämen sie sonst nie, und nichts stünde da. */
const LINKS_MS = 10_000;

/** So viele Dateien eines Pakets laden gleichzeitig. */
const AT_ONCE = 4;

/** Geladene Dateien oder die Meldung; ohne beides wurde abgebrochen. */
export type Loaded = { files: Blob[] | null; error: ActionResult };

/** Wie weit das Laden ist: fertige Dateien und die Prozent der letzten, die sich bewegt hat. */
export type Progress = { done: number; percent: number };

export type FileLoader = ReturnType<typeof fileLoader>;

/**
 * Lädt Dateien und behält sie bis zum nächsten anderen Paket: Ein zweiter Tipp braucht dann kein Netz und keine Zeit mehr,
 * und nach einem Funkloch fehlt nur der Rest. Mehr als ein Paket auf einmal behält er nicht, sonst reicht der
 * Arbeitsspeicher des Handys nicht.
 */
export function fileLoader() {
  const kept = new Map<string, Promise<{ data: Blob | null; error: ActionResult }>>();
  const ready = new Set<string>();
  let stopped = new AbortController();

  async function fetchFile(path: string, signal: AbortSignal, onPercent: (percent: number) => void) {
    const link = (await answerWithin(photoLinks([path]), LINKS_MS))?.get(path);
    if (!link) return { data: null, error: isOffline() ? MESSAGES.offline : MESSAGES.failed };
    const result = await run(() => download(link, signal, onPercent));
    if (result.error && !signal.aborted) forgetLink(link);
    return result;
  }

  async function load(path: string, signal: AbortSignal, onPercent: (percent: number) => void) {
    const loading = kept.get(path) ?? fetchFile(path, signal, onPercent);
    kept.set(path, loading);
    const result = await loading;
    if (result.data) ready.add(path);
    else if (kept.get(path) === loading) kept.delete(path);
    return result;
  }

  function forget(paths: Iterable<string>) {
    for (const path of paths) {
      kept.delete(path);
      ready.delete(path);
    }
  }

  return {
    /** Ob alles schon da ist; dann öffnet sich das Teilen-Menü direkt mit dem Tipp. */
    isReady: (paths: string[]) => paths.every((path) => ready.has(path)),

    /** Lädt diese Dateien; an der ersten, die scheitert, hört es auf. */
    async loadAll(paths: string[], onProgress: (progress: Progress) => void): Promise<Loaded> {
      const { signal } = stopped;
      forget([...kept.keys()].filter((path) => !paths.includes(path)));
      // Alle Links auf einmal; einzeln wären es bei einem Paket 20 Abfragen.
      const links = await answerWithin(photoLinks(paths.filter((path) => !ready.has(path))), LINKS_MS);
      if (!links) return { files: null, error: signal.aborted ? null : MESSAGES.offline };
      const files: Blob[] = [];
      let [next, done, error] = [0, 0, null as ActionResult];
      const work = async () => {
        while (next < paths.length && !error && !signal.aborted) {
          const index = next;
          next += 1;
          const result = await load(paths[index]!, signal, (percent) => onProgress({ done, percent }));
          if (!result.data) error ??= result.error;
          else files[index] = result.data;
          done += 1;
          if (result.data) onProgress({ done, percent: 100 });
        }
      };
      await Promise.all(Array.from({ length: AT_ONCE }, work));
      if (signal.aborted) return { files: null, error: null };
      return error ? { files: null, error } : { files, error: null };
    },

    /** Bricht das Laden ab und vergisst alles, z. B. wenn man das Foto schließt. */
    stop() {
      stopped.abort();
      stopped = new AbortController();
      forget([...kept.keys()]);
    },
  };
}

/**
 * Was das Teilen-Menü antwortet: `closed` heißt geschlossen ohne Auswahl (G46), `blocked`, das Gerät ließ es nicht zu, etwa
 * weil der Tipp zu lange her ist.
 */
export type ShareResult = 'shared' | 'downloaded' | 'closed' | 'blocked' | 'failed';

/** Mehr Dateien auf einmal lässt Chrome nicht herunterladen; die übrigen verschwänden ohne Meldung. */
const DOWNLOADS_AT_ONCE = 10;

/** Lädt Dateien auf das Gerät herunter, nach je 10 mit einer Pause; ob das klappte, erfährt die App nicht. */
export async function downloadToDevice(files: File[]): Promise<void> {
  for (const [index, file] of files.entries()) {
    if (index > 0 && index % DOWNLOADS_AT_ONCE === 0) await new Promise((resolve) => setTimeout(resolve, 1500));
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: file.name });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  }
}

/**
 * Gibt Dateien an das Teilen-Menü des Geräts; dort steht „Bild sichern“ bzw. „Video sichern“. Ohne dieses Menü (am
 * Computer) werden sie heruntergeladen.
 */
export async function shareFiles(files: File[]): Promise<ShareResult> {
  if (!navigator.canShare?.({ files })) {
    await downloadToDevice(files);
    return 'downloaded';
  }
  try {
    await navigator.share({ files });
    return 'shared';
  } catch (error) {
    const name = error instanceof DOMException ? error.name : '';
    if (name === 'AbortError') return 'closed';
    return name === 'NotAllowedError' ? 'blocked' : 'failed';
  }
}
