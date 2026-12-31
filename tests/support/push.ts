// Verschickt Mitteilungen (Issue #117) mit dem echten Programm für Supabase, aber nur gegen die lokale Datenbank. Statt Apple
// antwortet ein nachgestellter Dienst im selben Programm, und nachgestellte iPhones entschlüsseln, was bei ihnen ankäme. So
// geht aus den Tests nie etwas hinaus. Entschlüsselt wird mit Nodes eigener Kryptografie nach RFC 8291, unabhängig vom Programm.
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { vi } from 'vitest';
import { callFunction } from './edge-function';
import { localSupabase } from './local-supabase';

export type Payload = { title: string; body: string; path: string };

/** Entschlüsselt eine Mitteilung wie das iPhone; `privateKey` und `secret` kennt nur das Gerät. */
export function decrypt(body: Buffer, privateKey: Buffer, secret: Buffer): string {
  const device = createECDH('prime256v1');
  device.setPrivateKey(privateKey);
  const salt = body.subarray(0, 16);
  const keyLength = body.readUInt8(20);
  const sender = body.subarray(21, 21 + keyLength);
  const record = body.subarray(21 + keyLength);
  const info = Buffer.concat([Buffer.from('WebPush: info\0'), device.getPublicKey(), sender]);
  const input = Buffer.from(hkdfSync('sha256', device.computeSecret(sender), secret, info, 32));
  const key = Buffer.from(hkdfSync('sha256', input, salt, 'Content-Encoding: aes128gcm\0', 16));
  const nonce = Buffer.from(hkdfSync('sha256', input, salt, 'Content-Encoding: nonce\0', 12));
  const cipher = createDecipheriv('aes-128-gcm', key, nonce);
  cipher.setAuthTag(record.subarray(-16));
  const text = Buffer.concat([cipher.update(record.subarray(0, -16)), cipher.final()]);
  if (text.at(-1) !== 2) throw new Error('Das Ende der Mitteilung fehlt.');
  return text.subarray(0, -1).toString('utf8');
}

/** Ein nachgestelltes iPhone mit Zustelladresse und eigenen Schlüsseln. */
export function fakePhone() {
  const device = createECDH('prime256v1');
  const publicKey = device.generateKeys();
  const secret = randomBytes(16);
  const endpoint = `https://web.push.apple.com/${randomBytes(48).toString('base64url')}`;
  const keys = { device_endpoint: endpoint, device_key: publicKey.toString('base64url'), device_secret: secret.toString('base64url') };
  return {
    endpoint,
    keys,
    /** Trägt das Gerät ein, wie es die App nach der Zustimmung tut. */
    register: async (client: SupabaseClient) => (await client.rpc('register_device', keys)).error,
    /** Was auf diesem Gerät zu lesen wäre. */
    read: (pushes: Push[]) =>
      pushes.filter((push) => push.url === endpoint).map((push) => JSON.parse(decrypt(push.body, device.getPrivateKey(), secret)) as Payload),
  };
}

/** Eine Anfrage, wie sie bei Apple ankäme. */
export type Push = { url: string; headers: Headers; body: Buffer; redirect: RequestRedirect | undefined };

/** Antwort des nachgestellten Apple; `null` heißt angenommen, `'getrennt'` reißt die Verbindung ab. */
type Answer = (push: Push, count: number) => { status: number; reason: string } | 'getrennt' | null;

const SECRET = 'erfundenes-startgeheimnis';
const vapid = createECDH('prime256v1');
const vapidPublic = vapid.generateKeys().toString('base64url');
export const VAPID_KEY = `${vapidPublic}.${vapid.getPrivateKey().toString('base64url')}`;

type Options = { answer?: Answer; env?: Record<string, string>; secret?: string | null };

/** Startet das Programm, wie es die Datenbank tut; `pushes` ist alles, was es irgendwohin außer an die Datenbank schickte. */
export async function sendNotifications({ answer = () => null, env = {}, secret = SECRET }: Options = {}) {
  const pushes: Push[] = [];
  const realFetch = globalThis.fetch;
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    if (input.startsWith(localSupabase().API_URL)) return realFetch(input, init);
    const push = { url: input, headers: new Headers(init?.headers), body: Buffer.from(init?.body as Uint8Array), redirect: init?.redirect };
    pushes.push(push);
    const refused = answer(push, pushes.filter((other) => other.url === input).length);
    if (refused === 'getrennt') throw new TypeError('fetch failed');
    return refused ? Response.json({ reason: refused.reason }, { status: refused.status }) : new Response(null, { status: 201 });
  });
  const settings = {
    SUPABASE_URL: localSupabase().API_URL,
    SUPABASE_SECRET_KEYS: JSON.stringify({ default: localSupabase().SECRET_KEY }),
    NOTIFICATION_SECRET: SECRET,
    VAPID_KEY,
    ...env,
  };
  const request = new Request('http://localhost/send-notifications', { method: 'POST', headers: secret === null ? {} : { 'x-start-secret': secret } });
  const { response, output } = await callFunction('send-notifications', settings, request);
  return { status: response.status, output: output + (await response.text()), pushes };
}

/** Prüft den Ausweis, mit dem sich Bingo bei Apple meldet, und liefert seinen Inhalt. */
export function readPass(push: Push): { aud: string; sub: string; exp: number } {
  const [, token, key] = /^vapid t=([^,]+), k=(.+)$/.exec(push.headers.get('authorization') ?? '') ?? [];
  if (!token || key !== vapidPublic) throw new Error('Ausweis fehlt oder nennt den falschen Schlüssel.');
  const point = Buffer.from(key, 'base64url');
  const jwk = { kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') };
  const [header, claims, signature] = token.split('.') as [string, string, string];
  const genuine = verify('sha256', Buffer.from(`${header}.${claims}`), { key: createPublicKey({ key: jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url'));
  if (!genuine) throw new Error('Die Unterschrift des Ausweises stimmt nicht.');
  return JSON.parse(Buffer.from(claims, 'base64url').toString()) as { aud: string; sub: string; exp: number };
}
