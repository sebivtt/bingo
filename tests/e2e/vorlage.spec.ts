// „Als Vorlage kopieren“ (Issue #13, Szenarien S68, S69, S73, V55, G54, G55), in iPhone-Größe mit WebKit gegen die lokale
// Supabase. Tom, Anna, alle Adressen und Aufgaben sind erfunden.
import { expect, test, type Page } from '@playwright/test';
import {
  addPlayer,
  addTasks,
  adminClient,
  createAccount,
  createGameFor,
  endGame,
  fullBoard,
  latestMail,
  startGame,
  uniqueEmail,
} from '../support/local-supabase';
import { closeSettings, openSettings } from '../support/settings';

const OFFLINE = 'Keine Verbindung. Versuch es gleich noch einmal.';
const COPIED = 'Kopie angelegt. Pass Titel und Enddatum in den Einstellungen an.';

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

/** Eintrag mit genau diesem Titel in „Meine Spiele“. */
const entry = (page: Page, title: string) =>
  page.getByRole('listitem').filter({ has: page.getByText(title, { exact: true }) }).filter({ has: page.getByRole('button') });

async function openGame(page: Page, title = 'Skiurlaub 2027') {
  await page.reload();
  await entry(page, title).getByRole('button').click();
  await expect(page.getByRole('heading', { level: 1, name: title, exact: true })).toBeVisible();
}

const copyButton = (page: Page) => page.getByRole('button', { name: 'Als Vorlage kopieren' });
const dialog = (page: Page) => page.getByRole('dialog');

async function gamesOf(userId: string) {
  const { data, error } = await adminClient().from('games').select('id, title').eq('creator_id', userId);
  if (error) throw error;
  return data;
}

async function taskCount(gameId: string) {
  const { count } = await adminClient().from('tasks').select('id', { count: 'exact', head: true }).eq('game_id', gameId);
  return count;
}

/** Ein volles 5×5-Spiel von Tom mit Anna; angemeldet ist `me`. */
async function toms5x5(page: Page, me: 'Tom' | 'Anna', fields: Record<string, unknown> = {}) {
  const mine = await signIn(page, me);
  const other = await createAccount(uniqueEmail('andere'), me === 'Tom' ? 'Anna' : 'Tom');
  const [tomId, annaId] = me === 'Tom' ? [mine, other] : [other, mine];
  const gameId = await createGameFor(tomId, { size: 5, ...fields });
  await addTasks(gameId, fullBoard(5));
  await addPlayer(gameId, annaId);
  return { gameId, tomId, annaId };
}

test.describe('erlaubt', () => {
  test('S68, S73 Tom kopiert das beendete Spiel, passt Titel und Enddatum an; das Original bleibt', async ({ page }) => {
    const { gameId, tomId } = await toms5x5(page, 'Tom', { shuffle_per_player: false });
    await startGame(gameId);
    await endGame(gameId, 2);
    await openGame(page);
    await openSettings(page);
    await copyButton(page).click();
    await expect(dialog(page)).toContainText(
      'Neues Spiel aus ‚Skiurlaub 2027‘ anlegen? Aufgaben und Einstellungen werden übernommen, Mitspieler, Haken und Fotos nicht.',
    );
    await dialog(page).getByRole('button', { name: 'Abbrechen' }).click();
    await expect(dialog(page)).toBeHidden();
    expect(await gamesOf(tomId)).toHaveLength(1);

    await copyButton(page).click();
    await dialog(page).getByRole('button', { name: 'Kopieren' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Skiurlaub 2027 (Kopie)' })).toBeVisible();
    // Der Knopf steht unten in den Einstellungen; der Hinweis oben im Spiel muss trotzdem zu sehen sein.
    await expect(page.getByText(COPIED)).toBeInViewport();
    await expect(page.getByTestId('brett').getByRole('button', { name: 'Aufgabe 25' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Spiel starten' })).toBeVisible();

    await openSettings(page);
    await expect(page.getByLabel('Enddatum')).toHaveValue('');
    await page.getByLabel('Titel').fill('Skiurlaub 2028');
    await page.getByLabel('Titel').blur();
    await page.getByLabel('Enddatum').fill('2099-03-12');
    await closeSettings(page);
    await expect(page.getByRole('heading', { level: 1, name: 'Skiurlaub 2028' })).toBeVisible();
    await page.getByRole('button', { name: 'Zurück' }).click();
    await expect(entry(page, 'Skiurlaub 2028')).toContainText('In Vorbereitung · 5×5 · Du leitest');
    await expect(entry(page, 'Skiurlaub 2027')).toContainText('Beendet');

    // Der Hinweis gehört nur zum ersten Öffnen.
    await entry(page, 'Skiurlaub 2028').getByRole('button').click();
    await expect(page.getByText(COPIED)).toHaveCount(0);
    await openSettings(page);
    await expect(page.getByLabel('Enddatum')).toHaveValue('2099-03-12');
  });

  test('S69 Anna kopiert das laufende Spiel und leitet die Kopie', async ({ page }) => {
    const { gameId, annaId } = await toms5x5(page, 'Anna');
    await startGame(gameId);
    await openGame(page);
    await openSettings(page);
    await copyButton(page).click();
    await dialog(page).getByRole('button', { name: 'Kopieren' }).click();
    await expect(page.getByText(COPIED)).toBeVisible();
    await openSettings(page);
    await expect(page.getByRole('button', { name: 'Spiel löschen' })).toBeVisible();
    await closeSettings(page);
    // Nach dem Start hat der Hinweis keinen Zweck mehr.
    await page.getByRole('button', { name: 'Spiel starten' }).click();
    await dialog(page).getByRole('button', { name: 'Starten' }).click();
    await expect(page.getByText('0 von 25 erledigt')).toBeVisible();
    await expect(page.getByText(COPIED)).toHaveCount(0);
    await openSettings(page);
    await expect(page.getByRole('button', { name: 'Spiel beenden' })).toBeVisible();
    await closeSettings(page);
    await page.getByRole('button', { name: 'Zurück' }).click();
    await expect(entry(page, 'Skiurlaub 2027 (Kopie)')).toContainText('Läuft · 5×5 · Du leitest');
    expect(await gamesOf(annaId)).toHaveLength(1);
  });

  test('ein gerade erst getippter Titel wird vor dem Kopieren gespeichert', async ({ page }) => {
    const { gameId } = await toms5x5(page, 'Tom');
    await openGame(page);
    await openSettings(page);
    await page.getByLabel('Titel').fill('Skiurlaub am Arlberg');
    // Wie auf dem iPhone: Der Tipp auf den Knopf verlässt das Titelfeld nicht.
    await copyButton(page).evaluate((button: HTMLButtonElement) => button.click());
    await expect(dialog(page)).toContainText('Neues Spiel aus ‚Skiurlaub am Arlberg‘ anlegen?');
    await dialog(page).getByRole('button', { name: 'Kopieren' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Skiurlaub am Arlberg (Kopie)' })).toBeVisible();
    const { data } = await adminClient().from('games').select('title').eq('id', gameId).single();
    expect(data?.title).toBe('Skiurlaub am Arlberg');
  });
});

test.describe('verboten', () => {
  test('V55 vor dem Start fehlt Anna der Knopf; mit „Aufgaben vorher sichtbar“ ist er da', async ({ page }) => {
    const { gameId } = await toms5x5(page, 'Anna');
    await openGame(page);
    await openSettings(page);
    await expect(copyButton(page)).toHaveCount(0);
    await adminClient().from('games').update({ tasks_visible_before_start: true }).eq('id', gameId);
    await openGame(page);
    await openSettings(page);
    await expect(copyButton(page)).toBeVisible();
  });
});

test.describe('Grenzfälle', () => {
  for (const [name, title, message] of [
    ['ohne Netz', 'Skiurlaub am Arlberg', OFFLINE],
    ['mit leerem Titel', '', 'Bitte gib einen Titel ein.'],
  ] as const) {
    test(`Prüfung M1: lässt sich der getippte Titel ${name} nicht speichern, ist die Meldung zu sehen`, async ({ page, context }) => {
      // So hoch wie Safari mit seinen Leisten; das Titelfeld liegt dann über dem Bildrand.
      await page.setViewportSize({ width: 390, height: 664 });
      await toms5x5(page, 'Tom');
      await openGame(page);
      await openSettings(page);
      await page.getByLabel('Titel').fill(title);
      if (message === OFFLINE) await context.setOffline(true);
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await copyButton(page).click();
      const alert = page.locator('form').getByRole('alert');
      await expect(alert).toHaveText(message);
      await expect(alert).toBeInViewport();
      await expect(dialog(page)).toHaveCount(0);
      await context.setOffline(false);
    });
  }

  test('G54 zweimal schnell auf „Kopieren“ getippt: genau eine Kopie', async ({ page }) => {
    const { tomId } = await toms5x5(page, 'Tom');
    await openGame(page);
    await openSettings(page);
    await copyButton(page).click();
    await dialog(page).getByRole('button', { name: 'Kopieren' }).evaluate((button: HTMLButtonElement) => {
      button.click();
      button.click();
    });
    await expect(page.getByText(COPIED)).toBeVisible();
    expect(await gamesOf(tomId)).toHaveLength(2);
  });

  test.describe(() => {
    // Ohne Service Worker, weil Playwright Anfragen einer von ihm gesteuerten Seite nicht zuverlässig abfängt.
    test.use({ serviceWorkers: 'block' });

    test('G54 die Antwort geht im Funkloch verloren: gleich die Meldung, noch einmal tippen öffnet dieselbe Kopie', async ({ page }) => {
      const { tomId } = await toms5x5(page, 'Tom');
      await openGame(page);
      // Funkloch, obwohl das Handy „online“ meldet: Die erste Anfrage kommt an, danach kommt nichts mehr durch.
      let gone = false;
      let lost = false;
      await page.route(/:54321\//, async (route) => {
        if (gone) return route.abort('connectionreset');
        const copying = route.request().method() === 'POST' && route.request().url().endsWith('/rpc/copy_game');
        if (!copying || lost) return route.fallback();
        lost = true;
        expect((await route.fetch()).ok()).toBe(true);
        gone = true;
        return route.abort('connectionreset');
      });
      await openSettings(page);
      await copyButton(page).click();
      await dialog(page).getByRole('button', { name: 'Kopieren' }).click();
      await expect(dialog(page).getByRole('alert')).toHaveText(OFFLINE);
      gone = false;
      await dialog(page).getByRole('button', { name: 'Abbrechen' }).click();
      await copyButton(page).click();
      await expect(dialog(page).getByRole('alert')).toHaveCount(0);
      await dialog(page).getByRole('button', { name: 'Kopieren' }).click();
      await expect(page.getByText(COPIED)).toBeVisible();
      const copies = (await gamesOf(tomId)).filter((game) => game.title === 'Skiurlaub 2027 (Kopie)');
      expect(copies).toHaveLength(1);
      expect(await taskCount(copies[0]!.id)).toBe(25);
    });
  });

  test('G55 ohne Netz: Meldung, keine Kopie', async ({ page, context }) => {
    const { tomId } = await toms5x5(page, 'Tom');
    await openGame(page);
    await openSettings(page);
    await copyButton(page).click();
    await context.setOffline(true);
    await dialog(page).getByRole('button', { name: 'Kopieren' }).click();
    await expect(dialog(page).getByRole('alert')).toHaveText(OFFLINE);
    await context.setOffline(false);
    expect(await gamesOf(tomId)).toHaveLength(1);
  });
});
