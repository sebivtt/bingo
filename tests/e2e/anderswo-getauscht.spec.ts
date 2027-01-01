// Aufgabe ändern, die auf einem anderen Gerät getauscht oder verschoben wurde (Issue #168, Szenarien S157, S158, V97,
// G162–G164), in iPhone-Größe mit WebKit gegen die lokale Supabase. Toms iPad ist hier eine zweite Anmeldung an
// der Datenbank-Schnittstelle. Tom, alle Adressen und Aufgaben sind erfunden.
import { expect, test as base, type Page } from '@playwright/test';
import {
  addTasks,
  createAccount,
  createGameFor,
  fullBoard,
  latestMail,
  signedInClient,
  uniqueEmail,
  type TaskRow,
} from '../support/local-supabase';

const OFFLINE = 'Keine Verbindung. Versuch es gleich noch einmal.';
const FULL = fullBoard(3, { keyword: false });
const TYPED = 'Kopfstand mit Skiern';

// Ohne Service Worker, weil Playwright Anfragen einer von ihm gesteuerten Seite nicht zuverlässig abfängt.
const test = base.extend({ serviceWorkers: 'block' });

/** Tom hat sein Spiel in Vorbereitung am Handy offen; liefert die Kennung des Spiels und Toms iPad. */
async function openTomsGame(page: Page, tasks: TaskRow[] = FULL, size = 3) {
  const email = uniqueEmail('tom');
  const gameId = await createGameFor(await createAccount(email, 'Tom'), { size, shuffle_per_player: false });
  await addTasks(gameId, tasks);
  await page.goto('/');
  await page.getByLabel('Deine Mail-Adresse').fill(email);
  await page.getByRole('button', { name: 'Code schicken' }).click();
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(email)).code);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await page.getByRole('button', { name: /^Skiurlaub 2027/ }).click();
  await expect(cell(page, 1)).toBeVisible();
  return { gameId, ipad: await signedInClient(email) };
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const cell = (page: Page, number: number) => page.getByRole('button', { name: new RegExp(`^Feld ${number}:`) });
const dialog = (page: Page, number: number) => page.getByRole('dialog', { name: `Feld ${number}` });
const text = (page: Page) => page.getByRole('dialog').getByLabel('Aufgabe', { exact: true });
const alert = (page: Page) => page.getByRole('alert').filter({ visible: true });

/** Tom öffnet ein Feld und schreibt eine andere Aufgabe. */
async function edit(page: Page, number: number, task = TYPED) {
  await cell(page, number).click();
  await text(page).fill(task);
}

/** Tom tauscht am iPad zwei Felder des 3×3-Bretts; ist eines leer, wandert die Aufgabe dorthin. */
async function swapOnIpad({ gameId, ipad }: Awaited<ReturnType<typeof openTomsGame>>, from: number, to: number) {
  const place = (number: number) => ({ row: Math.floor((number - 1) / 3), column: (number - 1) % 3 });
  const { error } = await ipad.rpc('swap_cells', {
    game: gameId,
    from_row: place(from).row,
    from_column: place(from).column,
    to_row: place(to).row,
    to_column: place(to).column,
  });
  if (error) throw error;
}

/** Das Brett zeigt auf diesen Feldern diese Aufgaben, ohne Neuladen der Seite und ohne Meldung. */
async function expectBoard(page: Page, tasks: Record<number, string>) {
  await expect(page.getByRole('dialog')).toHaveCount(0);
  for (const [number, task] of Object.entries(tasks)) await expect(cell(page, Number(number))).toContainText(task);
  await expect(alert(page)).toHaveCount(0);
}

const isTaskQuery = (method: string, url: string) => method === 'GET' && /\/rest\/v1\/tasks\?select=id%2C/.test(url);

/**
 * Hält ab der nächsten Änderung an einer Aufgabe alles fest, was die Seite an Aufgaben nachlädt. `asked`: Sie hat
 * gefragt; `release` lässt die Antworten durch.
 */
async function holdReload(page: Page) {
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  let arrived = () => {};
  const asked = new Promise<void>((resolve) => (arrived = resolve));
  let saved = false;
  await page.route(/\/rest\/v1\/tasks/, async (route) => {
    if (!isTaskQuery(route.request().method(), route.request().url())) {
      saved = true;
      return route.fallback();
    }
    if (saved) {
      arrived();
      await held;
    }
    return route.fallback();
  });
  return { asked, release: answer };
}

test.describe('am iPad getauscht: Nach dem Speichern zeigt das Brett, was wirklich auf den Feldern steht', () => {
  test('S157 „Speichern“: Feld 5 hat den neuen Text, Feld 3 die Aufgabe von Feld 5', async ({ page }) => {
    const game = await openTomsGame(page);
    await edit(page, 3);
    await swapOnIpad(game, 3, 5);
    await button(page, 'Speichern').click();
    await expectBoard(page, { 3: 'Aufgabe 5', 5: TYPED });
  });

  test('S157 auch nach mehrmaligem Tauschen', async ({ page }) => {
    const game = await openTomsGame(page);
    await edit(page, 3);
    await swapOnIpad(game, 3, 5);
    await swapOnIpad(game, 3, 8);
    await button(page, 'Speichern').click();
    await expectBoard(page, { 3: 'Aufgabe 8', 5: TYPED, 8: 'Aufgabe 5' });
  });

  test('S158 „Speichern und weiter“: Feld 4 geht mit seiner Aufgabe auf', async ({ page }) => {
    const game = await openTomsGame(page);
    await edit(page, 3);
    await swapOnIpad(game, 3, 5);
    await button(page, 'Speichern und weiter').click();
    await expect(dialog(page, 4)).toBeVisible();
    await expect(text(page)).toHaveValue('Aufgabe 4');
    await button(page, 'Abbrechen').click();
    await expectBoard(page, { 3: 'Aufgabe 5', 4: 'Aufgabe 4', 5: TYPED });
  });

  test('S158 mit Feld 4 getauscht: Es geht mit dem eben Gespeicherten auf, nicht mit der alten Aufgabe', async ({ page }) => {
    const game = await openTomsGame(page);
    await edit(page, 3);
    await swapOnIpad(game, 3, 4);
    await button(page, 'Speichern und weiter').click();
    await expect(dialog(page, 4)).toBeVisible();
    await expect(text(page)).toHaveValue(TYPED);
    await button(page, 'Abbrechen').click();
    await expectBoard(page, { 3: 'Aufgabe 4', 4: TYPED });
  });
});

test.describe('V97 das Brett zeigt nie ein leeres Feld, auf dem eine Aufgabe steht', () => {
  for (const tap of ['Speichern', 'Speichern und weiter']) {
    test(`auch nicht, solange es nach „${tap}“ noch nachlädt`, async ({ page }) => {
      const game = await openTomsGame(page);
      const reload = await holdReload(page);
      await edit(page, 3);
      await swapOnIpad(game, 3, 4);
      await button(page, tap).click();
      await reload.asked;
      await page.waitForTimeout(500);
      await expect(page.locator('[data-cell]').filter({ hasText: 'leer' })).toHaveCount(0);
      // Feld 4 geht erst auf, wenn feststeht, was dort steht.
      await expect(dialog(page, 4)).toHaveCount(0);
      reload.release();
      if (tap === 'Speichern und weiter') {
        await expect(text(page)).toHaveValue(TYPED);
        await button(page, 'Abbrechen').click();
      }
      await expectBoard(page, { 3: 'Aufgabe 4', 4: TYPED });
    });
  }

  test('auch wenn Tom während des Nachladens abbricht und ein anderes Feld öffnet: Das bleibt offen', async ({ page }) => {
    const game = await openTomsGame(page);
    const reload = await holdReload(page);
    await edit(page, 3);
    await swapOnIpad(game, 3, 5);
    await button(page, 'Speichern und weiter').click();
    await reload.asked;
    await button(page, 'Abbrechen').click();
    await edit(page, 8, 'Schneeengel gemacht');
    reload.release();
    await page.waitForTimeout(500);
    await expect(dialog(page, 8)).toBeVisible();
    await expect(text(page)).toHaveValue('Schneeengel gemacht');
    await button(page, 'Speichern').click();
    await expectBoard(page, { 3: 'Aufgabe 5', 5: TYPED, 8: 'Schneeengel gemacht' });
  });

  test('auch wenn die Antwort auf „Speichern“ erst nach „Abbrechen“ kommt', async ({ page }) => {
    const game = await openTomsGame(page);
    await edit(page, 3);
    await swapOnIpad(game, 3, 5);
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    await page.route(/\/rest\/v1\/tasks/, async (route) => {
      if (route.request().method() === 'GET') return route.fallback();
      const response = await route.fetch();
      await held;
      await route.fulfill({ response });
    });
    await button(page, 'Speichern').click();
    await button(page, 'Abbrechen').click();
    answer();
    await expectBoard(page, { 3: 'Aufgabe 5', 5: TYPED });
  });
});

/** Hält die Antwort auf die nächste Änderung an einer Aufgabe fest; gespeichert ist sie bei `sent` schon. */
async function holdAnswer(page: Page) {
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  let arrived = () => {};
  const sent = new Promise<void>((resolve) => (arrived = resolve));
  await page.route(/\/rest\/v1\/tasks/, async (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    const response = await route.fetch();
    arrived();
    await held;
    await route.fulfill({ response });
  });
  return { sent, release: answer };
}

/** Tom wechselt kurz die App und kommt zurück; wartet, bis das Brett hinter dem Fenster neu geladen ist. */
async function returnToApp(page: Page, tasks: Record<number, string>) {
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  for (const [number, task] of Object.entries(tasks))
    await expect(page.locator('[data-cell]').nth(Number(number) - 1)).toContainText(task);
}

test.describe('bei langsamem Netz überschneiden sich Antworten (Prüfung, M1 und M2)', () => {
  test('M1 erst nach dem Speichern getauscht, das Brett lädt noch vor der Antwort neu: Es bleibt richtig', async ({ page }) => {
    const game = await openTomsGame(page);
    const answer = await holdAnswer(page);
    await edit(page, 3);
    await button(page, 'Speichern').click();
    await answer.sent;
    await swapOnIpad(game, 3, 5);
    await returnToApp(page, { 3: 'Aufgabe 5', 5: TYPED });
    answer.release();
    await expectBoard(page, { 3: 'Aufgabe 5', 5: TYPED });
  });

  test('M1 vor dem Speichern getauscht, das Brett lädt noch vor der Antwort neu: Kein Feld wird zwischendurch leer', async ({
    page,
  }) => {
    const game = await openTomsGame(page);
    const answer = await holdAnswer(page);
    await edit(page, 3);
    await swapOnIpad(game, 3, 5);
    await button(page, 'Speichern').click();
    await answer.sent;
    await returnToApp(page, { 3: 'Aufgabe 5', 5: TYPED });
    // Ab jetzt kommt beim Nachladen nichts mehr an; das Brett muss auch ohne stimmen.
    await page.route(/\/rest\/v1\/tasks\?select=id%2C/, (route) =>
      route.request().method() === 'GET' ? new Promise<void>(() => {}) : route.fallback(),
    );
    answer.release();
    await expectBoard(page, { 3: 'Aufgabe 5', 5: TYPED });
  });

  test('M2 während des Nachladens ein anderes Feld gespeichert: Die ältere Antwort überschreibt es nicht', async ({ page }) => {
    const game = await openTomsGame(page);
    await edit(page, 3);
    await swapOnIpad(game, 3, 5);
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    let arrived = () => {};
    const read = new Promise<void>((resolve) => (arrived = resolve));
    let holding = false;
    await page.route(/\/rest\/v1\/tasks/, async (route) => {
      if (route.request().method() === 'PATCH') {
        // Nur was nach dem ersten Speichern gelesen wird, ist älter als das zweite.
        holding = route.request().postData()?.includes(TYPED) ?? false;
        return route.fallback();
      }
      if (!holding) return route.fallback();
      const response = await route.fetch();
      arrived();
      await held;
      await route.fulfill({ response });
    });
    await button(page, 'Speichern').click();
    await read;
    await page.waitForTimeout(300);
    await button(page, 'Abbrechen').click();
    await edit(page, 8, 'Schneeengel gemacht');
    await button(page, 'Speichern').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    answer();
    await page.waitForTimeout(1000);
    await expectBoard(page, { 3: 'Aufgabe 5', 5: TYPED, 8: 'Schneeengel gemacht' });
  });
});

test.describe('Grenzfälle', () => {
  test('G162 am iPad auf ein leeres Feld verschoben: dort steht der neue Text, Feld 3 ist wirklich leer', async ({ page }) => {
    const game = await openTomsGame(page, FULL.filter((task) => task.text !== 'Aufgabe 5'));
    await edit(page, 3);
    await swapOnIpad(game, 3, 5);
    await button(page, 'Speichern').click();
    await expectBoard(page, { 3: 'leer', 5: TYPED });
  });

  for (const tap of ['Speichern', 'Speichern und weiter']) {
    test(`G163 nach „${tap}“ kein Netz beim Nachladen: übliche Meldung; mit Netz stimmt das Brett von selbst`, async ({
      page,
      context,
    }) => {
      const game = await openTomsGame(page);
      await edit(page, 3);
      await swapOnIpad(game, 3, 5);
      let saved = false;
      await page.route(/\/rest\/v1\/tasks/, async (route) => {
        if (route.request().method() === 'PATCH') {
          const response = await route.fetch();
          saved = true;
          return route.fulfill({ response });
        }
        if (!saved) return route.fallback();
        await context.setOffline(true);
        return route.abort('internetdisconnected');
      });
      await button(page, tap).click();
      // Mitten in der Abfrage abgerissen: Das Fenster wartet höchstens 5 Sekunden (`PATIENCE_MS`), die Meldung kommt nach
      // den üblichen Wiederholungen (rund 7 Sekunden).
      await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 6500 });
      await expect(alert(page)).toHaveText(OFFLINE, { timeout: 15_000 });
      await expect(page.locator('[data-cell]').filter({ hasText: 'leer' })).toHaveCount(0);
      await page.unroute(/\/rest\/v1\/tasks/);
      await context.setOffline(false);
      await expectBoard(page, { 3: 'Aufgabe 5', 5: TYPED });
    });
  }

  test('G164 nichts getauscht: Das Brett lädt nach dem Speichern nicht neu', async ({ page }) => {
    await openTomsGame(page);
    await edit(page, 3);
    await page.waitForTimeout(500);
    let queries = 0;
    page.on('request', (request) => {
      if (isTaskQuery(request.method(), request.url())) queries += 1;
    });
    await button(page, 'Speichern').click();
    await expectBoard(page, { 3: TYPED });
    await page.waitForTimeout(1000);
    // Einmal fragt die App ohnehin: Sie merkt sich nach jeder Änderung den Stand für unterwegs ohne Netz (#40).
    expect(queries).toBe(1);
  });

  test('am iPad verkleinert: Unter „Nicht mehr auf dem Brett“ steht die Aufgabe mit dem neuen Text', async ({ page }) => {
    const { gameId, ipad } = await openTomsGame(page, fullBoard(4, { keyword: false }), 4);
    await edit(page, 4);
    const { error } = await ipad.from('games').update({ size: 3 }).eq('id', gameId);
    if (error) throw error;
    await button(page, 'Speichern').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const parked = page.getByRole('list', { name: 'Nicht mehr auf dem Brett' });
    await expect(parked.getByRole('listitem').filter({ hasText: TYPED })).toHaveCount(1);
    await expect(alert(page)).toHaveCount(0);
  });
});
