import { sessionReady } from './session';
import { access, supabase } from './supabase';

// Anfragen an den Speicher mit Fortschritt (Issues #10, #74). Die Bibliothek von Supabase kennt keinen, und `fetch` auch
// nicht; deshalb der ältere Weg des Browsers.

/** Kommt so lange nichts voran, gilt die Verbindung als abgerissen, in Millisekunden. */
const STALLED_MS = 30_000;

/** Antwort des Speichers, auch eine ablehnende. */
export type Answer = { status: number; text: string; header: (name: string) => string | null };

export type Request = {
  headers?: Record<string, string>;
  body?: Blob | FormData;
  /** Bekommt die Bytes, die der Browser hinausgegeben hat, und wie viele es insgesamt sind. */
  onProgress?: (sent: number, total: number) => void;
};

/** Derselbe Fehler wie bei `fetch`, damit die App „Keine Verbindung“ erkennt. */
const connectionLoss = () => new TypeError('Failed to fetch');

/**
 * Schickt eine Anfrage an den Speicher, jedes Mal mit der aktuellen Anmeldung: Zwischen zwei Stücken eines Videos kann sie
 * ablaufen (G192). Wirft nur, wenn keine Antwort kommt.
 */
export async function request(method: string, path: string, { headers, body, onProgress }: Request = {}): Promise<Answer> {
  // Ohne diese Prüfung ginge die Anfrage im Funkloch unangemeldet hinaus, und die Ablehnung hieße fälschlich „nicht erlaubt“.
  if (!(await sessionReady())) throw connectionLoss();
  const { data } = await supabase.auth.getSession();
  return new Promise((resolve, reject) => {
    const sending = new XMLHttpRequest();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const moving = () => {
      clearTimeout(timer);
      timer = setTimeout(() => sending.abort(), STALLED_MS);
    };
    sending.open(method, `${access.url}/storage/v1/${path}`);
    sending.setRequestHeader('apikey', access.key!);
    sending.setRequestHeader('authorization', `Bearer ${data.session?.access_token ?? access.key!}`);
    for (const [name, value] of Object.entries(headers ?? {})) sending.setRequestHeader(name, value);
    sending.upload.onprogress = ({ loaded, total }) => {
      moving();
      onProgress?.(loaded, total);
    };
    sending.onload = () => resolve({ status: sending.status, text: sending.responseText, header: (name) => sending.getResponseHeader(name) });
    sending.onerror = () => reject(connectionLoss());
    sending.onabort = sending.onerror;
    sending.onloadend = () => clearTimeout(timer);
    moving();
    sending.send(body);
  });
}
