// Verschickt die Erinnerungsmails (Issue #115) mit dem echten Programm für Supabase, aber nur gegen die lokale Datenbank und
// an ein nachgestelltes Resend auf dem eigenen Rechner. So geht aus den Tests nie eine echte Mail hinaus.
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { callFunction } from './edge-function';
import { localSupabase } from './local-supabase';

/** Eine Mail, wie sie bei Resend ankäme; `key` und `auth` stehen im Kopf der Anfrage, `at` ist die Ankunft. */
export type SentMail = { from: string; to: string[]; subject: string; html: string; text: string; key: string; auth: string; at: number };

/** Antwort des nachgestellten Resend auf eine Mail; `null` heißt angenommen, `'getrennt'` reißt die Verbindung ab. */
export type Answer = (mail: SentMail) => { status: number; name: string } | 'getrennt' | null;

type Options = { answer?: Answer; env?: Record<string, string>; secret?: string | null };

/** `status` ist die Antwort des Programms (200: alles verschickt), `output` alles, was es sagt oder ins Protokoll schreibt. */
type Run = { status: number; output: string; mails: SentMail[] };

const SECRET = 'erfundenes-startgeheimnis';

/** Startet das Programm, wie es die Datenbank tut, und liefert, was es verschicken wollte; `env` ersetzt einzelne Angaben. */
export async function sendReminders({ answer = () => null, env = {}, secret = SECRET }: Options = {}): Promise<Run> {
  const mails: SentMail[] = [];
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk: Buffer) => (body += chunk.toString()));
    request.on('end', () => {
      const mail = {
        ...(JSON.parse(body) as SentMail),
        key: String(request.headers['idempotency-key']),
        auth: String(request.headers.authorization),
        at: Date.now(),
      };
      mails.push(mail);
      const refused = answer(mail);
      if (refused === 'getrennt') return request.socket.destroy();
      response.writeHead(refused?.status ?? 200, { 'content-type': 'application/json', connection: 'close' });
      response.end(JSON.stringify(refused ? { name: refused.name, message: `Abgelehnt: ${mail.to[0]}` } : { id: 'erfunden' }));
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const settings = {
    SUPABASE_URL: localSupabase().API_URL,
    SUPABASE_SECRET_KEYS: JSON.stringify({ default: localSupabase().SECRET_KEY }),
    REMINDER_SECRET: SECRET,
    RESEND_API_KEY: 'erfundener-schluessel',
    RESEND_API_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    ...env,
  };
  const request = new Request('http://localhost/send-reminders', { method: 'POST', headers: secret === null ? {} : { 'x-start-secret': secret } });
  const { response, output } = await callFunction('send-reminders', settings, request);
  server.close();
  return { status: response.status, output: output + (await response.text()), mails };
}
