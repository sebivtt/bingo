// Aufgabe ändern, die auf einem anderen Gerät geleert oder ersetzt wurde (Issue #150, Szenarien S148, S149, V91, V92,
// G146–G149), in iPhone-Größe mit WebKit gegen die lokale Supabase. Toms iPad ist hier ein Eingriff in die lokale
// Datenbank. Tom, alle Adressen und Aufgaben sind erfunden.
import { expect, test as base, type Page } from '@playwright/test';
import {
  addTasks,
  adminClient,
  createAccount,
  createGameFor,
  fullBoard,
  latestMail,
  startGame,
  uniqueEmail,
  type TaskRow,
} from '../support/local-supabase';

const TAKEN = 'Auf diesem Feld steht inzwischen eine andere Aufgabe.';
const STARTED = 'Das Spiel ist schon gestartet.';
const OFFLINE = 'Keine Verbindung. Versuch es gleich noch einmal.';
const FULL = fullBoard(3, { keyword: false });
const TYPED = 'Kopfstand mit Skiern';
const FROM_IPAD = 'Neu vom iPad';

// Ohne Service Worker, weil Playwright Anfragen einer von ihm gesteuerten Seite nicht zuverlässig abfängt.
const test = base.extend({ serviceWorkers: 'block' });

/** Tom hat sein Spiel in Vorbereitung am Handy offen; liefert die Kennung des Spiels. */
async function openTomsGame(page: Page, tasks: TaskRow[] = FULL, size = 3): Promise<string> {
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
  return gameId;
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const cell = (page: Page, number: number) => page.getByRole('button', { name: new RegExp(`^Feld ${number}:`) });
const dialog = (page: Page, number: number) => page.getByRole('dialog', { name: `Feld ${number}` });
const text = (page: Page) => page.getByRole('dialog').getByLabel('Aufgabe', { exact: true });
const photo = (page: Page) => page.getByRole('dialog').getByLabel('Foto', { exact: true });
const dialogAlert = (page: Page) => page.getByRole('dialog').getByRole('alert');
const alert = (page: Page) => page.getByRole('alert').filter({ visible: true });

/** Tom öffnet ein Feld, schreibt eine andere Aufgabe und wählt als Nachweis „Foto“. */
async function edit(page: Page, number: number, task = TYPED) {
  await cell(page, number).click();
  await text(page).fill(task);
  await photo(page).check();
}

/** Tom leert am iPad das Feld mit dieser Aufgabe. */
async function clearOnIpad(gameId: string, task: string) {
  const { data, error } = await adminClient().from('tasks').delete().eq('game_id', gameId).eq('text', task).select('id');
  if (error) throw error;
  expect(data).toHaveLength(1);
}

/** Tom trägt am iPad auf Feld 3 etwas anderes ein. */
const fillOnIpad = (gameId: string) => addTasks(gameId, [{ row_index: 0, column_index: 2, text: FROM_IPAD }]);

/** Tom ändert am iPad die Größe des Bretts. */
async function resizeOnIpad(gameId: string, size: number) {
  const { error } = await adminClient().from('games').update({ size }).eq('id', gameId);
  if (error) throw error;
}

type Stored = { row_index: number | null; column_index: number | null; text: string; proof_types: string[] };

async function stored(gameId: string): Promise<Stored[]> {
  const { data, error } = await adminClient()
    .from('tasks')
    .select('row_index, column_index, text, proof_types')
    .eq('game_id', gameId)
    .order('text');
  if (error) throw error;
  return data as Stored[];
}

const on = (tasks: Stored[], row: number, column: number) =>
  tasks.filter((task) => task.row_index === row && task.column_index === column);

/** Tom wechselt kurz die App und kommt zurück; wartet, bis das Brett neu geladen ist. */
async function returnToApp(page: Page) {
  const reloaded = page.waitForResponse(
    (response) => response.request().method() === 'GET' && /\/rest\/v1\/tasks\?select=id%2C/.test(response.url()),
  );
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await reloaded;
  await page.waitForTimeout(500);
}

/** Meldung im offenen Fenster, Toms Eingaben stehen noch da, und die Aufgabe vom iPad ist unberührt. */
async function expectTaken(page: Page, gameId: string) {
  await expect(dialogAlert(page)).toHaveText(TAKEN);
  await expect(text(page)).toHaveValue(TYPED);
  await expect(photo(page)).toBeChecked();
  const tasks = await stored(gameId);
  expect(on(tasks, 0, 2).map((task) => task.text)).toEqual([FROM_IPAD]);
  expect(tasks.filter((task) => task.text === TYPED)).toEqual([]);
}

/** Nach dem Schließen zeigt das Brett ohne neu zu laden die Aufgabe vom iPad. */
async function expectIpadTaskAfterClosing(page: Page) {
  await button(page, 'Abbrechen').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(cell(page, 3)).toContainText(FROM_IPAD);
  await expect(alert(page)).toHaveCount(0);
}

test.describe('am iPad geleert, das Feld ist noch frei: Das Eingetippte wird dort gespeichert', () => {
  test('S148 „Speichern“: Feld 3 hat den neuen Text und Nachweis, auch nach dem Neuladen', async ({ page }) => {
    const gameId = await openTomsGame(page);
    await edit(page, 3);
    await clearOnIpad(gameId, 'Aufgabe 3');
    await button(page, 'Speichern').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(cell(page, 3)).toContainText(TYPED);
    await expect(alert(page)).toHaveCount(0);
    const tasks = await stored(gameId);
    expect(tasks).toHaveLength(9);
    expect(on(tasks, 0, 2)).toMatchObject([{ text: TYPED, proof_types: ['photo'] }]);
    await page.reload();
    await page.getByRole('button', { name: /^Skiurlaub 2027/ }).click();
    await expect(cell(page, 3)).toContainText(TYPED);
  });

  test('S148 bei 6×6 kommt auch das Stichwort mit', async ({ page }) => {
    const gameId = await openTomsGame(page, [{ row_index: 0, column_index: 2, text: 'Aufgabe 3', keyword: 'Drei' }], 6);
    await cell(page, 3).click();
    await text(page).fill(TYPED);
    await page.getByRole('dialog').getByLabel('Stichwort').fill('Kopf');
    await clearOnIpad(gameId, 'Aufgabe 3');
    await button(page, 'Speichern').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(cell(page, 3)).toContainText('Kopf');
    const { data } = await adminClient().from('tasks').select('text, keyword').eq('game_id', gameId);
    expect(data).toEqual([{ text: TYPED, keyword: 'Kopf' }]);
  });

  test('S149 „Speichern und weiter“: gespeichert, und Feld 4 geht auf', async ({ page }) => {
    const gameId = await openTomsGame(page);
    await edit(page, 3);
    await clearOnIpad(gameId, 'Aufgabe 3');
    await button(page, 'Speichern und weiter').click();
    await expect(dialog(page, 4)).toBeVisible();
    await expect(dialogAlert(page)).toHaveCount(0);
    await expect(text(page)).toHaveValue('Aufgabe 4');
    expect(on(await stored(gameId), 0, 2)).toMatchObject([{ text: TYPED, proof_types: ['photo'] }]);
  });

  test('S148 auch wenn Tom vor dem Speichern kurz die App wechselt', async ({ page }) => {
    const gameId = await openTomsGame(page);
    await edit(page, 3);
    await clearOnIpad(gameId, 'Aufgabe 3');
    await returnToApp(page);
    await expect(text(page)).toHaveValue(TYPED);
    await button(page, 'Speichern').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(cell(page, 3)).toContainText(TYPED);
    expect(await stored(gameId)).toHaveLength(9);
  });
});

test.describe('am iPad steht dort inzwischen eine andere Aufgabe: Sie bleibt, und die Meldung sagt es', () => {
  test('V91 geleert und neu gefüllt; nach dem Schließen zeigt das Brett die Aufgabe vom iPad', async ({ page }) => {
    const gameId = await openTomsGame(page);
    await edit(page, 3);
    await clearOnIpad(gameId, 'Aufgabe 3');
    await fillOnIpad(gameId);
    await button(page, 'Speichern').click();
    await expectTaken(page, gameId);
    await expectIpadTaskAfterClosing(page);
  });

  test('V92 das Feld war am Handy leer', async ({ page }) => {
    const gameId = await openTomsGame(page, FULL.filter((task) => task.text !== 'Aufgabe 3'));
    await edit(page, 3);
    await fillOnIpad(gameId);
    await button(page, 'Speichern und weiter').click();
    await expectTaken(page, gameId);
    await expectIpadTaskAfterClosing(page);
  });

  for (const [name, tasks] of [
    ['V91', FULL],
    ['V92', FULL.filter((task) => task.text !== 'Aufgabe 3')],
  ] as const) {
    test(`${name} auch beim zweiten Tippen und nach einem Wechsel der App wird nichts überschrieben`, async ({ page }) => {
      const gameId = await openTomsGame(page, [...tasks]);
      await edit(page, 3);
      if (name === 'V91') await clearOnIpad(gameId, 'Aufgabe 3');
      await fillOnIpad(gameId);
      await returnToApp(page);
      await button(page, 'Speichern').click();
      await expectTaken(page, gameId);
      await page.waitForTimeout(500);
      await button(page, 'Speichern').click();
      await page.waitForTimeout(500);
      await expectTaken(page, gameId);
      await expectIpadTaskAfterClosing(page);
    });
  }

  test('V91 „Feld leeren“ löscht nach einem Wechsel der App nicht die Aufgabe vom iPad (Prüfung, Befund 4)', async ({ page }) => {
    const gameId = await openTomsGame(page);
    await cell(page, 3).click();
    await clearOnIpad(gameId, 'Aufgabe 3');
    await fillOnIpad(gameId);
    await returnToApp(page);
    await button(page, 'Feld leeren').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(cell(page, 3)).toContainText(FROM_IPAD);
    expect(on(await stored(gameId), 0, 2).map((task) => task.text)).toEqual([FROM_IPAD]);
  });

  test('V91 kommt die Antwort erst nach „Abbrechen“, steht die Meldung mit der Nummer des Felds am Brett', async ({ page }) => {
    const gameId = await openTomsGame(page);
    await edit(page, 3);
    await clearOnIpad(gameId, 'Aufgabe 3');
    await fillOnIpad(gameId);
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
    await expect(alert(page)).toHaveText(`Feld 3: ${TAKEN}`);
    await expect(cell(page, 3)).toContainText(FROM_IPAD);
  });
});

test.describe('Grenzfälle', () => {
  test('G146 nach dem Leeren am iPad gestartet: „Das Spiel ist schon gestartet.“, nichts wird gespeichert', async ({ page }) => {
    const gameId = await openTomsGame(page);
    await edit(page, 3);
    await clearOnIpad(gameId, 'Aufgabe 3');
    await fillOnIpad(gameId);
    const before = await stored(gameId);
    await startGame(gameId);
    await button(page, 'Speichern').click();
    await expect(dialogAlert(page)).toHaveText(STARTED);
    await expect(text(page)).toHaveValue(TYPED);
    expect(await stored(gameId)).toEqual(before);
  });

  test('G147 kein Netz: Meldung, das Eingetippte bleibt; mit Netz klappt es', async ({ page, context }) => {
    const gameId = await openTomsGame(page);
    await edit(page, 3);
    await clearOnIpad(gameId, 'Aufgabe 3');
    await context.setOffline(true);
    await button(page, 'Speichern').click();
    await expect(dialogAlert(page)).toHaveText(OFFLINE);
    await expect(text(page)).toHaveValue(TYPED);
    await context.setOffline(false);
    await button(page, 'Speichern').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(on(await stored(gameId), 0, 2)).toMatchObject([{ text: TYPED, proof_types: ['photo'] }]);
  });

  test('G147 nur die Antwort geht verloren, Tom tippt noch einmal: Die Aufgabe steht genau einmal da', async ({ page }) => {
    const gameId = await openTomsGame(page);
    await edit(page, 3);
    await clearOnIpad(gameId, 'Aufgabe 3');
    let lost = false;
    await page.route(/\/rest\/v1\/tasks/, async (route) => {
      if (lost || route.request().method() !== 'POST') return route.fallback();
      lost = true;
      await route.fetch();
      return route.abort('internetdisconnected');
    });
    await button(page, 'Speichern').click();
    // Je nachdem, ob die App gleich nachsehen kann, klappt es sofort oder beim zweiten Tippen.
    // Das Brett dahinter kann die Aufgabe schon zeigen, bevor das Fenster zugeht (Issue #185).
    await expect.poll(async () => (await dialogAlert(page).isVisible()) || !(await dialog(page, 3).isVisible())).toBe(true);
    expect(lost).toBe(true);
    if (await dialogAlert(page).isVisible()) await button(page, 'Speichern').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(cell(page, 3)).toContainText(TYPED);
    const tasks = await stored(gameId);
    expect(tasks).toHaveLength(9);
    expect(tasks.filter((task) => task.text === TYPED)).toHaveLength(1);
  });

  test('G147 beim Füllen geht nur die Antwort verloren, dann ist das Netz zurück: Das Fenster kennt seine eigene Aufgabe (Prüfung, Befund 2)', async ({
    page,
    context,
  }) => {
    const gameId = await openTomsGame(page, FULL.filter((task) => task.text !== 'Aufgabe 3'));
    await edit(page, 3);
    await page.route(
      /\/rest\/v1\/tasks/,
      async (route) => {
        await route.fetch();
        await context.setOffline(true);
        await route.abort('internetdisconnected');
      },
      { times: 1 },
    );
    await button(page, 'Speichern').click();
    await expect(dialogAlert(page)).toHaveText(OFFLINE);
    await context.setOffline(false);
    await expect(button(page, 'Feld leeren')).toBeVisible();
    await expect(page.getByText('Steht schon auf Feld 3.')).toHaveCount(0);
    await button(page, 'Speichern').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect((await stored(gameId)).filter((task) => task.text === TYPED)).toHaveLength(1);
  });

  test('G148 am iPad verkleinert, die Aufgabe steht unter „Nicht mehr auf dem Brett“: dort geändert, keine zweite', async ({ page }) => {
    const gameId = await openTomsGame(page, fullBoard(4, { keyword: false }), 4);
    await edit(page, 4);
    await resizeOnIpad(gameId, 3);
    await button(page, 'Speichern').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(alert(page)).toHaveCount(0);
    const tasks = await stored(gameId);
    expect(tasks).toHaveLength(16);
    expect(tasks.filter((task) => task.text === TYPED)).toMatchObject([{ row_index: null, column_index: null }]);
  });

  test('G148 auch nach einem Wechsel der App entsteht keine zweite (Prüfung, Befund 4)', async ({ page }) => {
    const gameId = await openTomsGame(page, fullBoard(4, { keyword: false }), 4);
    await edit(page, 4);
    await resizeOnIpad(gameId, 3);
    await returnToApp(page);
    await button(page, 'Speichern').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const tasks = await stored(gameId);
    expect(tasks).toHaveLength(16);
    expect(tasks.filter((task) => task.text === TYPED)).toMatchObject([{ row_index: null, column_index: null }]);
  });

  test('G149 geleert und dann verkleinert, das Feld gibt es nicht mehr: Meldung, nichts gespeichert, der Text bleibt', async ({
    page,
  }) => {
    const gameId = await openTomsGame(page, fullBoard(4, { keyword: false }), 4);
    await edit(page, 4);
    await clearOnIpad(gameId, 'Aufgabe 4');
    await resizeOnIpad(gameId, 3);
    await button(page, 'Speichern').click();
    // Seit Issue #185 (G177) nennt die Meldung den Grund.
    await expect(dialogAlert(page)).toHaveText('Dieses Feld gibt es nicht mehr. Das Brett ist jetzt kleiner.');
    await expect(text(page)).toHaveValue(TYPED);
    expect((await stored(gameId)).filter((task) => task.text === TYPED)).toEqual([]);
  });
});
