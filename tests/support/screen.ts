// Erfundenes „Bildschirm anlassen“ des Geräts (Issue #74): merkt sich, ob der Bildschirm gerade an bleiben muss. Ob ein
// echtes iPhone sich daran hält, zeigt nur ein echtes iPhone.
import type { Page } from '@playwright/test';

type Screen = { locks: Set<EventTarget>; asked: number; refuse: boolean; hidden: boolean };
type WithScreen = { screenLock: Screen };

/** Setzt es ein; vor dem Laden der Seite aufrufen. `refuse`: Das Gerät lehnt ab, z. B. im Stromsparmodus. */
export async function fakeScreen(page: Page, how: 'geht' | 'lehnt ab' | 'unbekannt' = 'geht'): Promise<void> {
  await page.addInitScript((answer) => {
    const screen: Screen = { locks: new Set(), asked: 0, refuse: answer === 'lehnt ab', hidden: false };
    Object.assign(window, { screenLock: screen });
    class Lock extends EventTarget {
      released = false;
      async release() {
        this.released = true;
        if (screen.locks.delete(this)) this.dispatchEvent(new Event('release'));
      }
    }
    const wakeLock = {
      request: async () => {
        screen.asked += 1;
        if (screen.refuse || screen.hidden) throw new DOMException('abgelehnt', 'NotAllowedError');
        const lock = new Lock();
        screen.locks.add(lock);
        return lock;
      },
    };
    Object.defineProperty(Navigator.prototype, 'wakeLock', { configurable: true, value: answer === 'unbekannt' ? undefined : wakeLock });
    Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get: () => (screen.hidden ? 'hidden' : 'visible') });
  }, how);
}

/** Ob der Bildschirm gerade an bleiben muss. */
export const staysOn = (page: Page) => page.evaluate(() => (window as unknown as WithScreen).screenLock.locks.size > 0);
/** Wie oft die App das Gerät gebeten hat. */
export const timesAsked = (page: Page) => page.evaluate(() => (window as unknown as WithScreen).screenLock.asked);

/** In eine andere App wechseln; das Gerät gibt den Bildschirm dabei von selbst frei. */
export const leaveApp = (page: Page) =>
  page.evaluate(async () => {
    const { screenLock } = window as unknown as WithScreen;
    screenLock.hidden = true;
    for (const lock of [...screenLock.locks]) await (lock as unknown as { release: () => Promise<void> }).release();
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  });

/** Und zurück. */
export const returnFromOtherApp = (page: Page) =>
  page.evaluate(() => {
    (window as unknown as WithScreen).screenLock.hidden = false;
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  });
