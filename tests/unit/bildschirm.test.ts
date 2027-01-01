// Wann der Bildschirm beim Hochladen an bleibt (Issue #74, Szenarien S183, S184, G196, G197), ohne Browser: Gerät und
// Uhr sind erfunden. Dass die App es beim Hochladen wirklich benutzt, prüft tests/e2e/fortsetzen.spec.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { screenDuringUpload } from '../../src/lib/screen';

const held = new Set<object>();
let refuse = false;
let asked = 0;
let visible = true;
let begin: typeof screenDuringUpload;

const request = async () => {
  asked += 1;
  if (refuse || !visible) throw new DOMException('abgelehnt', 'NotAllowedError');
  const lock = Object.assign(new EventTarget(), {
    release: async () => {
      held.delete(lock);
      lock.dispatchEvent(new Event('release'));
    },
  });
  held.add(lock);
  return lock;
};
const wait = (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1000);
const staysOn = () => held.size > 0;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  held.clear();
  [refuse, asked, visible] = [false, 0, true];
  vi.stubGlobal('navigator', { wakeLock: { request } });
  vi.stubGlobal('document', { get visibilityState() { return visible ? 'visible' : 'hidden'; } });
  begin = (await import('../../src/lib/screen')).screenDuringUpload;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('S183 beim Hochladen', () => {
  it('bleibt der Bildschirm an, solange es vorangeht, und darf danach ausgehen', async () => {
    const screen = begin();
    expect(staysOn()).toBe(false);
    for (let second = 0; second < 60; second += 5) {
      screen.moved();
      await wait(5);
      expect(staysOn()).toBe(true);
    }
    screen.ended(true);
    await wait(0);
    expect(staysOn()).toBe(false);
    expect(held.size).toBe(0);
  });

  it('bleibt er an, bis auch das zweite von zwei gleichzeitigen fertig ist', async () => {
    const [first, second] = [begin(), begin()];
    first.moved();
    second.moved();
    await wait(1);
    first.ended(true);
    await wait(1);
    expect(staysOn()).toBe(true);
    second.ended(true);
    await wait(0);
    expect(staysOn()).toBe(false);
  });

  it('ist es schon fertig, bevor das Gerät zustimmt, bleibt nichts hängen', async () => {
    const screen = begin();
    screen.moved();
    screen.ended(true);
    await wait(1);
    expect(staysOn()).toBe(false);
  });
});

it('S184 nach einem Wechsel in eine andere App bleibt er wieder an, sobald es weitergeht', async () => {
  const screen = begin();
  screen.moved();
  await wait(1);
  visible = false;
  for (const lock of [...held]) await (lock as { release: () => Promise<void> }).release();
  screen.moved();
  await wait(1);
  expect(staysOn()).toBe(false);
  visible = true;
  screen.moved();
  await wait(1);
  expect(staysOn()).toBe(true);
});

describe('G196 das Gerät lässt den Bildschirm nicht an', () => {
  it('es lehnt ab: kein Fehler, und es wird nicht bei jedem Schritt neu gefragt', async () => {
    refuse = true;
    const screen = begin();
    for (let step = 0; step < 50; step += 1) {
      screen.moved();
      await wait(0.05);
    }
    screen.ended(true);
    expect(asked).toBe(1);
  });

  it('es kennt die Bitte nicht: kein Fehler', async () => {
    vi.stubGlobal('navigator', {});
    const screen = begin();
    screen.moved();
    await wait(1);
    screen.ended(true);
  });
});

describe('G197 es kommt nichts voran', () => {
  it('nach wenigen Sekunden ohne Fortschritt darf der Bildschirm ausgehen', async () => {
    const screen = begin();
    screen.moved();
    await wait(9);
    expect(staysOn()).toBe(true);
    await wait(2);
    expect(staysOn()).toBe(false);
  });

  it('nach einem Abbruch zählt der erste Schwung nicht, den nur das Gerät selbst annimmt, auch bei vielen Versuchen', async () => {
    begin().ended(false);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const screen = begin();
      screen.moved();
      await wait(0.3);
      screen.moved();
      await wait(1);
      expect(staysOn()).toBe(false);
      await wait(29);
      screen.ended(false);
    }
    expect(asked).toBe(0);
  });

  it('kommt danach wirklich wieder etwas an, bleibt er wieder an', async () => {
    begin().ended(false);
    const steady = begin();
    steady.moved();
    await wait(4);
    steady.moved();
    await wait(0);
    expect(staysOn()).toBe(true);
    steady.ended(false);
    const confirmed = begin();
    confirmed.arrived();
    await wait(0);
    expect(staysOn()).toBe(true);
  });
});
