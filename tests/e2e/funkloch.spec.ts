// Funkloch, obwohl das Handy „online“ meldet (Issue #75, Szenarien G1–G5, V1, V2, S1, S2), in iPhone-Größe mit WebKit
// gegen die lokale Supabase. Tom, Anna, alle Adressen und Aufgaben sind erfunden.
import { expect, test as base, type Page } from '@playwright/test';
import {
  addPlayer,
  addTasks,
  adminClient,
  createAccount,
  createGameFor,
  fullBoard,
  latestMail,
  localSupabase,
  startGame,
  uniqueEmail,
} from '../support/local-supabase';

const OFFLINE = 'Keine Verbindung. Versuch es gleich noch einmal.';
const FAILED = 'Das hat nicht geklappt. Versuch es gleich noch einmal.';

// Ohne Service Worker, weil Playwright Anfragen einer von ihm gesteuerten Seite nicht zuverlässig abfängt.
const test = base.extend({ serviceWorkers: 'block' });

// Die Bibliothek versucht das Erneuern der Anmeldung rund 26 Sekunden lang selbst, bevor sie aufgibt.
const REFRESH_GIVES_UP = 45_000;

/** Meldet ein neues Konto mit Namen an und liefert seine Kennung; danach ist „Meine Spiele“ zu sehen. */
async function signIn(page: Page, name: string): Promise<string> {
  const email = uniqueEmail(name.toLowerCase());
  const id = await createAccount(email, name);
  await page.goto('/');
  await page.getByLabel('Deine Mail-Adresse').fill(email);
  await page.getByRole('button', { name: 'Code schicken' }).click();
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(email)).code);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await expect(page.getByRole('heading', { name: `Hallo ${name}`, exact: true })).toBeVisible();
  return id;
}

const gameEntry = (page: Page) => page.getByRole('listitem').filter({ hasText: 'Skiurlaub 2027' });
const card = (page: Page) => page.getByRole('dialog');
const retry = (page: Page) => page.getByRole('button', { name: 'Nochmal versuchen' });

/** Anna steht auf dem Brett in Toms gestartetem Spiel. */
async function annaInRunningGame(page: Page): Promise<{ gameId: string; annaId: string }> {
  const gameId = await createGameFor(await createAccount(uniqueEmail('tom'), 'Tom'));
  await addTasks(gameId, fullBoard(5));
  const annaId = await signIn(page, 'Anna');
  await addPlayer(gameId, annaId);
  await startGame(gameId);
  await page.reload();
  await gameEntry(page).getByRole('button').click();
  await expect(page.getByText('0 von 25 erledigt')).toBeVisible();
  return { gameId, annaId };
}

/** Funkloch: Alle Anfragen an die Datenbank reißen ab, das Gerät bleibt „online“. */
async function loseConnection(page: Page, path = '/') {
  const { origin } = new URL(localSupabase().API_URL);
  await page.route((url) => url.origin === origin && url.pathname.startsWith(path), (route) => route.abort('connectionreset'));
  expect(await page.evaluate(() => navigator.onLine)).toBe(true);
}

/** Über eine Stunde im Hintergrund: Die gespeicherte Anmeldung ist abgelaufen. */
async function expireSession(page: Page) {
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((name) => /^sb-.*-auth-token$/.test(name))!;
    const session = JSON.parse(localStorage.getItem(key)!) as { expires_at: number };
    localStorage.setItem(key, JSON.stringify({ ...session, expires_at: Math.floor(Date.now() / 1000) - 60 }));
  });
}

/** Wann die gespeicherte Anmeldung abläuft, in Sekunden ab jetzt; `null` ohne Anmeldung. */
const sessionSeconds = (page: Page) =>
  page.evaluate(() => {
    const key = Object.keys(localStorage).find((name) => /^sb-.*-auth-token$/.test(name));
    return key ? (JSON.parse(localStorage.getItem(key)!) as { expires_at: number }).expires_at - Date.now() / 1000 : null;
  });

/** Zurück in die App; wie im Browser erreicht das Ereignis auch das Fenster, an dem die Anmeldung lauscht. */
const returnToApp = (page: Page) =>
  page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));

test.describe('Verbindung reißt ab, das Gerät meldet „online“', () => {
  test('G1 „Meine Spiele“: „Keine Verbindung“, danach klappt „Nochmal versuchen“', async ({ page }) => {
    await createGameFor(await signIn(page, 'Tom'));
    await loseConnection(page, '/rest/v1/games');
    await page.reload();
    await expect(page.getByRole('alert')).toHaveText(OFFLINE, { timeout: 20_000 });
    await page.unrouteAll();
    await retry(page).click();
    await expect(gameEntry(page)).toBeVisible();
  });

  test('G1 schon beim Laden des Namens nach dem Öffnen: dieselbe Meldung', async ({ page }) => {
    await signIn(page, 'Tom');
    await loseConnection(page, '/rest/v1/');
    await page.reload();
    await expect(page.getByRole('alert')).toHaveText(OFFLINE, { timeout: 20_000 });
  });

  test('G2 „Erledigt“: Meldung in der Karte, das Feld bleibt offen; danach klappt es', async ({ page }) => {
    await annaInRunningGame(page);
    await page.getByTestId('brett').getByRole('button', { name: /Aufgabe 7/ }).click();
    await loseConnection(page);
    await card(page).getByRole('button', { name: 'Erledigt' }).click();
    await expect(card(page).getByRole('alert')).toHaveText(OFFLINE);
    await expect(page.getByText('0 von 25 erledigt')).toBeVisible();
    await page.unrouteAll();
    await card(page).getByRole('button', { name: 'Erledigt' }).click();
    await expect(page.getByText('1 von 25 erledigt')).toBeVisible();
  });

  test('beim Speichern einer Einstellung: dieselbe Meldung', async ({ page }) => {
    await createGameFor(await signIn(page, 'Tom'));
    await page.reload();
    await gameEntry(page).getByRole('button').click();
    await expect(page.getByLabel('Größe')).toBeVisible();
    await loseConnection(page);
    await page.getByLabel('Größe').selectOption('4');
    await expect(page.getByRole('alert')).toHaveText(OFFLINE);
  });

  test('bei „Bitte bestätigen“ auf der Startseite (#8): dieselbe Meldung', async ({ page }) => {
    await signIn(page, 'Tom');
    await loseConnection(page, '/rest/v1/rpc/open_requests');
    await page.reload();
    await expect(page.getByRole('alert')).toHaveText(OFFLINE, { timeout: 20_000 });
  });
});

test.describe('Anmeldung wird im Funkloch erneuert', () => {
  test('G3, G5, G4 „Keine Verbindung“ statt 42501; ist das Netz zurück, klappt der erste Tipp, auf derselben Seite', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await annaInRunningGame(page);
    await expireSession(page);
    await loseConnection(page);
    await returnToApp(page);
    await expect(page.getByRole('alert')).toHaveText(OFFLINE, { timeout: REFRESH_GIVES_UP });

    // G5: Das Netz ist noch weg.
    await retry(page).click();
    await expect(page.getByRole('alert')).toHaveText(OFFLINE);
    expect(await sessionSeconds(page)).not.toBeNull();

    // G4: Nach 10 Sekunden ist es zurück, also noch mitten in der Minute, die sich die Bibliothek den Fehlschlag merkt.
    await page.waitForTimeout(10_000);
    await page.unrouteAll();
    await retry(page).click();
    await expect(page.getByRole('alert')).toHaveCount(0, { timeout: 5_000 });
    await expect(page.getByText('0 von 25 erledigt')).toBeVisible();
    expect(await sessionSeconds(page)).toBeGreaterThan(60);

    // Und die Anmeldung gilt wirklich: Abhaken geht.
    await page.getByTestId('brett').getByRole('button', { name: /Aufgabe 7/ }).click();
    await card(page).getByRole('button', { name: 'Erledigt' }).click();
    await expect(page.getByText('1 von 25 erledigt')).toBeVisible();
  });

  test('G3 nur das Erneuern scheitert, Abfragen kämen durch: „Keine Verbindung“, nie 42501', async ({ page }) => {
    test.setTimeout(120_000);
    await annaInRunningGame(page);
    await expireSession(page);
    await loseConnection(page, '/auth/v1/token');
    await returnToApp(page);
    await expect(page.getByRole('alert')).toHaveText(OFFLINE, { timeout: REFRESH_GIVES_UP });
    await expect(page.getByText('0 von 25 erledigt')).toBeVisible();
  });

  test('G4 statt „Nochmal versuchen“ gleich „Erledigt“: klappt beim ersten Tipp', async ({ page }) => {
    test.setTimeout(120_000);
    await annaInRunningGame(page);
    await expireSession(page);
    await loseConnection(page);
    await page.getByTestId('brett').getByRole('button', { name: /Aufgabe 7/ }).click();
    await card(page).getByRole('button', { name: 'Erledigt' }).click();
    await expect(card(page).getByRole('alert')).toHaveText(OFFLINE, { timeout: REFRESH_GIVES_UP });
    await page.unrouteAll();
    await card(page).getByRole('button', { name: 'Erledigt' }).click();
    await expect(page.getByText('1 von 25 erledigt')).toBeVisible({ timeout: 5_000 });
  });

  test('V2 Konto inzwischen gelöscht: „Nochmal versuchen“ führt nach dem Funkloch zur Anmeldung', async ({ page }) => {
    test.setTimeout(120_000);
    const { annaId } = await annaInRunningGame(page);
    await expireSession(page);
    await loseConnection(page);
    await returnToApp(page);
    await expect(page.getByRole('alert')).toHaveText(OFFLINE, { timeout: REFRESH_GIVES_UP });
    const { error } = await adminClient().auth.admin.deleteUser(annaId);
    expect(error).toBeNull();
    await page.unrouteAll();
    await retry(page).click();
    await expect(page.getByLabel('Deine Mail-Adresse')).toBeVisible();
    expect(await sessionSeconds(page)).toBeNull();
  });
});

test.describe('Gegenproben', () => {
  test('V1 die Datenbank lehnt ab, obwohl Anna angemeldet ist: weiter mit technischem Hinweis', async ({ page }) => {
    await signIn(page, 'Anna');
    await page.route(/\/rest\/v1\/games/, (route) =>
      route.fulfill({ status: 403, json: { code: '42501', message: 'permission denied for table games', details: null, hint: null } }),
    );
    await page.reload();
    await expect(page.getByRole('alert')).toContainText(FAILED);
    await expect(page.getByRole('alert')).toContainText('Technischer Hinweis: 42501');
  });

  test('V2 Konto gelöscht, gutes Netz: Anna landet bei der Anmeldung', async ({ page }) => {
    const { annaId } = await annaInRunningGame(page);
    const { error } = await adminClient().auth.admin.deleteUser(annaId);
    expect(error).toBeNull();
    await expireSession(page);
    await returnToApp(page);
    await expect(page.getByLabel('Deine Mail-Adresse')).toBeVisible();
  });

  test('S1 gutes Netz und abgelaufene Anmeldung: wird im Hintergrund erneuert, ohne Meldung', async ({ page }) => {
    await annaInRunningGame(page);
    await expireSession(page);
    await returnToApp(page);
    await expect.poll(() => sessionSeconds(page)).toBeGreaterThan(60);
    await page.getByTestId('brett').getByRole('button', { name: /Aufgabe 7/ }).click();
    await card(page).getByRole('button', { name: 'Erledigt' }).click();
    await expect(page.getByText('1 von 25 erledigt')).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('S2 Flugmodus mit abgelaufener Anmeldung: „Keine Verbindung“ ohne Wartezeit', async ({ page, context }) => {
    await annaInRunningGame(page);
    await expireSession(page);
    await context.setOffline(true);
    await returnToApp(page);
    await expect(page.getByRole('alert')).toHaveText(OFFLINE, { timeout: 2_000 });
    await context.setOffline(false);
  });
});
