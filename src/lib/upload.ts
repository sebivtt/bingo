import { access, supabase } from './supabase';

/**
 * Lädt eine Datei in den Speicher und meldet den Fortschritt in ganzen Prozent; so, wie es die Bibliothek von Supabase
 * tut. Die kennt keinen Fortschritt, deshalb der ältere Weg des Browsers. Ein abgebrochenes Hochladen hinterlässt nichts.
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
    request.open('POST', `${access.url}/storage/v1/object/${bucket}/${path}`);
    request.setRequestHeader('apikey', access.key!);
    request.setRequestHeader('authorization', `Bearer ${data.session?.access_token ?? access.key!}`);
    request.setRequestHeader('x-upsert', 'false');
    request.upload.onprogress = ({ loaded, total }) => onProgress(total > 0 ? Math.floor((loaded / total) * 100) : 0);
    request.onload = () => resolve(request.status < 300 ? { data: true, error: null } : { data: null, error: new Error(`Speicher: ${request.status}`) });
    // Derselbe Fehler wie bei `fetch`, damit die App „Keine Verbindung“ erkennt.
    request.onerror = () => resolve({ data: null, error: new TypeError('Failed to fetch') });
    request.send(body);
  });
}
