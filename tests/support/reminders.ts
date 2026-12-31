// Verschickt die Erinnerungsmails (Issue #115) wie auf GitHub, aber nur gegen die lokale Supabase und an ein nachgestelltes
// Resend auf dem eigenen Rechner. So geht aus den Tests nie eine echte Mail hinaus.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { localSupabase } from './local-supabase';

/** Eine Mail, wie sie bei Resend ankäme; `key` und `auth` stehen im Kopf der Anfrage. */
export type SentMail = { from: string; to: string[]; subject: string; html: string; text: string; key: string; auth: string };

/** Antwort des nachgestellten Resend auf eine Mail; `null` heißt angenommen, `'getrennt'` reißt die Verbindung ab. */
export type Answer = (mail: SentMail) => { status: number; name: string } | 'getrennt' | null;

type Run = { exitCode: number | null; output: string; mails: SentMail[] };

/** Startet das echte Programm und liefert, was es verschicken wollte; `env` ersetzt einzelne Angaben. */
export async function sendReminders({ answer = () => null, env = {} }: { answer?: Answer; env?: Record<string, string> } = {}): Promise<Run> {
  const mails: SentMail[] = [];
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk: Buffer) => (body += chunk.toString()));
    request.on('end', () => {
      const mail = {
        ...(JSON.parse(body) as SentMail),
        key: String(request.headers['idempotency-key']),
        auth: String(request.headers.authorization),
      };
      mails.push(mail);
      const refused = answer(mail);
      if (refused === 'getrennt') return request.socket.destroy();
      response.writeHead(refused?.status ?? 200, { 'content-type': 'application/json' });
      response.end(JSON.stringify(refused ? { name: refused.name, message: `Abgelehnt: ${mail.to[0]}` } : { id: 'erfunden' }));
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const child = spawn(process.execPath, ['scripts/send-reminders.ts'], {
    env: {
      ...process.env,
      SUPABASE_DB_URL: localSupabase().DB_URL,
      RESEND_API_KEY: 'erfundener-schluessel',
      RESEND_API_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      ...env,
    },
  });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk: Buffer) => (output += chunk.toString()));
  const [exitCode] = (await once(child, 'close')) as [number | null];
  server.close();
  return { exitCode, output, mails };
}
