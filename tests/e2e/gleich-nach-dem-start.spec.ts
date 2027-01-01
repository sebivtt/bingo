// Etwas ändern, während nach „Spiel starten“ das laufende Spiel noch lädt (Issue #166, Szenarien S155, S156, V96,
// G159–G161), in iPhone-Größe mit WebKit gegen die lokale Supabase. Wer entfernen und wieder zulassen darf, prüft
// tests/db/mitspieler.test.ts. Tom, Ben, Carla und alle Adressen sind erfunden.
import { expect, test as base, type Page } from '@playwright/test';
import {
  addPlayer,
  addTasks,
  adminClient,
  createAccount,
  createGameFor,
  fullBoard,
  latestMail,
  uniqueEmail,
} from '../support/local-supabase';
import { closeSettings, openSettings } from '../support/settings';

// Ohne Service Worker, weil Playwright Anfragen einer von ihm gesteuerten Seite nicht zuverlässig abfängt.
const test = base.extend({ serviceWorkers: 'block' });

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true });
/** Der Eintrag einer Person in der Liste „Mitspieler“ bzw. „Entfernt“. */
const entry = (page: Page, list: 'Mitspieler' | 'Entfernt', name: string) =>
  page.getByRole('list', { name: list, exact: true }).getByRole('listitem').filter({ hasText: name });
/** Den Reiter gibt es erst im laufenden Spiel. */
const runningGame = (page: Page) => page.getByRole('tab', { name: 'Brett' });

/** Tom hat sein volles Spiel in Vorbereitung offen; Ben spielt mit, Carla ist entfernt. Rückfragen bestätigt er. */
async function openTomsGame(page: Page) {
  const email = uniqueEmail('tom');
  const [tomId, benId, carlaId] = await Promise.all([
    createAccount(email, 'Tom'),
    createAccount(uniqueEmail('ben'), 'Ben'),
    createAccount(uniqueEmail('carla'), 'Carla'),
  ]);
  const gameId = await createGameFor(tomId, { size: 3, shuffle_per_player: false });
  await addTasks(gameId, fullBoard(3, { keyword: false }));
  await addPlayer(gameId, benId);
  const { error } = await adminClient().from('removed_players').insert({ game_id: gameId, user_id: carlaId });
  if (error) throw error;
  await page.goto('/');
  await page.getByLabel('Deine Mail-Adresse').fill(email);
  await page.getByRole('button', { name: 'Code schicken' }).click();
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(email)).code);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await page.getByRole('button', { name: /^Skiurlaub 2027/ }).click();
  await expect(button(page, 'Spiel starten')).toBeVisible();
  page.on('dialog', (dialog) => void dialog.accept());
  return { gameId, carlaId };
}

/**
 * Hält die nächsten zwei Antworten mit der Mitspielerliste fest; gelesen ist sie da schon. Nach Start und Ende liest die
 * Seite zweimal alles, zuerst für den Stand ohne Netz (#40), dann für die Anzeige; mit `onlyDisplay` hängt nur das
 * zweite. Spätere Antworten kommen durch. `release` gibt das Festgehaltene frei.
 */
async function holdLists(page: Page, { onlyDisplay = false } = {}) {
  let free = () => {};
  const freed = new Promise<void>((resolve) => (free = resolve));
  let asked = 0;
  let read = 0;
  await page.route(/\/rest\/v1\/rpc\/list_players/, async (route) => {
    asked += 1;
    const number = asked;
    if (number > 2) return route.fallback();
    const response = await route.fetch();
    read += 1;
    if (!onlyDisplay || number === 2) await freed;
    await route.fulfill({ response });
  });
  return { bothRead: () => expect.poll(() => read).toBe(2), release: () => free() };
}

/** Tom startet das Spiel, und das laufende lädt noch (`holdLists`): Zu sehen ist noch das Spiel in Vorbereitung. */
async function startSlowly(page: Page, options = {}) {
  const { bothRead, release } = await holdLists(page, options);
  await button(page, 'Spiel starten').click();
  await button(page, 'Starten').click();
  await bothRead();
  await expect(runningGame(page)).toHaveCount(0);
  return { release };
}

/** Das laufende Spiel ist da; Tom öffnet die Einstellungen. */
async function openRunningSettings(page: Page) {
  await expect(runningGame(page)).toBeVisible();
  await openSettings(page);
}

/** Tom ändert in den Einstellungen den Titel; fertig, sobald er gespeichert ist und im Spiel dahinter steht. */
async function rename(page: Page, text: string) {
  await page.getByLabel('Titel').fill(text);
  await page.getByLabel('Titel').blur();
  await expect(page.getByRole('heading', { name: text, exact: true, includeHidden: true })).toBeAttached();
}

test('S155 Tom entfernt Ben, während das laufende Spiel noch lädt: Ben bleibt unter „Entfernt“', async ({ page }) => {
  await openTomsGame(page);
  const { release } = await startSlowly(page);
  await openSettings(page);
  await button(page, 'Ben entfernen').click();
  await expect(entry(page, 'Entfernt', 'Ben')).toBeVisible();
  release();
  await openRunningSettings(page);
  await expect(entry(page, 'Entfernt', 'Ben')).toBeVisible();
  await expect(button(page, 'Ben entfernen')).toHaveCount(0);
});

test('S156 Tom lässt Carla in diesem Augenblick wieder zu: Sie bleibt aus „Entfernt“ weg und steht nach dem Beitreten unter „Mitspieler“', async ({
  page,
}) => {
  const { gameId, carlaId } = await openTomsGame(page);
  const { release } = await startSlowly(page);
  await openSettings(page);
  await button(page, 'Carla wieder zulassen').click();
  await expect(entry(page, 'Entfernt', 'Carla')).toHaveCount(0);
  // Beitreten muss sie nach dem Wiederzulassen selbst (M4); das tut sie auf ihrem Handy.
  await addPlayer(gameId, carlaId);
  release();
  await openRunningSettings(page);
  await expect(entry(page, 'Mitspieler', 'Carla')).toBeVisible();
  await expect(entry(page, 'Entfernt', 'Carla')).toHaveCount(0);
});

test('V96 die Antwort auf „Entfernen“ kommt erst nach dem laufenden Spiel an: Ben steht dann unter „Entfernt“', async ({
  page,
}) => {
  await openTomsGame(page);
  const { release } = await startSlowly(page);
  await openSettings(page);
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  let removed = false;
  await page.route(/\/rest\/v1\/rpc\/remove_player/, async (route) => {
    const response = await route.fetch();
    removed = true;
    await held;
    await route.fulfill({ response });
  });
  await button(page, 'Ben entfernen').click();
  await expect.poll(() => removed).toBe(true);
  release();
  // Eine hängende Antwort hält das laufende Spiel nicht auf; die Einstellungen bleiben beim Nachladen offen.
  await openRunningSettings(page);
  answer();
  await expect(entry(page, 'Entfernt', 'Ben')).toBeVisible();
  await expect(button(page, 'Ben entfernen')).toHaveCount(0);
});

test('V96 dasselbe, während eine andere Antwort ganz hängen bleibt (Prüfung, M1)', async ({ page }) => {
  await openTomsGame(page);
  const { release } = await startSlowly(page);
  await openSettings(page);
  let asked = false;
  await page.route(/\/rest\/v1\/games/, (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    // Ohne Antwort: Der neue Titel bleibt für immer unterwegs.
    asked = true;
    return undefined;
  });
  await page.getByLabel('Titel').fill('Skiurlaub 2028');
  await page.getByLabel('Titel').blur();
  await expect.poll(() => asked).toBe(true);
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  let removed = false;
  await page.route(/\/rest\/v1\/rpc\/remove_player/, async (route) => {
    const response = await route.fetch();
    removed = true;
    await held;
    await route.fulfill({ response });
  });
  await button(page, 'Ben entfernen').click();
  await expect.poll(() => removed).toBe(true);
  release();
  await openRunningSettings(page);
  answer();
  await expect(entry(page, 'Entfernt', 'Ben')).toBeVisible();
});

test('liegt das laufende Spiel schon auf dem Handy, erscheint es nach fünf Sekunden, auch wenn die Anzeige noch lädt (Prüfung, M2)', async ({
  page,
}) => {
  const { gameId } = await openTomsGame(page);
  const { release } = await startSlowly(page, { onlyDisplay: true });
  await expect(page.getByText(/^Ohne Netz · /).filter({ visible: true })).toBeVisible({ timeout: 8000 });
  const saved = await page.evaluate((id) => localStorage.getItem(`bingo.saved.game.${id}`), gameId);
  expect((JSON.parse(saved!) as { data: { game: { startedAt: string | null } } }).data.game.startedAt).not.toBeNull();
  // Kürzer als die Netzprobe alle 15 Sekunden, die sonst hülfe.
  await expect(runningGame(page)).toBeVisible({ timeout: 2000 });
  release();
  await expect(page.getByText(/^Ohne Netz · /)).toHaveCount(0);
  await expect(runningGame(page)).toBeVisible();
});

test('V96 lädt es länger als fünf Sekunden, ersetzt auch der auf dem Handy gespeicherte Stand die Anzeige nicht', async ({ page }) => {
  await openTomsGame(page);
  const { release } = await startSlowly(page);
  await openSettings(page);
  await rename(page, 'Skiurlaub 2028');
  await expect(page.getByText(/^Ohne Netz · /).filter({ visible: true })).toBeVisible({ timeout: 8000 });
  await closeSettings(page);
  await expect(heading(page, 'Skiurlaub 2028')).toBeVisible();
  release();
  await expect(runningGame(page)).toBeVisible();
  await expect(heading(page, 'Skiurlaub 2028')).toBeVisible();
  await expect(page.getByText(/^Ohne Netz · /)).toHaveCount(0);
});

test('V96 dasselbe nach „Spiel beenden“: Die Seite bleibt stehen, danach erscheint das beendete Spiel (Prüfung, G1)', async ({
  page,
}) => {
  await openTomsGame(page);
  await button(page, 'Spiel starten').click();
  await button(page, 'Starten').click();
  await openRunningSettings(page);
  const { bothRead, release } = await holdLists(page);
  await button(page, 'Spiel beenden').click();
  await button(page, 'Beenden').click();
  await bothRead();
  await expect(page.getByText(/^Ohne Netz · /).filter({ visible: true })).toBeVisible({ timeout: 8000 });
  await expect(heading(page, 'Einstellungen')).toBeVisible();
  release();
  await expect(heading(page, 'Skiurlaub 2027')).toBeVisible();
  await openSettings(page);
  await expect(button(page, 'Spiel beenden')).toHaveCount(0);
});

test('G159 Tom ändert in diesem Augenblick den Titel: Danach gilt der neue', async ({ page }) => {
  await openTomsGame(page);
  const { release } = await startSlowly(page);
  await openSettings(page);
  await rename(page, 'Skiurlaub 2028');
  release();
  await expect(runningGame(page)).toBeVisible();
  await expect(heading(page, 'Skiurlaub 2028')).toBeVisible();
  await openSettings(page);
  await expect(page.getByLabel('Titel')).toHaveValue('Skiurlaub 2028');
});

test('G160 das Netz fällt beim zweiten Laden aus: Ben bleibt unter „Entfernt“, danach erscheint das laufende Spiel von selbst', async ({
  page,
}) => {
  await openTomsGame(page);
  const { release } = await startSlowly(page);
  await openSettings(page);
  await button(page, 'Ben entfernen').click();
  await expect(entry(page, 'Entfernt', 'Ben')).toBeVisible();
  let offline = true;
  await page.route(/\/(rest|auth)\/v1\//, (route) => (offline ? route.abort('internetdisconnected') : route.fallback()));
  release();
  // Die App wartet mit gespeichertem Stand fünf Sekunden auf das Netz.
  await expect(page.getByText(/^Ohne Netz · /).filter({ visible: true })).toBeVisible({ timeout: 15_000 });
  await expect(entry(page, 'Entfernt', 'Ben')).toBeVisible();
  await expect(button(page, 'Ben entfernen')).toHaveCount(0);

  offline = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await openRunningSettings(page);
  await expect(entry(page, 'Entfernt', 'Ben')).toBeVisible();
  // Scheitert noch eine Abfrage aus dem Funkloch, sieht die App erst nach 15 Sekunden wieder nach (#40).
  await expect(page.getByText(/^Ohne Netz · /)).toHaveCount(0, { timeout: 20_000 });
});

test('G161 Tom ändert nichts: Das Spiel wird nur einmal geladen', async ({ page }) => {
  await openTomsGame(page);
  let loads = 0;
  page.on('request', (request) => {
    if (request.url().includes('/rest/v1/rpc/list_players')) loads += 1;
  });
  const { release } = await startSlowly(page);
  release();
  await expect(runningGame(page)).toBeVisible();
  await page.waitForTimeout(1000);
  // Einmal für die Anzeige, einmal für den Stand ohne Netz (#40).
  expect(loads).toBe(2);
});
