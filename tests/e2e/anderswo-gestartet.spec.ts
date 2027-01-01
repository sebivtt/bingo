// Titel oder Enddatum geändert, nachdem das Spiel auf einem anderen Gerät gestartet wurde (Issue #156, Szenarien S152,
// S153, V94, G153–G155), in iPhone-Größe mit WebKit gegen die lokale Supabase. Tom, alle Adressen und Aufgaben sind erfunden.
import { expect, test as base, type Page } from '@playwright/test';
import {
  addTasks,
  adminClient,
  berlinDate,
  createAccount,
  createGameFor,
  fullBoard,
  latestMail,
  startGame,
  uniqueEmail,
} from '../support/local-supabase';
import { closeSettings, openSettings } from '../support/settings';

const STARTED = 'Das Spiel ist schon gestartet.';
const OFFLINE = 'Keine Verbindung. Versuch es gleich noch einmal.';

// Ohne Service Worker, weil Playwright Anfragen einer von ihm gesteuerten Seite nicht zuverlässig abfängt.
const test = base.extend({ serviceWorkers: 'block' });

const cells = (page: Page) => page.getByRole('button', { name: /^Feld \d:/ });
const title = (page: Page) => page.getByLabel('Titel');
const size = (page: Page) => page.getByLabel('Größe');
const endDate = (page: Page) => page.getByLabel('Enddatum (freiwillig)');
const settingsHeading = (page: Page) => page.getByRole('heading', { name: 'Einstellungen', exact: true });
const alert = (page: Page) => page.getByRole('alert').filter({ visible: true });

/** Tom hat in seinem vollen 3×3-Spiel in Vorbereitung am Handy die Einstellungen offen; liefert die Kennung des Spiels. */
async function openTomsSettings(page: Page): Promise<string> {
  const email = uniqueEmail('tom');
  const gameId = await createGameFor(await createAccount(email, 'Tom'), { size: 3, shuffle_per_player: false });
  await addTasks(gameId, fullBoard(3, { keyword: false }));
  await page.goto('/');
  await page.getByLabel('Deine Mail-Adresse').fill(email);
  await page.getByRole('button', { name: 'Code schicken' }).click();
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(email)).code);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await page.getByRole('button', { name: /^Skiurlaub 2027/ }).click();
  await expect(cells(page)).toHaveCount(9);
  await openSettings(page);
  await expect(size(page)).toBeVisible();
  return gameId;
}

/** Tom ändert den Titel und verlässt das Feld. */
async function rename(page: Page, text: string) {
  await title(page).fill(text);
  await title(page).blur();
}

/** Die Seite weiß vom Start: Die Größe steht nur noch als Text da. Die Einstellungen sind noch offen. */
async function expectStartNoticed(page: Page) {
  await expect(size(page)).toHaveCount(0);
  await expect(settingsHeading(page)).toBeVisible();
}

/** Titel und Enddatum, wie sie gespeichert sind. */
async function stored(gameId: string) {
  const { data, error } = await adminClient().from('games').select('title, ends_on').eq('id', gameId).single();
  if (error) throw error;
  return data as { title: string; ends_on: string | null };
}

/** Das laufende Spiel mit allen neun Aufgaben, ohne Meldung. */
async function expectRunningBoard(page: Page) {
  await expect(page.getByText('0 von 9 erledigt')).toBeVisible();
  await expect(cells(page)).toHaveCount(9);
  for (let index = 0; index < 9; index += 1) await expect(cells(page).nth(index)).toContainText(`Aufgabe ${index + 1}`);
  await expect(alert(page)).toHaveCount(0);
}

async function expectNoBoard(page: Page) {
  await expect(cells(page)).toHaveCount(0);
  await expect(page.getByText('von 9 erledigt')).toHaveCount(0);
}

/** Hält ab jetzt jede Abfrage der Aufgaben fest, bis man sie freigibt. */
async function holdTasks(page: Page): Promise<() => void> {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/rest\/v1\/tasks/, async (route) => {
    await held;
    await route.fallback();
  });
  return release;
}

test('S152 Titel geändert: Die Einstellungen bleiben offen, danach steht das volle Brett da', async ({ page }) => {
  const gameId = await openTomsSettings(page);
  await startGame(gameId);
  await rename(page, 'Skiurlaub 2028');
  await expectStartNoticed(page);
  await closeSettings(page);
  await expect(page.getByRole('heading', { name: 'Skiurlaub 2028', exact: true })).toBeVisible();
  await expectRunningBoard(page);
  expect((await stored(gameId)).title).toBe('Skiurlaub 2028');

  // Auch die Rangliste gibt es erst seit dem Start.
  await page.getByRole('tab', { name: 'Rangliste' }).click();
  await expect(page.getByRole('tabpanel').filter({ visible: true })).toContainText('Tom');
});

test('S153 dasselbe mit dem Enddatum', async ({ page }) => {
  const gameId = await openTomsSettings(page);
  await startGame(gameId);
  const endsOn = berlinDate(7);
  await endDate(page).fill(endsOn);
  await expectStartNoticed(page);
  await closeSettings(page);
  await expectRunningBoard(page);
  expect((await stored(gameId)).ends_on).toBe(endsOn);
});

test('V94 solange die Aufgaben noch laden, steht kein leeres Brett da', async ({ page }) => {
  const gameId = await openTomsSettings(page);
  await startGame(gameId);
  const release = await holdTasks(page);
  await rename(page, 'Skiurlaub 2028');
  await expectStartNoticed(page);
  await closeSettings(page);
  await expect(page.getByRole('tab', { name: 'Brett' })).toBeVisible();
  await page.waitForTimeout(500);
  await expectNoBoard(page);
  await expect(page.locator('[aria-busy]').filter({ visible: true })).toHaveCount(1);
  release();
  await expectRunningBoard(page);
  await expect(page.locator('[aria-busy]')).toHaveCount(0);
});

test('G153 Titel gespeichert, dann ist das Netz weg: „Keine Verbindung“ statt eines leeren Bretts, danach erscheint es von selbst', async ({
  page,
}) => {
  const gameId = await openTomsSettings(page);
  await startGame(gameId);
  let offline = false;
  await page.route(/\/(rest|auth)\/v1\//, async (route) => {
    if (offline) return route.abort('internetdisconnected');
    if (route.request().method() !== 'PATCH') return route.fallback();
    const response = await route.fetch();
    offline = true;
    await route.fulfill({ response });
  });
  await rename(page, 'Skiurlaub 2028');
  await expectStartNoticed(page);
  await closeSettings(page);
  // Supabase versucht es vorher rund 7 Sekunden lang selbst noch einmal.
  await expect(alert(page)).toHaveText(OFFLINE, { timeout: 15_000 });
  await expectNoBoard(page);

  offline = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expectRunningBoard(page);
  await expect(page.getByRole('heading', { name: 'Skiurlaub 2028', exact: true })).toBeVisible();
  expect((await stored(gameId)).title).toBe('Skiurlaub 2028');
});

test('G154 noch in Vorbereitung: Den Titel ändern baut das Brett nicht neu auf', async ({ page }) => {
  const gameId = await openTomsSettings(page);
  const before = await cells(page).or(page.getByRole('button', { name: /^Feld 1:/, includeHidden: true })).first().elementHandle();
  await rename(page, 'Skiurlaub 2028');
  await expect.poll(async () => (await stored(gameId)).title).toBe('Skiurlaub 2028');
  await expect(settingsHeading(page)).toBeVisible();
  await closeSettings(page);
  await expect(page.getByRole('heading', { name: 'Skiurlaub 2028', exact: true })).toBeVisible();
  await expect(cells(page)).toHaveCount(9);
  await expect(page.getByRole('tab', { name: 'Brett' })).toHaveCount(0);
  expect(await before!.evaluate((cell) => cell.isConnected)).toBe(true);
});

test('G155 Tom tippt schon weiter, während das Brett nachlädt: Enddatum und angefangener Titel bleiben stehen', async ({ page }) => {
  const gameId = await openTomsSettings(page);
  await startGame(gameId);
  const release = await holdTasks(page);
  await rename(page, 'Skiurlaub 2028');
  await expectStartNoticed(page);
  const endsOn = berlinDate(7);
  await endDate(page).fill(endsOn);
  // Taste für Taste wie ein Mensch: Mit `fill` kam der Text sehr selten nicht an, wenn genau dann die Antwort zum Enddatum
  // eintraf, vermutlich weil es in zwei Schritten auswählt und einfügt (Issue #191). Auf die Antwort zu warten geht nicht:
  // Die Seite zeigt nirgends, dass sie da ist.
  await title(page).click();
  await title(page).press('ControlOrMeta+a');
  await title(page).pressSequentially('Skiurlaub 2029');
  const loaded = page.waitForResponse((response) => response.url().includes('/rest/v1/tasks'));
  release();
  await loaded;
  await page.waitForTimeout(500);
  await expect(settingsHeading(page)).toBeVisible();
  await expect(endDate(page)).toHaveValue(endsOn);
  await expect(title(page)).toHaveValue('Skiurlaub 2029');
  await expect(title(page)).toBeFocused();
  await closeSettings(page);
  await expectRunningBoard(page);
  expect(await stored(gameId)).toEqual({ title: 'Skiurlaub 2029', ends_on: endsOn });
});

test('G155 eine späte Ablehnung vom Brett schließt die Einstellungen nicht, und Eingetipptes bleibt (Prüfung, M1)', async ({ page }) => {
  const gameId = await openTomsSettings(page);
  await closeSettings(page);
  await startGame(gameId);
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route(/\/rest\/v1\/rpc\/swap_cells/, async (route) => {
    const response = await route.fetch();
    await held;
    await route.fulfill({ response });
  });
  await cells(page).nth(0).click();
  await page.getByRole('button', { name: 'Tauschen', exact: true }).click();
  await cells(page).nth(1).click();
  await openSettings(page);
  await rename(page, 'Skiurlaub 2028');
  await expectStartNoticed(page);
  await title(page).fill('Skiurlaub 2029');
  answer();
  await expect(page.getByText(STARTED, { exact: true })).toBeAttached();
  await page.waitForTimeout(1000);
  await expect(settingsHeading(page)).toBeVisible();
  await expect(title(page)).toHaveValue('Skiurlaub 2029');
  await closeSettings(page);
  await expect(page.getByText(STARTED, { exact: true })).toBeVisible();
  await expectRunningBoard(page);
  expect((await stored(gameId)).title).toBe('Skiurlaub 2029');
});
