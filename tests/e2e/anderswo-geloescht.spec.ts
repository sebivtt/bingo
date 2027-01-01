// Tom löscht das Spiel auf dem iPad, während am Handy die Einstellungen offen sind: mit etwas Ungespeichertem (Issue #152,
// Szenarien S150, S151, V93, G150–G152) und ohne (Issue #171, Szenarien S159, S160, V98, G165, G166), in iPhone-Größe mit
// WebKit gegen die lokale Supabase. Tom, alle Adressen und Aufgaben sind erfunden.
import { expect, test, type Page } from '@playwright/test';
import { SETTING_LABELS } from '../../src/lib/gameRules';
import { INVITE_MESSAGES } from '../../src/lib/inviteRules';
import { PATIENCE_MS } from '../../src/lib/savedRules';
import {
  addPlayer,
  addTasks,
  adminClient,
  createAccount,
  createGameFor,
  fullBoard,
  latestMail,
  signedInClient,
  uniqueEmail,
} from '../support/local-supabase';
import { openSettings, settingsButton } from '../support/settings';

const OFFLINE = 'Keine Verbindung. Versuch es gleich noch einmal.';
const FAILED = 'Das hat nicht geklappt. Versuch es gleich noch einmal.';

/** Toms Spiel in Vorbereitung; er hat die Einstellungen offen. Mit `creatorId` gehört es jemand anderem, und er spielt mit. */
async function openToms(page: Page, creatorId?: string) {
  const email = uniqueEmail('tom');
  const tomId = await createAccount(email, 'Tom');
  const gameId = await createGameFor(creatorId ?? tomId, { size: 3 });
  if (creatorId) await addPlayer(gameId, tomId);
  await addTasks(gameId, fullBoard(3, { keyword: false }));
  await page.goto('/');
  await page.getByLabel('Deine Mail-Adresse').fill(email);
  await page.getByRole('button', { name: 'Code schicken' }).click();
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(email)).code);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await page.getByRole('button', { name: /^Skiurlaub 2027/ }).click();
  await openSettings(page);
  return { gameId, tomId };
}

const back = (page: Page) => page.getByRole('button', { name: 'Zurück', exact: true });
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true });
const alert = (page: Page) => page.getByRole('alert').filter({ visible: true });

/** Tom löscht das Spiel auf dem iPad. */
async function deleteOnIpad(gameId: string) {
  const { data, error } = await adminClient().from('games').delete().eq('id', gameId).select('id');
  expect(error).toBeNull();
  expect(data).toHaveLength(1);
}

/** „Meine Spiele“ ohne das Spiel und ohne Fehlermeldung. */
async function expectHomeWithoutGame(page: Page) {
  await expect(page.getByRole('heading', { name: 'Hallo Tom', exact: true })).toBeVisible();
  await expect(page.getByText('Skiurlaub 202')).toHaveCount(0);
  await expect(alert(page)).toHaveCount(0);
}

/** So meldet es der Service Worker, wenn die App offen ist (public/sw.js). */
const tapNotification = (page: Page, gameId: string) =>
  page.evaluate(
    (open) => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { open } })),
    `/spiel/${gameId}`,
  );

test.describe('das Spiel ist gelöscht: „Zurück“ führt beim ersten Tippen zu „Meine Spiele“', () => {
  for (const [what, label, typed] of [
    ['S150 geänderter Titel', 'Titel', 'Skiurlaub 2028'],
    ['S151 leerer Titel', 'Titel', ''],
    ['S151 zu langer Titel', 'Titel', 'x'.repeat(61)],
    ['S151 geändertes Enddatum', 'Enddatum (freiwillig)', '2099-03-12'],
  ] as const) {
    test(what, async ({ page }) => {
      const { gameId } = await openToms(page);
      // Das Enddatum speichert schon die Auswahl; hier erreicht sie die Datenbank erst nach dem Löschen.
      if (label !== 'Titel') await deleteOnIpad(gameId);
      await page.getByLabel(label).fill(typed);
      if (label === 'Titel') await deleteOnIpad(gameId);
      await back(page).click();
      await expectHomeWithoutGame(page);
    });
  }

  test('G151 Tipp auf eine Mitteilung zu einem anderen Spiel: Tom landet dort', async ({ page }) => {
    const { gameId, tomId } = await openToms(page);
    const other = await createGameFor(tomId, { title: 'Osterurlaub 2027' });
    await page.getByLabel('Titel').fill('Skiurlaub 2028');
    await deleteOnIpad(gameId);
    await tapNotification(page, other);
    await expect(heading(page, 'Osterurlaub 2027')).toBeVisible();
    await expect(alert(page)).toHaveCount(0);
  });

  for (const [what, retyped] of [
    ['', null],
    [', auch wenn der alte Titel wieder dasteht', 'Skiurlaub 2027'],
  ] as const) {
    test(`G152 „Als Vorlage kopieren“: Meldung, keine Kopie; „Zurück“ führt danach hinaus${what}`, async ({ page }) => {
      const { gameId, tomId } = await openToms(page);
      await page.getByLabel('Titel').fill('Skiurlaub 2028');
      await deleteOnIpad(gameId);
      await page.getByRole('button', { name: 'Als Vorlage kopieren' }).click();
      await expect(page.locator('#title-message')).toContainText(FAILED);
      await expect(page.locator('.settings')).not.toHaveAttribute('inert');
      await expect(heading(page, 'Einstellungen')).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      const { data } = await adminClient().from('games').select('id').eq('creator_id', tomId);
      expect(data).toEqual([]);
      if (retyped) await page.getByLabel('Titel').fill(retyped);
      await back(page).click();
      await expectHomeWithoutGame(page);
    });
  }
});

test.describe('ohne Service Worker, weil Playwright Anfragen einer von ihm gesteuerten Seite nicht zuverlässig abfängt', () => {
  test.use({ serviceWorkers: 'block' });

  test('G151 erst „Zurück“, dann bei langsamem Netz die Mitteilung: Das andere Spiel öffnet sich nur einmal (Prüfung, M1)', async ({ page }) => {
    const { gameId, tomId } = await openToms(page);
    const other = await createGameFor(tomId, { title: 'Osterurlaub 2027' });
    await page.getByLabel('Titel').fill('Skiurlaub 2028');
    await deleteOnIpad(gameId);
    let asked = 0;
    await page.route(new RegExp(`/rest/v1/games.*${gameId}`), async (route) => {
      if (route.request().method() === 'GET') asked += 1;
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await route.fallback();
    });
    await back(page).click();
    await expect(page.locator('.settings')).toHaveAttribute('inert');
    await tapNotification(page, other);
    const title = heading(page, 'Osterurlaub 2027');
    await expect(title).toBeVisible({ timeout: 10_000 });
    // Baut sich die Seite noch einmal auf, ist die Markierung weg.
    await title.evaluate((element) => element.setAttribute('data-first', ''));
    // So lange brauchte ein zweiter Durchgang: speichern und nachsehen, je eine Sekunde.
    await page.waitForTimeout(4000);
    await expect(title).toHaveAttribute('data-first');
    expect(asked).toBe(1);
  });
});

test.describe('ohne Netz oder mit gescheitertem Speichern', () => {
  // Ohne Service Worker, weil Playwright Anfragen einer von ihm gesteuerten Seite nicht zuverlässig abfängt.
  test.use({ serviceWorkers: 'block' });

  test('G152 nach der Meldung bei „Als Vorlage kopieren“ fehlt das Netz: „Zurück“ führt trotzdem hinaus (Prüfung, G1)', async ({ page, context }) => {
    const { gameId } = await openToms(page);
    await page.getByLabel('Titel').fill('Skiurlaub 2028');
    await deleteOnIpad(gameId);
    await page.getByRole('button', { name: 'Als Vorlage kopieren' }).click();
    await expect(page.locator('#title-message')).toContainText(FAILED);
    await expect(page.locator('.settings')).not.toHaveAttribute('inert');
    await context.setOffline(true);
    await back(page).click();
    // Die Liste kann hier noch der gespeicherte Stand sein; deshalb nur, dass Tom draußen ist.
    await expect(page.getByRole('heading', { name: 'Hallo Tom', exact: true })).toBeVisible();
    await context.setOffline(false);
  });

  test('V93 das Spiel gibt es noch, das Speichern scheitert: Meldung und Eingetipptes bleiben', async ({ page }) => {
    const { gameId } = await openToms(page);
    await page.route(/\/rest\/v1\/games/, (route) =>
      route.request().method() === 'PATCH' ? route.fulfill({ status: 400, json: { message: 'erfundener Fehler' } }) : route.fallback(),
    );
    await page.getByLabel('Titel').fill('Skiurlaub 2028');
    await back(page).click();
    await expect(page.locator('#title-message')).toContainText(FAILED);
    await expect(page.locator('.settings')).not.toHaveAttribute('inert');
    await expect(heading(page, 'Einstellungen')).toBeVisible();
    await expect(page.getByLabel('Titel')).toHaveValue('Skiurlaub 2028');
    const { data } = await adminClient().from('games').select('title').eq('id', gameId).single();
    expect(data).toEqual({ title: 'Skiurlaub 2027' });
  });

  test('G150 das Netz fehlt: Meldung, die Seite bleibt; ist es zurück, führt „Zurück“ hinaus', async ({ page }) => {
    const { gameId } = await openToms(page);
    await page.getByLabel('Titel').fill('Skiurlaub 2028');
    await deleteOnIpad(gameId);
    // Die Probe auf die Verbindung (`profiles`) scheitert bis zuletzt; sonst ginge die Seite manchmal vor dem Tipp von selbst zu.
    await page.route(/\/rest\/v1\/profiles/, (route) => route.abort('internetdisconnected'));
    await page.route(/\/rest\/v1\/games/, (route) => route.abort('internetdisconnected'));
    await back(page).click();
    await expect(page.locator('#title-message')).toHaveText(OFFLINE);
    await expect(page.locator('.settings')).not.toHaveAttribute('inert');
    await expect(heading(page, 'Einstellungen')).toBeVisible();
    await expect(page.getByLabel('Titel')).toHaveValue('Skiurlaub 2028');
    await page.unroute(/\/rest\/v1\/games/);
    await back(page).click();
    await expectHomeWithoutGame(page);
  });
});

/** Hält Antworten auf Fragen nach diesem Spiel fest, bis `release` sie freigibt; gelesen ist da schon. */
async function holdLookUps(page: Page, gameId: string) {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  let read = 0;
  await page.route(new RegExp(`/rest/v1/games.*${gameId}`), async (route) => {
    const response = await route.fetch();
    read += 1;
    await released;
    await route.fulfill({ response });
  });
  return { lookedUp: () => expect.poll(() => read).toBeGreaterThan(0), release: () => release() };
}

/** Das Spiel in Vorbereitung steht da, nicht mehr die Einstellungen; `timeout` begrenzt, wie lange „Zurück“ dauern darf. */
async function expectGame(page: Page, timeout?: number) {
  await expect(settingsButton(page)).toBeVisible({ timeout });
  await expect(heading(page, 'Skiurlaub 2027')).toBeVisible({ timeout });
}

/** Der Hinweis oben, dass das Netz fehlt (#40). */
const offlineNotice = (page: Page) => page.getByText(/^Ohne Netz · /).filter({ visible: true });

test.describe('nichts ist ungespeichert (Issue #171)', () => {
  // Ohne Service Worker, weil Playwright Anfragen einer von ihm gesteuerten Seite nicht zuverlässig abfängt.
  test.use({ serviceWorkers: 'block' });

  test('S159 nichts geändert, das Spiel ist gelöscht: Ein „Zurück“ führt zu „Meine Spiele“', async ({ page }) => {
    const { gameId } = await openToms(page);
    await deleteOnIpad(gameId);
    await back(page).click();
    await expectHomeWithoutGame(page);
  });

  test('S160 ein Schalter ist wegen des gelöschten Spiels zurückgesprungen: Ein „Zurück“ führt zu „Meine Spiele“', async ({ page }) => {
    const { gameId } = await openToms(page);
    await deleteOnIpad(gameId);
    const toggle = page.getByLabel(SETTING_LABELS.shufflePerPlayer);
    const before = await toggle.isChecked();
    await toggle.click();
    await expect(page.locator('#settings-message')).toContainText(FAILED);
    await expect(toggle).toBeChecked({ checked: before });
    await back(page).click();
    await expectHomeWithoutGame(page);
  });

  test('S160 nach der Meldung steht der alte Titel wieder da: Ein „Zurück“ führt zu „Meine Spiele“', async ({ page }) => {
    const { gameId } = await openToms(page);
    await deleteOnIpad(gameId);
    const title = page.getByLabel('Titel');
    await title.fill('Skiurlaub 2028');
    await title.blur();
    await expect(page.locator('#title-message')).toContainText(FAILED);
    await title.fill('Skiurlaub 2027');
    await back(page).click();
    await expectHomeWithoutGame(page);
  });

  test('Ben hat Tom inzwischen entfernt: Ein „Zurück“ führt zu „Meine Spiele“, und dort steht es', async ({ page }) => {
    const email = uniqueEmail('ben');
    const { gameId, tomId } = await openToms(page, await createAccount(email, 'Ben'));
    const { error } = await (await signedInClient(email)).rpc('remove_player', { game: gameId, player: tomId });
    expect(error).toBeNull();
    await back(page).click();
    await expect(page.getByRole('heading', { name: 'Hallo Tom', exact: true })).toBeVisible();
    await expect(alert(page)).toContainText(INVITE_MESSAGES.removed);
    await expect(page.getByRole('button', { name: /^Skiurlaub 2027/ })).toHaveCount(0);
  });

  test('V98 das Spiel gibt es noch: Tom bleibt im Spiel, ohne Meldung', async ({ page }) => {
    const { gameId } = await openToms(page);
    const { lookedUp, release } = await holdLookUps(page, gameId);
    await back(page).click();
    await lookedUp();
    release();
    // So lange hätte ein falscher Wechsel zu „Meine Spiele“ Zeit.
    await page.waitForTimeout(1000);
    await expectGame(page);
    await expect(alert(page)).toHaveCount(0);
  });

  test('V98 das Nachsehen scheitert mit einem Fehler: Tom bleibt im Spiel, ohne Meldung', async ({ page }) => {
    const { gameId } = await openToms(page);
    let asked = 0;
    await page.route(new RegExp(`/rest/v1/games.*${gameId}`), (route) => {
      asked += 1;
      return route.fulfill({ status: 400, json: { message: 'erfundener Fehler' } });
    });
    await back(page).click();
    await expect.poll(() => asked).toBeGreaterThan(0);
    await page.waitForTimeout(1000);
    await expectGame(page);
    await expect(alert(page)).toHaveCount(0);
  });

  test('G165 kein Netz: „Zurück“ geht sofort, das Spiel bleibt stehen', async ({ page, context }) => {
    const { gameId } = await openToms(page);
    await deleteOnIpad(gameId);
    await context.setOffline(true);
    await back(page).click();
    await expectGame(page, 1000);
    await page.waitForTimeout(1000);
    await expectGame(page);
    await expect(alert(page)).toHaveCount(0);
    await context.setOffline(false);
  });

  test('G165 langsames Netz: „Zurück“ geht sofort, kein Hinweis „Ohne Netz“; erst die Antwort führt hinaus', async ({ page }) => {
    const { gameId } = await openToms(page);
    await deleteOnIpad(gameId);
    const { lookedUp, release } = await holdLookUps(page, gameId);
    await back(page).click();
    await expectGame(page, 1000);
    await lookedUp();
    // Länger, als die App sonst auf eine Antwort wartet (`PATIENCE_MS`).
    await page.waitForTimeout(PATIENCE_MS + 1000);
    await expectGame(page);
    await expect(offlineNotice(page)).toHaveCount(0);
    release();
    await expectHomeWithoutGame(page);
  });

  test('G166 Tom öffnet inzwischen ein anderes Spiel: Die späte Antwort lässt ihn dort', async ({ page }) => {
    const { gameId, tomId } = await openToms(page);
    await createGameFor(tomId, { title: 'Osterurlaub 2027' });
    await deleteOnIpad(gameId);
    const { lookedUp, release } = await holdLookUps(page, gameId);
    await back(page).click();
    await expectGame(page);
    await lookedUp();
    await back(page).click();
    await page.getByRole('button', { name: /^Osterurlaub 2027/ }).click();
    await expect(heading(page, 'Osterurlaub 2027')).toBeVisible();
    release();
    await page.waitForTimeout(1000);
    await expect(heading(page, 'Osterurlaub 2027')).toBeVisible();
  });
});
