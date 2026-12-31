// Erzeugt das Schlüsselpaar, mit dem sich Bingo bei Apples Dienst für Mitteilungen ausweist (Issue #117; docs/betrieb.md,
// Schritt G): node scripts/notification-keys.ts
// Speichert und verschickt nichts. Den geheimen Teil trägt Sebastian bei Supabase ein, sonst nirgends.
import { createECDH } from 'node:crypto';

const pair = createECDH('prime256v1');
const publicKey = pair.generateKeys('base64url');
// Der geheime Teil hat immer 32 Bytes; Node lässt führende Nullen weg.
const privateKey = Buffer.concat([Buffer.alloc(32), pair.getPrivateKey()]).subarray(-32).toString('base64url');
console.log(`Öffentlich: ${publicKey}`);
console.log(`Geheim: ${publicKey}.${privateKey}`);
