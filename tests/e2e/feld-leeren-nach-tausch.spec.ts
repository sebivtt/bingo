// „Feld leeren“, nachdem die Aufgabe auf einem anderen Gerät getauscht oder verschoben wurde (Issue #173, Szenarien S161,
// S162, V99, G167–G170), in iPhone-Größe mit WebKit gegen die lokale Supabase. Tom und alle Aufgaben sind erfunden.
import { expect, type Page } from '@playwright/test';
import { adminClient, fullBoard } from '../support/local-supabase';
import { OFFLINE, alert, button, cell, cells, dialog, must, openGame, storedTask, test, type OpenGame } from '../support/stand';

const FULL = fullBoard(3, { keyword: false });

/** Tom tauscht am iPad zwei Felder des 3×3-Bretts; ist eines leer, wandert die Aufgabe dorthin. */
async function swapOnIpad({ gameId, people }: OpenGame, from: number, to: number) {
  const place = (number: number) => ({ row: Math.floor((number - 1) / 3), column: (number - 1) % 3 });
  await must(
    people.Tom.ipad.rpc('swap_cells', {
      game: gameId,
      from_row: place(from).row,
      from_column: place(from).column,
      to_row: place(to).row,
      to_column: place(to).column,
    }),
  );
}

/** Auf dem Brett steht auf Feld 3 die Aufgabe von Feld 5, und Feld 5 ist leer; auch in der Datenbank. */
async function expectSwappedAndCleared(page: Page, { gameId }: OpenGame) {
  await expect(dialog(page)).toHaveCount(0);
  await expect(cell(page, 3)).toContainText('Aufgabe 5');
  await expect(cell(page, 5)).toHaveAccessibleName(/leer/);
  await expect(alert(page)).toHaveCount(0);
  expect(await storedTask(gameId, 0, 2)).toBe('Aufgabe 5');
  expect(await storedTask(gameId, 1, 1)).toBeNull();
  const { count } = await adminClient().from('tasks').select('id', { count: 'exact', head: true }).eq('game_id', gameId);
  expect(count).toBe(8);
}

const isTaskQuery = (method: string, url: string) => method === 'GET' && /\/rest\/v1\/tasks\?select=id%2C/.test(url);

test('S161, V99 getauscht: Auf Feld 3 steht danach die Aufgabe von Feld 5, und Feld 5 ist leer', async ({ page }) => {
  const game = await openGame(page);
  await cell(page, 3).click();
  await swapOnIpad(game, 3, 5);
  await button(page, 'Feld leeren').click();
  await expectSwappedAndCleared(page, game);
});

test('S161 bis das Brett neu geladen ist, bleibt das Fenster offen, und kein Feld sieht falsch leer aus', async ({ page }) => {
  const game = await openGame(page);
  await page.waitForTimeout(500);
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  let asked = false;
  await page.route(/\/rest\/v1\/tasks/, async (route) => {
    if (!isTaskQuery(route.request().method(), route.request().url())) return route.fallback();
    asked = true;
    await held;
    return route.fallback();
  });
  await cell(page, 3).click();
  await swapOnIpad(game, 3, 5);
  await button(page, 'Feld leeren').click();
  await expect.poll(() => asked).toBe(true);
  await page.waitForTimeout(500);
  await expect(dialog(page)).toBeVisible();
  await expect(cells(page).filter({ hasText: 'leer' })).toHaveCount(0);
  answer();
  await expectSwappedAndCleared(page, game);
});

test('S162 auf ein leeres Feld verschoben: Danach sind beide leer', async ({ page }) => {
  const game = await openGame(page, { tasks: FULL.filter((task) => task.text !== 'Aufgabe 5') });
  await cell(page, 3).click();
  await swapOnIpad(game, 3, 5);
  await button(page, 'Feld leeren').click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(cell(page, 3)).toHaveAccessibleName(/leer/);
  await expect(cell(page, 5)).toHaveAccessibleName(/leer/);
  await expect(alert(page)).toHaveCount(0);
});

test('G167 gleich danach „Abbrechen“, die Antwort kommt später: Das Brett stimmt trotzdem von selbst', async ({ page }) => {
  const game = await openGame(page);
  await cell(page, 3).click();
  await swapOnIpad(game, 3, 5);
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route(/\/rest\/v1\/tasks/, async (route) => {
    if (route.request().method() !== 'DELETE') return route.fallback();
    const response = await route.fetch();
    await held;
    await route.fulfill({ response });
  });
  await button(page, 'Feld leeren').click();
  await button(page, 'Abbrechen').click();
  answer();
  await expectSwappedAndCleared(page, game);
});

test('G168 beim Nachladen fehlt das Netz: übliche Meldung, das Fenster geht zu; mit Netz stimmt das Brett von selbst', async ({
  page,
  context,
}) => {
  const game = await openGame(page);
  await cell(page, 3).click();
  await swapOnIpad(game, 3, 5);
  let cleared = false;
  await page.route(/\/rest\/v1\/tasks/, async (route) => {
    if (route.request().method() === 'DELETE') {
      const response = await route.fetch();
      cleared = true;
      return route.fulfill({ response });
    }
    if (!cleared) return route.fallback();
    await context.setOffline(true);
    return route.abort('internetdisconnected');
  });
  await button(page, 'Feld leeren').click();
  // Höchstens 5 Sekunden (`PATIENCE_MS`); die Meldung kommt nach den üblichen Wiederholungen (rund 7 Sekunden).
  await expect(dialog(page)).toHaveCount(0, { timeout: 6500 });
  await expect(alert(page)).toHaveText(OFFLINE, { timeout: 15_000 });
  await page.unroute(/\/rest\/v1\/tasks/);
  await context.setOffline(false);
  await expectSwappedAndCleared(page, game);
});

test('G169 nichts getauscht: Es wird nicht zusätzlich neu geladen', async ({ page }) => {
  await openGame(page);
  await cell(page, 3).click();
  await page.waitForTimeout(500);
  let queries = 0;
  page.on('request', (request) => {
    if (isTaskQuery(request.method(), request.url())) queries += 1;
  });
  await button(page, 'Feld leeren').click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(cell(page, 3)).toHaveAccessibleName(/leer/);
  await page.waitForTimeout(1000);
  // Einmal fragt die App nach jeder Änderung ohnehin (#40).
  expect(queries).toBe(1);
});

test('G170 die Aufgabe liegt inzwischen unter „Nicht mehr auf dem Brett“: Sie ist danach auch dort weg', async ({ page }) => {
  const { gameId, people } = await openGame(page, { size: 4 });
  await cell(page, 4).click();
  await must(people.Tom.ipad.from('games').update({ size: 3 }).eq('id', gameId));
  await button(page, 'Feld leeren').click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(cells(page)).toHaveCount(9);
  const parked = page.getByRole('list', { name: 'Nicht mehr auf dem Brett' });
  await expect(parked.getByRole('listitem')).toHaveCount(6);
  await expect(parked).not.toContainText(/Aufgabe 4(?!\d)/);
  await expect(alert(page)).toHaveCount(0);
});
