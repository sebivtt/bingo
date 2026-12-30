import { access, supabase } from './supabase';

/** Kommt so lange nichts voran, gilt die Verbindung als abgerissen, in Millisekunden. */
const STALLED_MS = 30_000;

/** Ob der Speicher die Datei schon hat: Beim ersten Versuch ging nur die Antwort verloren (#41, G36). */
function alreadyThere(request: XMLHttpRequest): boolean {
  return request.status === 409 || /"statusCode":\s*"409"/.test(request.responseText);
}

/**
 * Lädt eine Datei in den Speicher und meldet den Fortschritt in ganzen Prozent; so, wie es die Bibliothek von Supabase
 * tut. Die kennt keinen Fortschritt, deshalb der ältere Weg des Browsers. Ein abgebrochenes Hochladen hinterlässt nichts.
 * Dieselbe Datei noch einmal ist kein Fehler: Ihr Name gehört fest zu einem Inhalt.
 */
export async function uploadWithProgress(
  bucket: string,
  path: string,
  file: Blob,
  cacheSeconds: number,
  onProgress: (percent: number) => void,
): Promise<{ data: true | null; error: unknown }> {
  const { data } = await supabase.auth.getSession();
  const body = new FormData();
  body.append('cacheControl', String(cacheSeconds));
  body.append('', file);
  return new Promise((resolve) => {
    const request = new XMLHttpRequest();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const settle = (error: Error | null) => {
      clearTimeout(timer);
      resolve(error ? { data: null, error } : { data: true, error: null });
    };
    const moving = () => {
      clearTimeout(timer);
      timer = setTimeout(() => request.abort(), STALLED_MS);
    };
    request.open('POST', `${access.url}/storage/v1/object/${bucket}/${path}`);
    request.setRequestHeader('apikey', access.key!);
    request.setRequestHeader('authorization', `Bearer ${data.session?.access_token ?? access.key!}`);
    request.setRequestHeader('x-upsert', 'false');
    request.upload.onprogress = ({ loaded, total }) => {
      moving();
      onProgress(total > 0 ? Math.floor((loaded / total) * 100) : 0);
    };
    request.onload = () => settle(request.status < 300 || alreadyThere(request) ? null : new Error(`Speicher: ${request.status}`));
    // Derselbe Fehler wie bei `fetch`, damit die App „Keine Verbindung“ erkennt.
    request.onerror = () => settle(new TypeError('Failed to fetch'));
    request.onabort = request.onerror;
    moving();
    request.send(body);
  });
}
