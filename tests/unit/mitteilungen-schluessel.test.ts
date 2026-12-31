// Der Befehl, mit dem Sebastian die Schlüssel für Mitteilungen erzeugt (Issue #117, docs/betrieb.md, Schritt G).
import { spawnSync } from 'node:child_process';
import { createECDH } from 'node:crypto';
import { describe, expect, it } from 'vitest';

const run = () => spawnSync(process.execPath, ['scripts/notification-keys.ts'], { encoding: 'utf8' }).stdout;

describe('Schlüssel für Mitteilungen', () => {
  it('zeigt ein zusammengehörendes Paar, bei jedem Aufruf ein neues', () => {
    const [first, second] = [run(), run()];
    const publicKey = /^Öffentlich: ([\w-]{87})$/m.exec(first)?.[1];
    const pair = /^Geheim: ([\w-]{87})\.([\w-]{43})$/m.exec(first);
    expect(pair?.[1]).toBe(publicKey);
    const check = createECDH('prime256v1');
    check.setPrivateKey(Buffer.from(pair![2]!, 'base64url'));
    expect(check.getPublicKey('base64url')).toBe(publicKey);
    expect(second).not.toContain(publicKey);
  });
});
