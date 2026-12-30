// Hilfen für die Warteschlange ohne Netz (Issue #41): was auf dem Handy liegt und wie sich das Gerät verhält.
import type { BrowserContext, Page } from '@playwright/test';

/** Was in der Warteschlange auf dem Handy liegt: je Eintrag seine Art, dazu, wie viele Dateien. */
export async function waitingOnPhone(page: Page): Promise<{ kinds: string[]; files: number }> {
  return page.evaluate(async () => {
    // Nie selbst anlegen: Eine leere Datenbank fände die App sonst schon vor.
    if (!(await indexedDB.databases()).some(({ name }) => name === 'bingo')) return { kinds: [], files: 0 };
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('bingo');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const read = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const stores = db.transaction(['entries', 'files']);
    const entries = (await read(stores.objectStore('entries').getAll())) as { kind: string }[];
    const files = await read(stores.objectStore('files').count());
    db.close();
    return { kinds: entries.map(({ kind }) => kind).sort(), files };
  });
}

/** Das Teilen-Menü des Geräts; merkt sich die Dateien. `cancel`: Man schließt es, ohne etwas zu tun. */
export async function fakeShareMenu(target: Page | BrowserContext): Promise<void> {
  await target.addInitScript(() => {
    const menu = { files: [] as { name: string; type: string; size: number }[], cancel: false };
    Object.assign(window, { shareMenu: menu });
    Object.defineProperty(Navigator.prototype, 'canShare', { configurable: true, value: () => true });
    Object.defineProperty(Navigator.prototype, 'share', {
      configurable: true,
      value: async ({ files }: { files: File[] }) => {
        if (menu.cancel) throw new DOMException('abgebrochen', 'AbortError');
        menu.files.push(...files.map(({ name, type, size }) => ({ name, type, size })));
      },
    });
  });
}

type ShareMenu = { files: { name: string; type: string; size: number }[]; cancel: boolean };
/** Was über das Teilen-Menü gesichert wurde. */
export const sharedFiles = (page: Page) => page.evaluate(() => (window as unknown as { shareMenu: ShareMenu }).shareMenu.files);
/** Beim nächsten Mal schließt man das Teilen-Menü, ohne zu sichern, oder wieder nicht. */
export const cancelSharing = (page: Page, cancel: boolean) =>
  page.evaluate((value) => {
    (window as unknown as { shareMenu: ShareMenu }).shareMenu.cancel = value;
  }, cancel);

/** Ab jetzt ist auf dem Handy kein Platz mehr für die Warteschlange. */
export const fillPhone = (page: Page) =>
  page.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('voll', 'QuotaExceededError');
    };
  });

/** Wie das Gerät auf die Bitte antwortet, die Warteschlange zu behalten; zählt mit, wie oft es gefragt wurde. */
export async function answerPersist(target: Page | BrowserContext, how: 'ja' | 'nein' | 'unbekannt' | 'Fehler'): Promise<void> {
  await target.addInitScript((answer) => {
    Object.assign(window, { persistAsked: 0 });
    if (answer === 'unbekannt') {
      Object.defineProperty(StorageManager.prototype, 'persist', { configurable: true, value: undefined });
      return;
    }
    Object.defineProperty(StorageManager.prototype, 'persist', {
      configurable: true,
      value: async () => {
        (window as unknown as { persistAsked: number }).persistAsked += 1;
        if (answer === 'Fehler') throw new TypeError('gesperrt');
        return answer === 'ja';
      },
    });
  }, how);
}

/** Wie oft die App das Gerät gebeten hat. */
export const persistAsked = (page: Page) => page.evaluate(() => (window as unknown as { persistAsked: number }).persistAsked);
