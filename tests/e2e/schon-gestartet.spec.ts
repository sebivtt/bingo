// „Das Spiel ist schon gestartet.“ bleibt stehen (Issue #80, Szenarien S126, S127, V80, G124–G126), in iPhone-Größe mit
// WebKit gegen die lokale Supabase. Tom, alle Adressen und Aufgaben sind erfunden.
import { expect, test as base, type Page } from '@playwright/test';
import {
  addTasks,
  adminClient,
  createAccount,
  createGameFor,
  endGame,
  fullBoard,
  latestMail,
  startGame,
  uniqueEmail,
  type TaskRow,
} from '../support/local-supabase';
import { closeSettings, openSettings } from '../support/settings';

const STARTED = 'Das Spiel ist schon gestartet.';
const OVER = 'Dieses Spiel ist schon vorbei.';
const OFFLINE = 'Keine Verbindung. Versuch es gleich noch einmal.';
const FAILED = 'Das hat nicht geklappt. Versuch es gleich noch einmal.';
const PARKED: TaskRow = { row_index: null, column_index: null, text: 'Glühwein getrunken' };

// Ohne Service Worker, weil Playwright Anfragen einer von ihm gesteuerten Seite nicht zuverlässig abfängt.
const test = base.extend({ serviceWorkers: 'block' });

/** Tom hat sein 3×3-Spiel in Vorbereitung am Handy offen; liefert die Kennung des Spiels. */
async function openTomsGame(page: Page, tasks: TaskRow[] = fullBoard(3, { keyword: false })): Promise<string> {
  const email = uniqueEmail('tom');
  const gameId = await createGameFor(await createAccount(email, 'Tom'), { size: 3, shuffle_per_player: false });
  await addTasks(gameId, tasks);
  await page.goto('/');
  await page.getByLabel('Deine Mail-Adresse').fill(email);
  await page.getByRole('button', { name: 'Code schicken' }).click();
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(email)).code);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await page.getByRole('button', { name: /^Skiurlaub 2027/ }).click();
  await expect(cell(page, 1)).toContainText('Aufgabe 1');
  return gameId;
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const cell = (page: Page, number: number) => page.getByRole('button', { name: new RegExp(`^Feld ${number}:`) });
const card = (page: Page) => page.getByRole('dialog');
const alert = (page: Page) => page.getByRole('alert').filter({ visible: true });

/** Tom tauscht Feld 1 mit Feld 2. */
async function swap(page: Page) {
  await cell(page, 1).click();
  await button(page, 'Tauschen').click();
  await cell(page, 2).click();
}

/** Alle Aufgaben mit Feld und Nachweis, wie sie gespeichert sind. */
async function stored(gameId: string) {
  const { data, error } = await adminClient()
    .from('tasks')
    .select('id, row_index, column_index, text, proof_types')
    .eq('game_id', gameId)
    .order('id');
  if (error) throw error;
  return data;
}

/** Das gestartete Spiel samt Meldung, auch nach einer Sekunde noch, und ohne zu rollen. */
async function expectRunningGame(page: Page, message = STARTED) {
  await expect(page.getByRole('tab', { name: 'Brett' })).toBeVisible();
  await page.waitForTimeout(1000);
  await expect(page.getByText(message, { exact: true })).toHaveCount(1);
  await expect(page.getByText(message, { exact: true })).toBeInViewport();
  await expect(page.getByText('von 9 erledigt')).toBeVisible();
  await expect(alert(page)).toHaveCount(0);
}

test.describe('auf dem iPad gestartet: die Meldung bleibt stehen, und die Seite zeigt das laufende Spiel', () => {
  test('S126, V80 Tom tauscht zwei Felder', async ({ page }) => {
    const gameId = await openTomsGame(page);
    const before = await stored(gameId);
    await startGame(gameId);
    await swap(page);
    await expectRunningGame(page);
    await expect(cell(page, 1)).toContainText('Aufgabe 1');
    expect(await stored(gameId)).toEqual(before);
  });

  test('S127, V80 Tom holt eine Aufgabe aus „Nicht mehr auf dem Brett“ zurück', async ({ page }) => {
    const gameId = await openTomsGame(page, [...fullBoard(3, { keyword: false }).slice(0, 8), PARKED]);
    await addTasks(gameId, [{ row_index: 2, column_index: 2, text: 'Neu vom iPad' }]);
    const before = await stored(gameId);
    await startGame(gameId);
    await button(page, 'Zurückholen').click();
    await expectRunningGame(page);
    await expect(cell(page, 9)).toContainText('Neu vom iPad');
    expect(await stored(gameId)).toEqual(before);
  });

  test('S127, V80, G126 Tom füllt ein leeres Feld: Meldung im Fenster, sein Text bleibt lesbar, bis er schließt', async ({ page }) => {
    const gameId = await openTomsGame(page, fullBoard(3, { keyword: false }).slice(0, 8));
    await cell(page, 9).click();
    await card(page).getByLabel('Aufgabe', { exact: true }).fill('Kopfstand mit Skiern');
    await addTasks(gameId, [{ row_index: 2, column_index: 2, text: 'Neu vom iPad' }]);
    const before = await stored(gameId);
    await startGame(gameId);
    await button(page, 'Speichern').click();
    await expect(card(page).getByRole('alert')).toHaveText(STARTED);
    await page.waitForTimeout(1000);
    await expect(card(page).getByRole('alert')).toHaveText(STARTED);
    await expect(card(page).getByLabel('Aufgabe', { exact: true })).toHaveValue('Kopfstand mit Skiern');
    await button(page, 'Abbrechen').click();
    await expectRunningGame(page);
    await expect(cell(page, 9)).toContainText('Neu vom iPad');
    expect(await stored(gameId)).toEqual(before);
  });

  test('S127, V80 Tom ändert den Nachweis eines gefüllten Felds', async ({ page }) => {
    const gameId = await openTomsGame(page);
    const before = await stored(gameId);
    await cell(page, 3).click();
    await card(page).getByLabel('Foto', { exact: true }).check();
    await startGame(gameId);
    await button(page, 'Speichern').click();
    await expect(card(page).getByRole('alert')).toHaveText(STARTED);
    await button(page, 'Abbrechen').click();
    await expectRunningGame(page);
    expect(await stored(gameId)).toEqual(before);
  });

  test('S127, V80 Tom leert ein Feld', async ({ page }) => {
    const gameId = await openTomsGame(page);
    const before = await stored(gameId);
    await cell(page, 3).click();
    await startGame(gameId);
    await button(page, 'Feld leeren').click();
    await expect(card(page).getByRole('alert')).toHaveText(STARTED);
    await button(page, 'Abbrechen').click();
    await expectRunningGame(page);
    await expect(cell(page, 3)).toContainText('Aufgabe 3');
    expect(await stored(gameId)).toEqual(before);
  });

  test('nach der Meldung im Fenster führt auch „Tauschen“ zum laufenden Spiel', async ({ page }) => {
    const gameId = await openTomsGame(page);
    await cell(page, 3).click();
    await startGame(gameId);
    await button(page, 'Feld leeren').click();
    await expect(card(page).getByRole('alert')).toHaveText(STARTED);
    await button(page, 'Tauschen').click();
    await expectRunningGame(page);
  });

  test('G126 Tom wechselt bei offener Meldung kurz die App: Fenster und Text bleiben, danach das laufende Spiel (Prüfung, M1)', async ({
    page,
  }) => {
    const gameId = await openTomsGame(page);
    await cell(page, 3).click();
    await card(page).getByLabel('Aufgabe', { exact: true }).fill('Kopfstand mit Skiern');
    await card(page).getByLabel('Foto', { exact: true }).check();
    await startGame(gameId);
    await button(page, 'Speichern').click();
    await expect(card(page).getByRole('alert')).toHaveText(STARTED);
    const checked = page.waitForResponse((response) => response.url().includes('/rest/v1/games'));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await checked;
    await page.waitForTimeout(1000);
    await expect(card(page).getByRole('alert')).toHaveText(STARTED);
    await expect(card(page).getByLabel('Aufgabe', { exact: true })).toHaveValue('Kopfstand mit Skiern');
    await button(page, 'Abbrechen').click();
    await expectRunningGame(page);
  });

  test('die Ablehnung kommt erst an, wenn die Seite schon beim laufenden Spiel ist: Meldung trotzdem (Prüfung, M1)', async ({ page }) => {
    const gameId = await openTomsGame(page);
    await startGame(gameId);
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    await page.route(/\/rest\/v1\/rpc\/swap_cells/, async (route) => {
      const response = await route.fetch();
      await held;
      await route.fulfill({ response });
    });
    await swap(page);
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(page.getByRole('tab', { name: 'Brett' })).toBeVisible();
    answer();
    await expect(page.getByText(STARTED, { exact: true })).toBeVisible();
    await expectRunningGame(page);
  });

  test('S127 die Aufgabe wurde auf dem iPad vor dem Start ersetzt: dieselbe Meldung beim Füllen (Prüfung, M2)', async ({ page }) => {
    const gameId = await openTomsGame(page);
    await cell(page, 3).click();
    await card(page).getByLabel('Aufgabe', { exact: true }).fill('Kopfstand mit Skiern');
    await adminClient().from('tasks').delete().eq('game_id', gameId).eq('text', 'Aufgabe 3');
    await addTasks(gameId, [{ row_index: 0, column_index: 2, text: 'Neu vom iPad' }]);
    await startGame(gameId);
    await button(page, 'Speichern').click();
    await expect(card(page).getByRole('alert')).toHaveText(STARTED);
    await button(page, 'Abbrechen').click();
    await expectRunningGame(page);
    await expect(cell(page, 3)).toContainText('Neu vom iPad');
  });

  test('S126 das Brett wurde auf dem iPad vor dem Start auf beiden Feldern geleert: dieselbe Meldung beim Tauschen (Prüfung, M2)', async ({
    page,
  }) => {
    const gameId = await openTomsGame(page);
    await adminClient().from('tasks').delete().eq('game_id', gameId).in('text', ['Aufgabe 1', 'Aufgabe 2']);
    await startGame(gameId);
    await swap(page);
    await expect(page.getByRole('tab', { name: 'Brett' })).toBeVisible();
    await expect(page.getByText(STARTED, { exact: true })).toBeInViewport();
  });

  test('derselbe Satz in den Einstellungen, wenn Tom dort die Größe ändert (Prüfung, G1)', async ({ page }) => {
    const gameId = await openTomsGame(page);
    await openSettings(page);
    await startGame(gameId);
    await page.getByLabel('Größe').selectOption('4');
    await expect(alert(page)).toHaveText(STARTED);
  });

  test('auf dem iPad gestartet und schon vorbei: „Dieses Spiel ist schon vorbei.“ und das beendete Spiel', async ({ page }) => {
    const gameId = await openTomsGame(page);
    await endGame(gameId, 2);
    await swap(page);
    await expect(page.getByRole('tab', { name: 'Brett' })).toBeVisible();
    await page.waitForTimeout(1000);
    await expect(page.getByText(OVER, { exact: true })).toBeInViewport();
  });
});

test.describe('aus einem anderen Grund gescheitert: die Meldung bleibt bis zur nächsten gelungenen Änderung', () => {
  test('G124, G125 Tauschen ohne Netz; auch wenn das Netz zurück ist, erst nach dem Füllen weg', async ({ page, context }) => {
    await openTomsGame(page);
    await cell(page, 1).click();
    await button(page, 'Tauschen').click();
    await context.setOffline(true);
    await cell(page, 2).click();
    await expect(alert(page)).toHaveText(OFFLINE);

    const reloaded = page.waitForResponse((response) => response.url().includes('/rest/v1/tasks'));
    await context.setOffline(false);
    await reloaded;
    await page.waitForTimeout(1000);
    await expect(alert(page)).toHaveText(OFFLINE);

    await cell(page, 3).click();
    await card(page).getByLabel('Aufgabe', { exact: true }).fill('Kopfstand mit Skiern');
    await button(page, 'Speichern').click();
    await expect(cell(page, 3)).toContainText('Kopfstand mit Skiern');
    await expect(alert(page)).toHaveCount(0);
  });

  test('die Datenbank lehnt Tauschen und Zurückholen ab: „Das hat nicht geklappt“ bleibt stehen, das zweite Tauschen gelingt', async ({
    page,
  }) => {
    await openTomsGame(page, [...fullBoard(3, { keyword: false }).slice(0, 8), PARKED]);
    const refuse = { status: 400, json: { code: 'P0001', message: 'erfunden', details: null, hint: null } };
    await page.route(/\/rest\/v1\/rpc\/swap_cells/, (route) => route.fulfill(refuse), { times: 1 });
    await swap(page);
    await expect(alert(page)).toContainText(FAILED);
    await page.waitForTimeout(1000);
    await expect(alert(page)).toContainText(FAILED);
    await expect(button(page, 'Zurückholen')).toBeVisible();

    await swap(page);
    await expect(cell(page, 1)).toContainText('Aufgabe 2');
    await expect(alert(page)).toHaveCount(0);

    await page.route(/\/rest\/v1\/tasks/, (route) => (route.request().method() === 'PATCH' ? route.fulfill(refuse) : route.fallback()));
    await button(page, 'Zurückholen').click();
    await page.waitForTimeout(1000);
    await expect(alert(page)).toContainText(FAILED);
    await expect(button(page, 'Zurückholen')).toBeVisible();
  });

  test('auch eine gelungene Einstellung löscht die alte Meldung (Prüfung, G1)', async ({ page }) => {
    await openTomsGame(page);
    await page.route(/\/rest\/v1\/rpc\/swap_cells/, (route) => route.fulfill({ status: 400, json: { code: 'P0001', message: 'erfunden' } }));
    await swap(page);
    await expect(alert(page)).toContainText(FAILED);
    await openSettings(page);
    const saved = page.waitForResponse((response) => response.request().method() === 'PATCH' && response.url().includes('/rest/v1/games'));
    await page.getByLabel('Titel').fill('Skiurlaub 2028');
    await page.getByLabel('Titel').blur();
    await saved;
    await closeSettings(page);
    await expect(cell(page, 1)).toBeVisible();
    await expect(alert(page)).toHaveCount(0);
  });

  test('G124 ein wartender Haken aus einem anderen Spiel geht hinaus: Die Meldung bleibt (Prüfung, M3)', async ({ page, context }) => {
    const gameId = await openTomsGame(page);
    const { data } = await adminClient().from('games').select('creator_id').eq('id', gameId).single();
    const other = await createGameFor((data as { creator_id: string }).creator_id, { title: 'Läuft schon', size: 3, shuffle_per_player: false });
    await addTasks(other, fullBoard(3, { keyword: false }));
    await startGame(other);
    await button(page, 'Zurück').click();
    await page.getByRole('button', { name: /^Läuft schon/ }).click();
    await expect(page.getByText('0 von 9 erledigt')).toBeVisible();
    await expect.poll(() => page.evaluate((id) => localStorage.getItem(`bingo.saved.game.${id}`) !== null, gameId)).toBe(true);
    await context.setOffline(true);
    await cell(page, 5).click();
    await button(page, 'Erledigt').click();
    await expect(page.getByText('1 von 9 erledigt')).toBeVisible();
    await button(page, 'Zurück').click();
    await page.getByRole('button', { name: /^Skiurlaub 2027/ }).click();
    await swap(page);
    await expect(alert(page)).toHaveText(OFFLINE);
    const sent = page.waitForResponse((response) => response.url().includes('/rpc/check_cell'));
    await context.setOffline(false);
    await sent;
    await page.waitForTimeout(1000);
    await expect(alert(page)).toHaveText(OFFLINE);
  });
});
