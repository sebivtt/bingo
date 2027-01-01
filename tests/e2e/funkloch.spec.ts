// Funkloch, obwohl das Handy „online“ meldet (Issue #75, Szenarien G1–G5, V1, V2, S1, S2), in iPhone-Größe mit WebKit
// gegen die lokale Supabase. Tom, Anna, alle Adressen und Aufgaben sind erfunden.
import { errors, expect, test as base, type Page } from '@playwright/test';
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
import { withoutSavedState } from '../support/saved-state';
import { openSettings } from '../support/settings';
import { closeProfile, openProfile } from '../support/profile';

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

/**
 * Über eine Stunde im Hintergrund: Die gespeicherte Anmeldung ist abgelaufen. Soll das Erneuern am
 * fehlenden Netz scheitern, erst aufrufen, wenn das Netz schon weg ist: Sonst erneuert die App sie manchmal noch schnell,
 * und es gibt nichts mehr zu prüfen (Issue #140, F13).
 */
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
    await withoutSavedState(page);
    await loseConnection(page, '/rest/v1/games');
    await page.reload();
    await expect(page.getByRole('alert')).toHaveText(OFFLINE, { timeout: 20_000 });
    await page.unrouteAll();
    await retry(page).click();
    await expect(gameEntry(page)).toBeVisible();
  });

  test('G1 schon beim Laden des Namens nach dem Öffnen: dieselbe Meldung', async ({ page }) => {
    await signIn(page, 'Tom');
    await withoutSavedState(page);
    await loseConnection(page, '/rest/v1/');
    await page.reload();
    await expect(page.getByRole('alert')).toHaveText(OFFLINE, { timeout: 20_000 });
  });

  test('G2 „Doch nicht erledigt“: Meldung in der Karte, das Feld bleibt erledigt; danach klappt es („Erledigt“ wartet seit #41)', async ({ page }) => {
    await annaInRunningGame(page);
    await page.getByTestId('brett').getByRole('button', { name: /Aufgabe 7/ }).click();
    await card(page).getByRole('button', { name: 'Erledigt' }).click();
    await expect(page.getByText('1 von 25 erledigt')).toBeVisible();
    await page.getByTestId('brett').getByRole('button', { name: /Aufgabe 7/ }).click();
    await loseConnection(page);
    await card(page).getByRole('button', { name: 'Doch nicht erledigt' }).click();
    await card(page).getByRole('button', { name: 'Zurücknehmen' }).click();
    await expect(card(page).getByRole('alert')).toHaveText(OFFLINE);
    await expect(page.getByText('1 von 25 erledigt')).toBeVisible();
    await page.unrouteAll();
    await card(page).getByRole('button', { name: 'Zurücknehmen' }).click();
    await expect(page.getByText('0 von 25 erledigt')).toBeVisible();
  });

  test('beim Speichern einer Einstellung: dieselbe Meldung', async ({ page }) => {
    await createGameFor(await signIn(page, 'Tom'));
    await page.reload();
    await gameEntry(page).getByRole('button').click();
    await openSettings(page);
    await expect(page.getByLabel('Größe')).toBeVisible();
    await loseConnection(page);
    await page.getByLabel('Größe').selectOption('4');
    await expect(page.getByRole('alert')).toHaveText(OFFLINE);
  });

  test('bei „Bitte bestätigen“ auf der Startseite (#8): dieselbe Meldung', async ({ page }) => {
    await signIn(page, 'Tom');
    await withoutSavedState(page);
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
    await loseConnection(page);
    await expireSession(page);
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
    // Die Meldung geht seit #83 schon beim Antippen weg, der Knopf erst, wenn es geklappt hat.
    await expect(retry(page)).toHaveCount(0, { timeout: 5_000 });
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
    await loseConnection(page, '/auth/v1/token');
    await expireSession(page);
    await returnToApp(page);
    await expect(page.getByRole('alert')).toHaveText(OFFLINE, { timeout: REFRESH_GIVES_UP });
    await expect(page.getByText('0 von 25 erledigt')).toBeVisible();
  });

  // Bis #41 brachte „Erledigt“ hier die Meldung; seitdem wartet der Haken auf dem Handy.
  test('G4 „Erledigt“ im Funkloch wartet; ist das Netz zurück, gehen dieser und der nächste Haken gleich hinaus', async ({ page }) => {
    test.setTimeout(120_000);
    await annaInRunningGame(page);
    await loseConnection(page);
    await expireSession(page);
    const cell = (task: number) => page.getByTestId('brett').getByRole('button', { name: new RegExp(`Aufgabe ${task}\\b`) });
    await cell(7).click();
    await card(page).getByRole('button', { name: 'Erledigt' }).click();
    await expect(cell(7)).toHaveAccessibleName(/, erledigt, wartet auf Netz/, { timeout: 8_000 });
    await page.unrouteAll();
    await cell(8).click();
    await card(page).getByRole('button', { name: 'Erledigt' }).click();
    for (const task of [7, 8]) await expect(cell(task)).toHaveAccessibleName(/, erledigt(?!, wartet)/, { timeout: 10_000 });
    await expect(page.getByText('2 von 25 erledigt')).toBeVisible();
  });

  test('V2 Konto inzwischen gelöscht: „Nochmal versuchen“ führt nach dem Funkloch zur Anmeldung', async ({ page }) => {
    test.setTimeout(120_000);
    const { annaId } = await annaInRunningGame(page);
    await loseConnection(page);
    await expireSession(page);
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

test.describe('Funde der unabhängigen Prüfung', () => {
  /** Zählt, wie oft die App versucht hat, die Anmeldung zu erneuern. */
  function countRefreshes(page: Page) {
    const count = { value: 0 };
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().includes('/auth/v1/token')) count.value += 1;
    });
    return count;
  }

  test('Befund 1: Netz nach über einer Minute zurück, während die Bibliothek selbst wieder probiert: erster Tipp klappt sofort', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.clock.install();
    await annaInRunningGame(page);
    await loseConnection(page);
    await expireSession(page);
    await returnToApp(page);
    await expect(page.getByRole('alert')).toHaveText(OFFLINE, { timeout: REFRESH_GIVES_UP });
    const refreshes = countRefreshes(page);
    await page.clock.fastForward(65_000);
    // Nach dem 6. Versuch wartet die Bibliothek über 6 Sekunden bis zum nächsten.
    await expect.poll(() => refreshes.value, { timeout: 30_000 }).toBeGreaterThanOrEqual(6);
    await page.unrouteAll();
    await retry(page).click();
    await expect(page.getByRole('alert')).toHaveCount(0, { timeout: 3_000 });
    // Die Meldung geht seit #83 schon beim Antippen weg, der Knopf erst, wenn es geklappt hat.
    await expect(retry(page)).toHaveCount(0, { timeout: 3_000 });
  });

  test('Befund 1: dasselbe nach dem Flugmodus', async ({ page, context }) => {
    test.setTimeout(60_000);
    await annaInRunningGame(page);
    await context.setOffline(true);
    const refreshes = countRefreshes(page);
    await expireSession(page);
    await returnToApp(page);
    await expect(page.getByRole('alert')).toHaveText(OFFLINE);
    await expect.poll(() => refreshes.value, { timeout: 30_000 }).toBeGreaterThanOrEqual(6);
    await context.setOffline(false);
    // Meist verbindet sich die App im selben Augenblick selbst wieder, und der Knopf verschwindet vor dem Tipp (#140, F10).
    // Das gilt auch; entscheidend ist, dass die Meldung in 3 Sekunden weg ist. Bleibt der Knopf stehen, wird er angetippt.
    await Promise.all([
      expect(page.getByRole('alert')).toHaveCount(0, { timeout: 3_000 }),
      retry(page)
        .click({ timeout: 3_000 })
        .catch((error: unknown) => {
          if (!(error instanceof errors.TimeoutError)) throw error;
        }),
    ]);
  });

  test('Befund 2: der Anmeldedienst antwortet mit 503: beim Wiederholen kommt die Meldung sofort', async ({ page }) => {
    test.setTimeout(120_000);
    await annaInRunningGame(page);
    // „Doch nicht erledigt“, weil „Erledigt“ seit #41 auf dem Handy wartet.
    const cell = page.getByTestId('brett').getByRole('button', { name: /Aufgabe 7/ });
    await cell.click();
    await card(page).getByRole('button', { name: 'Erledigt' }).click();
    await expect(page.getByText('1 von 25 erledigt')).toBeVisible();
    await loseConnection(page);
    await expireSession(page);
    await cell.click();
    await card(page).getByRole('button', { name: 'Doch nicht erledigt' }).click();
    const done = card(page).getByRole('button', { name: 'Zurücknehmen' });
    await done.click();
    await expect(card(page).getByRole('alert')).toHaveText(OFFLINE, { timeout: REFRESH_GIVES_UP });
    // Das übrige Netz bleibt weg: Kurz ganz ohne Störung erneuerte sich die Anmeldung manchmal schon von selbst.
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    await page.route(/\/auth\/v1\/token/, (route) =>
      route.request().method() === 'OPTIONS'
        ? route.fulfill({ status: 204, headers: cors })
        : route.fulfill({ status: 503, body: '{}', headers: cors }),
    );
    const asked = page.waitForRequest(/\/auth\/v1\/token/);
    await done.click();
    await asked;
    await expect(done).toBeEnabled({ timeout: 3_000 });
    await expect(card(page).getByRole('alert')).toHaveText(OFFLINE);
  });

  test('Befund 3: App im Funkloch gestartet: bleibt angemeldet, danach klappt „Nochmal versuchen“', async ({ page }) => {
    test.setTimeout(120_000);
    await signIn(page, 'Anna');
    await withoutSavedState(page);
    await loseConnection(page);
    await expireSession(page);
    await page.reload();
    await expect(page.getByRole('alert')).toHaveText(OFFLINE, { timeout: REFRESH_GIVES_UP });
    await page.unrouteAll();
    await retry(page).click();
    await expect(page.getByRole('heading', { name: 'Hallo Anna', exact: true })).toBeVisible();
  });

  test('Befund 4: Name speichern im Funkloch: „Keine Verbindung“, das Eingetippte bleibt, danach klappt es', async ({ page }) => {
    await signIn(page, 'Anna');
    await openProfile(page);
    await page.getByRole('button', { name: 'Name ändern' }).click();
    await page.getByRole('textbox').fill('Annika');
    await loseConnection(page);
    await page.getByRole('button', { name: 'Speichern' }).click();
    await expect(page.getByRole('alert')).toHaveText(OFFLINE);
    await expect(page.getByRole('textbox')).toHaveValue('Annika');
    await page.unrouteAll();
    await page.getByRole('button', { name: 'Speichern' }).click();
    await closeProfile(page);
    await expect(page.getByRole('heading', { name: 'Hallo Annika', exact: true })).toBeVisible();
  });

  test('Name speichern im Flugmodus mit abgelaufener Anmeldung: Meldung ohne Wartezeit (S2)', async ({ page, context }) => {
    await signIn(page, 'Anna');
    await openProfile(page);
    await page.getByRole('button', { name: 'Name ändern' }).click();
    await page.getByRole('textbox').fill('Annika');
    await context.setOffline(true);
    await expireSession(page);
    await page.getByRole('button', { name: 'Speichern' }).click();
    await expect(page.getByRole('alert')).toHaveText(OFFLINE, { timeout: 2_000 });
    await context.setOffline(false);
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
    await context.setOffline(true);
    await expireSession(page);
    await returnToApp(page);
    await expect(page.getByRole('alert')).toHaveText(OFFLINE, { timeout: 2_000 });
    await context.setOffline(false);
  });
});
