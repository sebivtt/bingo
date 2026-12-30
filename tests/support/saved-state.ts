import type { Page } from '@playwright/test';

/**
 * Als läge auf dem Handy noch kein Stand (Issue #40), auch wenn die offene Seite gerade erst einen speichern will. Ohne
 * diesen Schritt hinge es vom Tempo ab, ob ohne Netz die Meldung oder der gespeicherte Stand erscheint. Gilt bis zum
 * nächsten Laden der Seite.
 */
export async function withoutSavedState(page: Page) {
  await page.evaluate(() => {
    const isState = (key: string) => key.startsWith('bingo.saved.');
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (!isState(key)) setItem.call(this, key, value);
    };
    for (const key of Object.keys(localStorage).filter(isState)) localStorage.removeItem(key);
  });
}
