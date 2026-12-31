// Regeln für Mitteilungen aufs Handy (Issue #117, Szenarien G56, G57, G67) und was der Service Worker mit einer Mitteilung
// tut, ohne Browser und Datenbank.
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { EndState } from '../../src/lib/gameRules';
import { gameLinkFromPath } from '../../src/lib/gameLink';
import { NOTIFICATION_MESSAGES, NOTIFICATION_QUESTION, gameForQuestion, notificationStep, type DeviceState } from '../../src/lib/notificationRules';
import { decrypt } from '../support/push';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const ANDROID = 'Mozilla/5.0 (Linux; Android 16; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Mobile Safari/537.36';
const installed: DeviceState = { userAgent: IPHONE, maxTouchPoints: 5, standalone: true, supported: true, permission: 'default', registered: false };

describe('was der Abschnitt „Meine Mitteilungen“ auf diesem Gerät anbietet', () => {
  it.each<[string, Partial<DeviceState>, ReturnType<typeof notificationStep>]>([
    ['noch nicht gefragt: der Knopf', {}, 'off'],
    ['zugestimmt und eingetragen: eingeschaltet', { permission: 'granted', registered: true }, 'on'],
    ['zugestimmt, aber abgemeldet und neu angemeldet: wieder der Knopf', { permission: 'granted' }, 'off'],
    ['G57 abgelehnt: Hinweis auf die Einstellungen, auch wenn das Gerät vorher eingetragen war', { permission: 'denied', registered: true }, 'denied'],
    ['G56 in Safari: erst auf den Home-Bildschirm', { standalone: false, supported: false }, 'not-installed'],
    ['ein iPad gibt sich als Mac aus und zählt trotzdem', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' }, 'off'],
    ['ein iPhone mit altem iOS', { supported: false }, 'too-old'],
    ['G67 Android', { userAgent: ANDROID, standalone: false }, 'not-apple'],
    ['G67 Computer', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 0, standalone: false }, 'not-apple'],
  ])('%s', (_case, change, step) => {
    expect(notificationStep({ ...installed, ...change })).toBe(step);
  });

  it('Wortlaut aus dem Issue; die App heißt auf dem iPhone „Pisten-Bingo“', () => {
    expect(NOTIFICATION_MESSAGES['not-installed']).toBe('Mitteilungen gibt es nur, wenn die App auf dem Home-Bildschirm liegt.');
    expect(NOTIFICATION_MESSAGES.denied).toBe('Mitteilungen sind ausgeschaltet. Du kannst sie in den iPhone-Einstellungen unter Mitteilungen → Pisten-Bingo einschalten.');
  });
});

type Window = { focus: () => Promise<void>; postMessage: (message: unknown) => void };

/** Lädt public/sw.js mit nachgestelltem Browser; `send` löst ein Ereignis aus und wartet, bis es erledigt ist. */
function loadWorker(windows: Window[] = []) {
  const handlers = new Map<string, (event: unknown) => void>();
  const worker = {
    addEventListener: (name: string, handler: (event: unknown) => void) => handlers.set(name, handler),
    registration: { showNotification: vi.fn(async () => undefined) },
    clients: { matchAll: vi.fn(async () => windows), openWindow: vi.fn(async () => undefined) },
  };
  new Function('self', readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8'))(worker);
  const send = async (name: string, event: Record<string, unknown>) => {
    let done: Promise<unknown> = Promise.resolve();
    handlers.get(name)?.({ ...event, waitUntil: (work: Promise<unknown>) => (done = work) });
    await done;
  };
  return { worker, send };
}

describe('Mitteilung auf dem Gerät', () => {
  const path = '/spiel/11111111-2222-4333-8444-555555555555';
  const tap = () => ({ notification: { close: vi.fn(), data: { path } } });

  it('S74 zeigt oben den Spieltitel und darunter den Satz', async () => {
    const { worker, send } = loadWorker();
    await send('push', { data: { json: () => ({ title: 'Skiurlaub 2027', body: 'Tom hat gestartet.', path }) } });
    expect(worker.registration.showNotification).toHaveBeenCalledExactlyOnceWith('Skiurlaub 2027', { body: 'Tom hat gestartet.', icon: '/icon-192.png', data: { path } });
  });

  it('S74 ein Tipp öffnet das Spiel, wenn die App geschlossen ist', async () => {
    const { worker, send } = loadWorker();
    const event = tap();
    await send('notificationclick', event);
    expect(event.notification.close).toHaveBeenCalled();
    expect(worker.clients.openWindow).toHaveBeenCalledExactlyOnceWith(path);
  });

  it('S74 ist die App noch offen, kommt sie nach vorn und wechselt zum Spiel', async () => {
    const window = { focus: vi.fn(async () => undefined), postMessage: vi.fn() };
    const { worker, send } = loadWorker([window]);
    await send('notificationclick', tap());
    expect(window.focus).toHaveBeenCalled();
    expect(window.postMessage).toHaveBeenCalledExactlyOnceWith({ open: path });
    expect(worker.clients.openWindow).not.toHaveBeenCalled();
  });
});

describe('wohin ein Tipp führt (Issue #118)', () => {
  const [gameId, requestId] = ['11111111-2222-4333-8444-555555555555', '66666666-7777-4888-8999-000000000000'];

  it('S82 bei einer Anfrage zu genau dieser Anfrage, sonst zum Spiel', () => {
    expect(gameLinkFromPath(`/spiel/${gameId}/anfrage/${requestId}`)).toEqual({ gameId, requestId });
    expect(gameLinkFromPath(`/spiel/${gameId}`)).toEqual({ gameId, requestId: null });
  });

  it('kaputte Adressen führen nirgendwohin', () => {
    for (const path of ['/', `/spiel/${gameId}/anfrage`, `/spiel/${gameId}/anfrage/abc`, `/spiel/${gameId}/${requestId}`, `/anfrage/${requestId}`]) {
      expect(gameLinkFromPath(path), path).toBeNull();
    }
  });
});

describe('Frage auf der Startseite (Issue #118, G74)', () => {
  const now = new Date('2027-03-10T10:00:00Z');
  const running: EndState = { startedAt: '2027-03-09T10:00:00Z', endsOn: null, endedAt: null };
  const [waiting, over] = [{ ...running, startedAt: null }, { ...running, endedAt: '2027-03-09T12:00:00Z' }];

  it.each<[string, EndState[], boolean]>([
    ['ohne Spiel nicht', [], false],
    ['vor dem Start schon', [waiting], true],
    ['im laufenden Spiel', [over, running], true],
    ['nur mit beendeten Spielen nicht', [over], false],
  ])('%s', (_case, games, expected) => {
    expect(gameForQuestion(games, now) !== null).toBe(expected);
  });

  it('Wortlaut aus dem Issue', () => {
    expect(NOTIFICATION_QUESTION).toBe('Mitteilungen aufs Handy, wenn dich jemand um Bestätigung bittet oder jemand ein Bingo hat?');
  });
});

describe('nachgestelltes iPhone', () => {
  it('der eigene Entschlüssler liest das Beispiel aus RFC 8291', () => {
    const body = 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN';
    const [key, secret] = ['q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94', 'BTBZMqHH6r4Tts7J_aSIgg'];
    const text = decrypt(Buffer.from(body, 'base64url'), Buffer.from(key, 'base64url'), Buffer.from(secret, 'base64url'));
    expect(text).toBe('When I grow up, I want to be a watermelon');
  });
});
