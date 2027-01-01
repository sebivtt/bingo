// Tom löscht das Spiel auf dem iPad, während am Handy in den Einstellungen etwas ungespeichert ist (Issue #152, Szenarien
// S150, S151, V93, G150–G152), in iPhone-Größe mit WebKit gegen die lokale Supabase. Tom, alle Adressen und Aufgaben sind
// erfunden.
import { expect, test, type Page } from '@playwright/test';
import { addTasks, adminClient, createAccount, createGameFor, fullBoard, latestMail, uniqueEmail } from '../support/local-supabase';
import { openSettings } from '../support/settings';

const OFFLINE = 'Keine Verbindung. Versuch es gleich noch einmal.';
const FAILED = 'Das hat nicht geklappt. Versuch es gleich noch einmal.';

/** Toms Spiel in Vorbereitung; er hat die Einstellungen offen. */
async function openToms(page: Page) {
  const email = uniqueEmail('tom');
  const tomId = await createAccount(email, 'Tom');
  const gameId = await createGameFor(tomId, { size: 3 });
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
