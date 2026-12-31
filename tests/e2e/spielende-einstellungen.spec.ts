// Das Spiel endet, während Tom in den Einstellungen etwas eingetippt, aber nicht gespeichert hat (Issue #79, Szenarien
// S123, V78, G117–G119), in iPhone-Größe mit WebKit gegen die lokale Supabase. Tom, Anna, alle Adressen und Aufgaben sind
// erfunden.
import { expect, test, type Page } from '@playwright/test';
import {
  addPlayer,
  addTasks,
  adminClient,
  berlinDate,
  createAccount,
  createGameFor,
  endGame,
  fullBoard,
  latestMail,
  startGame,
  uniqueEmail,
} from '../support/local-supabase';
import { openSettings, settingsButton } from '../support/settings';

const OFFLINE = 'Keine Verbindung. Versuch es gleich noch einmal.';
const NO_TITLE = 'Bitte gib einen Titel ein.';
const OVER = 'Dieses Spiel ist schon vorbei.';

/** Toms laufendes Spiel bis morgen mit Anna; Tom hat die Einstellungen offen. */
async function openToms(page: Page) {
  const email = uniqueEmail('tom');
  const tomId = await createAccount(email, 'Tom');
  const gameId = await createGameFor(tomId, { size: 3, ends_on: berlinDate(1) });
  await addTasks(gameId, fullBoard(3, { keyword: false }));
  await addPlayer(gameId, await createAccount(uniqueEmail('anna'), 'Anna'));
  await startGame(gameId);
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
const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true });
const notice = (page: Page) => page.getByRole('status').filter({ hasText: OVER });

/** Tom beendet das Spiel auf dem iPad von Hand. */
async function endOnIpad(gameId: string) {
  const { error } = await adminClient().from('games').update({ ended_at: new Date().toISOString() }).eq('id', gameId);
  expect(error).toBeNull();
}

async function stored(gameId: string) {
  const { data } = await adminClient().from('games').select('title, ends_on').eq('id', gameId).single();
  return data as { title: string; ends_on: string | null };
}

/** So meldet es der Service Worker, wenn die App offen ist (public/sw.js). */
const tapNotification = (page: Page, gameId: string) =>
  page.evaluate(
    (open) => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { open } })),
    `/spiel/${gameId}`,
  );

/** Die Spielseite mit altem Titel und dem Satz im Bild; die Einstellungen sind zu. */
async function expectLeft(page: Page) {
  await expect(settingsButton(page)).toBeVisible();
  await expect(title(page, 'Skiurlaub 2027')).toBeInViewport();
  await expect(notice(page)).toBeInViewport();
}

test.describe('das Spiel ist vorbei: „Zurück“ führt beim ersten Tippen weiter', () => {
  for (const [what, label, typed] of [
    ['S123, V78 geänderter Titel', 'Titel', 'Skiurlaub 2028'],
    ['leerer Titel', 'Titel', ''],
    ['zu langer Titel', 'Titel', 'x'.repeat(61)],
    ['geändertes Enddatum', 'Enddatum (freiwillig)', '2099-03-12'],
  ] as const) {
    test(`${what}: alter Stand, mit „Dieses Spiel ist schon vorbei.“`, async ({ page }) => {
      const { gameId } = await openToms(page);
      // Das Enddatum speichert schon die Auswahl; hier erreicht sie die Datenbank erst nach dem Ende.
      if (label !== 'Titel') await endGame(gameId);
      await page.getByLabel(label).fill(typed);
      if (label === 'Titel') await endGame(gameId);
      const before = await stored(gameId);
      await back(page).click();
      await expectLeft(page);
      expect(await stored(gameId)).toEqual(before);

      // Danach ist nichts mehr offen: Die Einstellungen zeigen das beendete Spiel und gehen wieder zu.
      await openSettings(page);
      await expect(page.getByText('Titel: Skiurlaub 2027')).toBeVisible();
      await expect(page.getByRole('alert').filter({ visible: true })).toHaveCount(0);
      await back(page).click();
      await expect(settingsButton(page)).toBeVisible();
    });
  }

  test('G119 auf dem iPad beendet, halb getippter Titel am Handy: wie S123, und das Spiel steht als beendet da', async ({ page }) => {
    const { gameId } = await openToms(page);
    await page.getByLabel('Titel').fill('Skiurl');
    await endOnIpad(gameId);
    await back(page).click();
    await expectLeft(page);
    await expect(page.getByText(/^Spiel beendet/)).toBeVisible();
    expect((await stored(gameId)).title).toBe('Skiurlaub 2027');
  });

  test('S123 nach Mitternacht steht der Titel schon als Text da: „Zurück“ führt trotzdem weiter (Prüfung, G2)', async ({ page }) => {
    const { gameId } = await openToms(page);
    await page.getByLabel('Titel').fill('Skiurlaub 2028');
    await endGame(gameId);
    await page.clock.setFixedTime(Date.now() + 2 * 24 * 60 * 60 * 1000);
    // Tom kehrt in die App zurück; sie sieht nach und sperrt das Feld.
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(page.getByText('Titel: Skiurlaub 2027')).toBeVisible();
    await back(page).click();
    await expectLeft(page);
    expect((await stored(gameId)).title).toBe('Skiurlaub 2027');
  });

  test('der Satz ist auch zu sehen, wenn Tom vorher weiter unten im Spiel war', async ({ page }) => {
    const { gameId } = await openToms(page);
    await back(page).click();
    await page.evaluate(() => (document.documentElement.style.fontSize = '40px'));
    await page.evaluate(() => window.scrollTo(0, 90));
    // Ohne Playwrights Klick, der die Seite vorher selbst nach oben schöbe.
    await settingsButton(page).evaluate((element: HTMLElement) => element.click());
    await page.getByLabel('Titel').fill('Skiurlaub 2028');
    await endGame(gameId);
    await back(page).click();
    await expect(notice(page)).toBeVisible();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test('Tipp auf eine Mitteilung zu diesem Spiel: Tom landet im Spiel und liest den Satz', async ({ page }) => {
    const { gameId } = await openToms(page);
    await page.getByLabel('Titel').fill('Skiurlaub 2028');
    await endGame(gameId);
    await tapNotification(page, gameId);
    await expectLeft(page);
  });

  test('Tipp auf eine Mitteilung zu einem anderen Spiel: Dort steht der Satz nicht', async ({ page }) => {
    const { gameId, tomId } = await openToms(page);
    const other = await createGameFor(tomId, { title: 'Osterurlaub 2027' });
    await page.getByLabel('Titel').fill('Skiurlaub 2028');
    await endGame(gameId);
    await tapNotification(page, other);
    await expect(title(page, 'Osterurlaub 2027')).toBeVisible();
    await expect(notice(page)).toHaveCount(0);
  });

  test('„Als Vorlage kopieren“ hängt auch nicht fest: erst der Satz am Titel, beim nächsten Tippen die Rückfrage', async ({ page }) => {
    const { gameId } = await openToms(page);
    await page.getByLabel('Titel').fill('Skiurlaub 2028');
    await endGame(gameId);
    const copy = page.getByRole('button', { name: 'Als Vorlage kopieren' });
    await copy.click();
    await expect(page.locator('#title-message')).toHaveText(OVER);
    await expect(page.locator('#title-message')).toBeInViewport();
    await copy.click();
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Kopieren' })).toBeVisible();
  });

  test('nach „Als Vorlage kopieren“ führt „Zurück“ zum beendeten Spiel mit dem Satz (Prüfung, G1)', async ({ page }) => {
    const { gameId } = await openToms(page);
    await page.getByLabel('Titel').fill('Skiurlaub 2028');
    await endOnIpad(gameId);
    await page.getByRole('button', { name: 'Als Vorlage kopieren' }).click();
    await expect(page.locator('#title-message')).toHaveText(OVER);
    await back(page).click();
    await expectLeft(page);
    await expect(page.getByText(/^Spiel beendet/)).toBeVisible();
  });
});

test.describe('ohne Antwort der Datenbank wird nichts verworfen', () => {
  test('G117 das Spiel läuft, das Netz fehlt: Meldung und Eingetipptes bleiben', async ({ page, context }) => {
    await openToms(page);
    await page.getByLabel('Titel').fill('Skiurlaub 2028');
    await context.setOffline(true);
    await back(page).click();
    await expect(page.locator('#title-message')).toHaveText(OFFLINE);
    await expect(title(page, 'Einstellungen')).toBeVisible();
    await expect(page.getByLabel('Titel')).toHaveValue('Skiurlaub 2028');
    await context.setOffline(false);
  });

  test('das Spiel läuft, der Titel ist leer: Meldung, die Seite bleibt', async ({ page }) => {
    const { gameId } = await openToms(page);
    await page.getByLabel('Titel').fill('');
    await back(page).click();
    await expect(page.locator('#title-message')).toHaveText(NO_TITLE);
    await expect(title(page, 'Einstellungen')).toBeVisible();
    await expect(page.getByLabel('Titel')).toHaveValue('');
    expect((await stored(gameId)).title).toBe('Skiurlaub 2027');
  });

  test('G118 die Uhr des Handys geht drei Tage vor, das Spiel läuft noch: Der Titel wird gespeichert', async ({ page }) => {
    const { gameId } = await openToms(page);
    await page.getByLabel('Titel').fill('Skiurlaub 2028');
    await page.clock.setFixedTime(Date.now() + 3 * 24 * 60 * 60 * 1000);
    await back(page).click();
    await expect(title(page, 'Skiurlaub 2028')).toBeVisible();
    await expect(notice(page)).toHaveCount(0);
    await expect.poll(async () => (await stored(gameId)).title).toBe('Skiurlaub 2028');
  });
});

test.describe('ohne Service Worker, weil Playwright Anfragen einer von ihm gesteuerten Seite nicht zuverlässig abfängt', () => {
  test.use({ serviceWorkers: 'block' });

  test('bleibt die Antwort aus, ob das Spiel vorbei ist, lässt sich der leere Titel bald wieder ausfüllen (Prüfung, M1)', async ({ page }) => {
    const { gameId } = await openToms(page);
    await page.route(/\/rest\/v1\/games\?select=game_has_ended/, () => {});
    await page.getByLabel('Titel').fill('');
    await back(page).click();
    await expect(page.locator('#title-message')).toHaveText(NO_TITLE);
    await expect(page.locator('.settings')).not.toHaveAttribute('inert', { timeout: 8000 });
    await page.getByLabel('Titel').fill('Skiurlaub 2028');
    await back(page).click();
    await expect(title(page, 'Skiurlaub 2028')).toBeVisible();
    expect((await stored(gameId)).title).toBe('Skiurlaub 2028');
  });
});
