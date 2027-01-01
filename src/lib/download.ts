/** Kommt so lange nichts voran, gilt die Verbindung als abgerissen, in Millisekunden; wie beim Hochladen (request.ts). */
const STALLED_MS = 30_000;

/**
 * Lädt eine Datei über ihren Link und meldet den Fortschritt in ganzen Prozent. Der ältere Weg des Browsers, damit ein
 * Funkloch auffällt, auch wenn das Gerät „online“ meldet: `fetch` wartete dann ohne Ende.
 */
export function download(
  link: string,
  signal: AbortSignal,
  onPercent: (percent: number) => void,
): Promise<{ data: Blob | null; error: unknown }> {
  return new Promise((resolve) => {
    const request = new XMLHttpRequest();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const settle = (data: Blob | null, error: Error | null) => {
      clearTimeout(timer);
      resolve({ data, error });
    };
    const moving = () => {
      clearTimeout(timer);
      timer = setTimeout(() => request.abort(), STALLED_MS);
    };
    if (signal.aborted) return settle(null, new Error('abgebrochen'));
    signal.addEventListener('abort', () => request.abort(), { once: true });
    request.open('GET', link);
    request.responseType = 'blob';
    request.onprogress = ({ loaded, total }) => {
      moving();
      onPercent(total > 0 ? Math.floor((loaded / total) * 100) : 0);
    };
    request.onload = () => (request.status === 200 ? settle(request.response as Blob, null) : settle(null, new Error(`Speicher: ${request.status}`)));
    // Derselbe Fehler wie bei `fetch`, damit die App „Keine Verbindung“ erkennt; außer man hat selbst abgebrochen.
    request.onerror = () => settle(null, signal.aborted ? new Error('abgebrochen') : new TypeError('Failed to fetch'));
    request.onabort = request.onerror;
    moving();
    request.send();
  });
}
