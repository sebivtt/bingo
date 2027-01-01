// @ts-nocheck -- nur für die Messung zu #191, kommt wieder weg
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


/** Hält die Antwort zum Enddatum fest und merkt sich in der Seite, wann sie eintraf und wann getippt wurde. */
async function prepare(page: Page) {
  await page.addInitScript(() => {
    const log = ((window as never as { log: unknown[] }).log = [] as { what: string; at: number }[]);
    const original = window.fetch;
    window.fetch = async (...args) => {
      const isEnd = typeof args[1]?.body === 'string' && args[1].body.includes('ends_on');
      const answer = await original(...args);
      if (isEnd) log.push({ what: 'answer', at: performance.now() });
      return answer;
    };
    for (const kind of ['select', 'input'])
      document.addEventListener(kind, (event) => (event.target as HTMLElement).id === 'game-title' && log.push({ what: kind, at: performance.now() }), true);
  });
  const gameId = await openTomsSettings(page);
  await startGame(gameId);
  const release = await holdTasks(page);
  await rename(page, 'Skiurlaub 2028');
  await expectStartNoticed(page);
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  let arrived = () => {};
  const waiting = new Promise<void>((resolve) => (arrived = resolve));
  await page.route(/\/rest\/v1\/games/, async (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    const response = await route.fetch();
    arrived();
    await held;
    await route.fulfill({ response });
  });
  const endsOn = berlinDate(7);
  await endDate(page).fill(endsOn);
  await waiting;
  await page.evaluate(() => ((window as never as { log: unknown[] }).log.length = 0));
  return { gameId, release, answer, endsOn };
}

async function finish(page: Page, { gameId, release, endsOn }: Awaited<ReturnType<typeof prepare>>, name: string) {
  await page.waitForTimeout(300);
  const log = (await page.evaluate(() => (window as never as { log: unknown[] }).log)) as { what: string; at: number }[];
  const answer = log.find(({ what }) => what === 'answer')!.at;
  const inputs = log.filter(({ what }) => what === 'input').map(({ at }) => at);
  const during = inputs.some((at) => at < answer) && inputs.some((at) => at > answer);
  const gap = log.some(({ what, at }) => what === 'select' && at <= answer) && inputs.every((at) => at > answer);
  const value = await title(page).inputValue();
  console.log(`MESSUNG ${name} luecke=${gap} mittendrin=${during} eingaben=${inputs.length} wert=${value}`);
  release();
  await expect(title(page)).toHaveValue('Skiurlaub 2029');
  await closeSettings(page);
  await expectRunningBoard(page);
  expect(await stored(gameId)).toEqual({ title: 'Skiurlaub 2029', ends_on: endsOn });
}


test('Probe Lücke', async ({ page }) => {
  const ready = await prepare(page);
  await title(page).click();
  await title(page).press('ControlOrMeta+a');
  ready.answer();
  await page.waitForFunction(() => (window as never as { log: { what: string }[] }).log.some(({ what }) => what === 'answer'));
  await title(page).pressSequentially('Skiurlaub 2029');
  await finish(page, ready, 'luecke');
});

test('Probe Auswahl', async ({ page }, info) => {
  const ready = await prepare(page);
  await title(page).click();
  setTimeout(ready.answer, info.repeatEachIndex % 15);
  await title(page).press('ControlOrMeta+a');
  await title(page).pressSequentially('Skiurlaub 2029');
  await finish(page, ready, 'auswahl');
});
