// Eine Einstellung ist gespeichert, aber die Antwort geht im Funkloch verloren (Issue #82, Szenarien S124, S125, V79,
// G120–G123), in iPhone-Größe mit WebKit gegen die lokale Supabase. Tom, alle Adressen und Aufgaben sind erfunden.
import { expect, test, type Page, type Route } from '@playwright/test';
import { addTasks, adminClient, berlinDate, createAccount, createGameFor, fullBoard, latestMail, uniqueEmail } from '../support/local-supabase';
import { closeSettings, openSettings } from '../support/settings';

const OFFLINE = 'Keine Verbindung. Versuch es gleich noch einmal.';

/** Tom hat ein Spiel in Vorbereitung offen und darin die Einstellungen. */
async function settingsOfTom(page: Page, tasks = 0) {
  const email = uniqueEmail('tom');
  const gameId = await createGameFor(await createAccount(email, 'Tom'));
  if (tasks > 0) await addTasks(gameId, fullBoard(5).slice(0, tasks));
  await page.goto('/');
  await page.getByLabel('Deine Mail-Adresse').fill(email);
  await page.getByRole('button', { name: 'Code schicken' }).click();
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(email)).code);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await page.getByRole('button', { name: /^Skiurlaub 2027/ }).click();
  await openSettings(page);
  return gameId;
}

const lose = (route: Route) => route.abort('internetdisconnected');
const isGames = (url: URL) => url.pathname.endsWith('/rest/v1/games');

/** Fängt das Speichern des Spiels ab; `handle` bekommt, das wievielte es ist. */
async function onSave(page: Page, handle: (route: Route, count: number) => Promise<unknown>) {
  let count = 0;
  await page.route(isGames, (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    count += 1;
    return handle(route, count);
  });
}

/** Das Speichern kommt an, nur die Antwort darauf geht verloren. */
async function loseAnswer(route: Route) {
  expect((await route.fetch()).ok()).toBe(true);
  await lose(route);
}

/** Die Antwort auf das erste Speichern geht verloren, danach ist das Netz wieder da. */
const loseFirstAnswer = (page: Page) => onSave(page, (route, count) => (count === 1 ? loseAnswer(route) : route.continue()));

/** Ab jetzt kommt keine Antwort mehr an; mit `arrives` erreicht das Speichern noch die Datenbank. Liefert das Ende des Funklochs. */
async function deadSpot(page: Page, { arrives }: { arrives: boolean }) {
  let over = false;
  await page.route(/\/(rest|auth)\/v1\//, async (route) => {
    if (over) return route.continue();
    if (arrives && route.request().method() === 'PATCH') return loseAnswer(route);
    return lose(route);
  });
  return async () => {
    over = true;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
  };
}

/** Lässt der Seite Zeit, auf eine Antwort zu reagieren: Dass etwas so bleibt, lässt sich nur mit etwas Wartezeit prüfen. */
const afterReaction = (page: Page) => page.waitForTimeout(500);

async function stored(gameId: string) {
  const { data } = await adminClient().from('games').select('*').eq('id', gameId).single();
  return data as Record<string, unknown>;
}

const freeCell = (page: Page) => page.getByLabel('Freifeld in der Mitte');
const shuffle = (page: Page) => page.getByLabel('Jeder bekommt eine eigene Anordnung');
const proof = (page: Page, label: string) => page.getByRole('group', { name: 'Nachweis für neue Felder' }).getByLabel(label, { exact: true });
const cells = (page: Page) => page.getByTestId('brett').locator('[data-cell]');
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true });
const offlineLine = (page: Page) => page.getByText(/^Ohne Netz ·/);

// Ohne Service Worker, weil Playwright sonst die Anfragen der Seite nicht zuverlässig abfängt.
test.use({ serviceWorkers: 'block' });

test.describe('nur die Antwort geht verloren', () => {
  test('S124, V79 Freifeld: der Schalter steht auf „an“, das Brett zeigt „Frei“, keine Meldung bleibt', async ({ page }) => {
    const gameId = await settingsOfTom(page);
    await loseFirstAnswer(page);
    await freeCell(page).click();
    await expect.poll(async () => (await stored(gameId)).free_cell).toBe(true);
    await afterReaction(page);
    await expect(freeCell(page)).toBeChecked();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(offlineLine(page)).toHaveCount(0);
    await closeSettings(page);
    await expect(cells(page).nth(12)).toHaveText('Frei');
  });

  test('S125 Größe von 5×5 auf 4×4: Auswahl und Brett zeigen 4×4, die übrigen Aufgaben stehen daneben', async ({ page }) => {
    const gameId = await settingsOfTom(page, 25);
    await loseFirstAnswer(page);
    await page.getByLabel('Größe').selectOption('4');
    await expect.poll(async () => (await stored(gameId)).size).toBe(4);
    await afterReaction(page);
    await expect(page.getByLabel('Größe')).toHaveValue('4');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(offlineLine(page)).toHaveCount(0);
    await closeSettings(page);
    await expect(cells(page)).toHaveCount(16);
    await expect(page.getByRole('list', { name: 'Nicht mehr auf dem Brett' }).getByRole('listitem')).toHaveCount(9);
  });

  test('die übrigen Schalter und die Nachweise zeigen ebenso, was gespeichert ist', async ({ page }) => {
    const gameId = await settingsOfTom(page);
    await onSave(page, loseAnswer);
    const before = await stored(gameId);
    const wasOn = before.shuffle_per_player as boolean;
    await shuffle(page).click();
    await expect.poll(async () => (await stored(gameId)).shuffle_per_player).toBe(!wasOn);
    await proof(page, 'Video').click();
    await expect.poll(async () => (await stored(gameId)).default_proof_types).toEqual(['video']);
    await afterReaction(page);
    await expect(shuffle(page)).toBeChecked({ checked: !wasOn });
    await expect(proof(page, 'Video')).toBeChecked();
    await expect(proof(page, 'Keiner')).not.toBeChecked();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(offlineLine(page)).toHaveCount(0);
  });

  test('Titel und Enddatum gelten als gespeichert, und „Zurück“ führt ins Spiel', async ({ page }) => {
    const gameId = await settingsOfTom(page);
    let saves = 0;
    await onSave(page, (route, count) => {
      saves = count;
      return loseAnswer(route);
    });
    const endsOn = berlinDate(7);
    await page.getByLabel('Enddatum (freiwillig)').fill(endsOn);
    await page.getByLabel('Titel').fill('Skiurlaub 2028 ');
    await closeSettings(page);
    await expect(heading(page, 'Skiurlaub 2028')).toBeVisible();
    expect(await stored(gameId)).toMatchObject({ title: 'Skiurlaub 2028', ends_on: endsOn });
    // Nichts wird doppelt gesendet.
    expect(saves).toBe(2);
  });
});

test.describe('Grenzfälle', () => {
  test('G120 die Änderung kam gar nicht an: der Schalter springt zurück, die Meldung bleibt', async ({ page }) => {
    const gameId = await settingsOfTom(page);
    await onSave(page, lose);
    await freeCell(page).click();
    await expect(page.locator('#settings-message')).toHaveText(OFFLINE);
    await expect(freeCell(page)).not.toBeChecked();
    // Auch nachdem die Seite mit Netz neu geladen hat.
    await expect(offlineLine(page)).toHaveCount(0);
    await expect(page.locator('#settings-message')).toHaveText(OFFLINE);
    expect((await stored(gameId)).free_cell).toBe(false);
  });

  test('G121 das Netz bleibt weg: letzter Stand mit Meldung; ist es zurück, stimmt die Anzeige, und die Meldung verschwindet', async ({ page }) => {
    const gameId = await settingsOfTom(page);
    const end = await deadSpot(page, { arrives: true });
    await freeCell(page).click();
    await expect(page.locator('#settings-message')).toHaveText(OFFLINE);
    await expect(freeCell(page)).not.toBeChecked();
    expect((await stored(gameId)).free_cell).toBe(true);
    await end();
    await expect(freeCell(page)).toBeChecked();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await closeSettings(page);
    await expect(cells(page).nth(12)).toHaveText('Frei');
  });

  test('G121 kam die Änderung im Funkloch nicht an, bleibt die Meldung auch danach stehen', async ({ page }) => {
    await settingsOfTom(page);
    const end = await deadSpot(page, { arrives: false });
    await freeCell(page).click();
    await expect(page.locator('#settings-message')).toHaveText(OFFLINE);
    await end();
    await expect(offlineLine(page)).toHaveCount(0);
    await expect(freeCell(page)).not.toBeChecked();
    await expect(page.locator('#settings-message')).toHaveText(OFFLINE);
  });

  test('G121 beim Titel: er bleibt stehen; ist das Netz zurück, verschwindet die Meldung', async ({ page }) => {
    const gameId = await settingsOfTom(page);
    const end = await deadSpot(page, { arrives: true });
    await page.getByLabel('Titel').fill('Skiurlaub 2028');
    await page.getByLabel('Titel').blur();
    await expect(page.locator('#title-message')).toHaveText(OFFLINE);
    await expect(page.getByLabel('Titel')).toHaveValue('Skiurlaub 2028');
    expect((await stored(gameId)).title).toBe('Skiurlaub 2028');
    await end();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.getByLabel('Titel')).toHaveValue('Skiurlaub 2028');
  });

  test('G122 Tom tippt währenddessen einen neuen Titel: er bleibt stehen', async ({ page }) => {
    const gameId = await settingsOfTom(page);
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await onSave(page, async (route, count) => {
      if (count > 1) return route.continue();
      await held;
      return loseAnswer(route);
    });
    await freeCell(page).click();
    await page.getByLabel('Titel').fill('Skiurlaub 20');
    release();
    await expect.poll(async () => (await stored(gameId)).free_cell).toBe(true);
    await afterReaction(page);
    await expect(freeCell(page)).toBeChecked();
    await expect(page.getByLabel('Titel')).toHaveValue('Skiurlaub 20');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(offlineLine(page)).toHaveCount(0);
    await page.getByLabel('Titel').fill('Skiurlaub 2028');
    await closeSettings(page);
    await expect(heading(page, 'Skiurlaub 2028')).toBeVisible();
  });

  test('G123 schnell zweimal umgeschaltet, nur die erste Antwort geht verloren: am Ende steht da, was gespeichert ist', async ({ page }) => {
    const gameId = await settingsOfTom(page);
    let saves = 0;
    await onSave(page, async (route, count) => {
      saves = count;
      // Langsam genug, dass der zweite Tipp vor der ersten Antwort kommt.
      await new Promise((resolve) => setTimeout(resolve, 500));
      return count === 1 ? loseAnswer(route) : route.continue();
    });
    await freeCell(page).click();
    await freeCell(page).click();
    await expect.poll(() => saves).toBe(2);
    await expect.poll(async () => (await stored(gameId)).free_cell).toBe(false);
    await afterReaction(page);
    await expect(freeCell(page)).not.toBeChecked();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(offlineLine(page)).toHaveCount(0);
  });

  for (const [name, lost] of [
    ['', false],
    [', auch wenn die Antwort aufs Speichern verloren ging (Prüfung M1)', true],
  ] as const) {
    test(`V79 ein überholtes Nachladen setzt einen Schalter nicht auf den alten Stand zurück${name}`, async ({ page }) => {
      const gameId = await settingsOfTom(page);
      if (lost) await loseFirstAnswer(page);
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      let reads = 0;
      let delivered = false;
      await page.route(isGames, async (route) => {
        if (route.request().method() !== 'GET') return route.fallback();
        reads += 1;
        if (reads > 1) return route.continue();
        // Gelesen vor der Änderung, angekommen danach.
        const response = await route.fetch();
        await held;
        await route.fulfill({ response });
        delivered = true;
      });
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await expect.poll(() => reads).toBeGreaterThan(0);
      await freeCell(page).click();
      await expect.poll(async () => (await stored(gameId)).free_cell).toBe(true);
      await afterReaction(page);
      await expect(freeCell(page)).toBeChecked();
      release();
      await expect.poll(() => delivered).toBe(true);
      await afterReaction(page);
      await expect(freeCell(page)).toBeChecked();
      expect((await stored(gameId)).free_cell).toBe(true);
    });
  }

  test('ein inzwischen auf einem anderen Gerät geänderter Titel wird beim Umschalten nicht wieder überschrieben', async ({ page }) => {
    const gameId = await settingsOfTom(page);
    await loseFirstAnswer(page);
    await adminClient().from('games').update({ title: 'Skiurlaub 2028' }).eq('id', gameId);
    await freeCell(page).click();
    await expect.poll(async () => (await stored(gameId)).free_cell).toBe(true);
    await closeSettings(page);
    await expect(heading(page, 'Skiurlaub 2028')).toBeVisible();
    expect((await stored(gameId)).title).toBe('Skiurlaub 2028');
  });

  test('das gilt auch, wenn man auf „Zurück“ tippt, während der Schalter noch speichert (Prüfung M2)', async ({ page }) => {
    const gameId = await settingsOfTom(page);
    await onSave(page, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 700));
      return route.continue();
    });
    const endsOn = berlinDate(7);
    await adminClient().from('games').update({ title: 'Skiurlaub 2028', ends_on: endsOn }).eq('id', gameId);
    await freeCell(page).click();
    await closeSettings(page);
    await expect(heading(page, 'Skiurlaub 2028')).toBeVisible();
    expect(await stored(gameId)).toMatchObject({ title: 'Skiurlaub 2028', ends_on: endsOn, free_cell: true });
  });

  test('ein gerade entferntes Enddatum kommt durch ein Nachladen nicht zurück (Prüfung G1)', async ({ page }) => {
    const gameId = await settingsOfTom(page);
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await onSave(page, async (route, count) => {
      if (count > 1) return route.continue();
      const response = await route.fetch();
      await held;
      return route.fulfill({ response });
    });
    const endDate = page.getByLabel('Enddatum (freiwillig)');
    const endsOn = berlinDate(7);
    await endDate.fill(endsOn);
    await expect.poll(async () => (await stored(gameId)).ends_on).toBe(endsOn);
    await page.getByRole('button', { name: 'Enddatum entfernen' }).click();
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await afterReaction(page);
    release();
    await expect.poll(async () => (await stored(gameId)).ends_on).toBeNull();
    await afterReaction(page);
    await expect(endDate).toHaveValue('');
    await closeSettings(page);
    expect((await stored(gameId)).ends_on).toBeNull();
  });
});
