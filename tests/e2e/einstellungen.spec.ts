// Einstellungsbereich im Spiel hinter dem Zahnrad (Issue #133, Szenarien S100–S106, V71, V72, G92–G98), in iPhone-Größe
// mit WebKit gegen die lokale Supabase. Tom, Anna, Ben, Carla, alle Adressen, Aufgaben und Fotos sind erfunden.
// Der mit `@chromium` markierte Test läuft zusätzlich mit Chromium in Android-Größe (Issue #90).
import { devices, expect, test, type Page } from '@playwright/test';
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
  signedInClient,
  startGame,
  uniqueEmail,
} from '../support/local-supabase';
import { cameraPhoto } from '../support/photo';
import { closeSettings, openSettings, settingsButton } from '../support/settings';
import { openTab } from '../support/tabs';

const OFFLINE = 'Keine Verbindung. Versuch es gleich noch einmal.';
const NO_TITLE = 'Bitte gib einen Titel ein.';
const UPLOAD = /\/storage\/v1\/object\/evidence\//;
type Name = 'Tom' | 'Anna' | 'Ben' | 'Carla';

type Options = { started?: boolean; size?: number; fields?: Record<string, unknown> };

/** Volles Spiel von Tom mit Anna, Ben und Carla; angemeldet ist `me`. Aufgabe 1 verlangt ein Foto, Aufgabe 2 eine Bestätigung. */
async function game(page: Page, me: Name, { started = true, size = 5, fields = {} }: Options = {}) {
  const names = ['Tom', 'Anna', 'Ben', 'Carla'] as const;
  const emails = Object.fromEntries(names.map((name) => [name, uniqueEmail(name.toLowerCase())])) as Record<Name, string>;
  const ids = Object.fromEntries(
    await Promise.all(names.map(async (name) => [name, await createAccount(emails[name], name)] as const)),
  ) as Record<Name, string>;
  const gameId = await createGameFor(ids.Tom, { size, ...fields });
  const tasks = fullBoard(size, { keyword: size > 5 });
  tasks[0] = { ...tasks[0]!, proof_types: ['photo'] };
  tasks[1] = { ...tasks[1]!, proof_types: ['confirmation'] };
  await addTasks(gameId, tasks);
  for (const name of ['Anna', 'Ben', 'Carla'] as const) await addPlayer(gameId, ids[name]);
  if (started) await startGame(gameId);
  await page.goto('/');
  await page.getByLabel('Deine Mail-Adresse').fill(emails[me]);
  await page.getByRole('button', { name: 'Code schicken' }).click();
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(emails[me])).code);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await openGame(page);
  return { gameId, emails, ids };
}

async function openGame(page: Page) {
  await page.getByRole('button', { name: /^Skiurlaub 2027/ }).click();
  await expect(settingsButton(page)).toBeVisible();
}

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true });
const card = (page: Page) => page.getByRole('dialog');
const board = (page: Page) => page.getByTestId('brett');
const cell = (page: Page, number: number) => board(page).getByRole('button', { name: new RegExp(`Aufgabe ${number}(?!\\d)`) });
const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true });
const notifications = (page: Page) => page.getByRole('region', { name: 'Meine Mitteilungen' });
const shownCode = (page: Page) => page.locator('.invite-code').filter({ visible: true });
const acceptDialogs = (page: Page) => page.on('dialog', (dialog) => void dialog.accept());

/** Die Abschnitte der Einstellungen von oben nach unten: ihre Überschriften und die Knöpfe am Ende. */
const sections = (page: Page) =>
  page
    .locator('.eyebrow, main button')
    .filter({ visible: true })
    .filter({ hasText: /^(Mitspieler einladen|Mitspieler|Spiel|Meine Mitteilungen|Als Vorlage kopieren|Spiel beenden|Spiel löschen|Austreten)$/ });

/** Nichts vom Verwalten ist auf der Spielseite zu sehen. */
async function expectOnlyGame(page: Page) {
  for (const name of ['Einladen', 'Link kopieren', 'Link erneuern', 'Als Vorlage kopieren', 'Spiel beenden', 'Austreten', /entfernen$/, /wieder zulassen$/]) {
    await expect(button(page, name)).toHaveCount(0);
  }
  await expect(notifications(page)).toHaveCount(0);
  await expect(page.getByLabel('Titel').filter({ visible: true })).toHaveCount(0);
  await expect(shownCode(page)).toHaveCount(0);
}

/** So meldet es der Service Worker, wenn die App offen ist (public/sw.js). */
const tapNotification = (page: Page, path: string) =>
  page.evaluate((open) => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { open } })), path);

/** Anna bittet um Bestätigung von Aufgabe 2; geliefert wird, wohin die Mitteilung führt. */
async function annaAsks(gameId: string, email: string) {
  const { data: task } = await adminClient().from('tasks').select('id').eq('game_id', gameId).eq('text', 'Aufgabe 2').single();
  const { data, error } = await (await signedInClient(email)).rpc('request_confirmation', { task: (task as { id: string }).id });
  expect(error).toBeNull();
  return `/spiel/${gameId}/anfrage/${data as string}`;
}

test.describe('Mitspielerin im laufenden Spiel', () => {
  test('S100, V71 Anna sieht kurze Zeile, Mitteilungen, Kopieren und Austreten; „Zurück“ führt an dieselbe Stelle @chromium', async ({ page }) => {
    const { gameId } = await game(page, 'Anna', { fields: { ends_on: '2099-03-12' } });
    const { data } = await adminClient().from('game_invites').select('code').eq('game_id', gameId).single();
    await expectOnlyGame(page);
    await openTab(page, 'Rangliste');
    // Mit großer Schrift ist die Rangliste länger als der Bildschirm.
    await page.evaluate(() => (document.documentElement.style.fontSize = '40px'));
    await settingsButton(page).scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollTo(0, 90));
    const before = await page.evaluate(() => window.scrollY);
    expect(before).toBe(90);
    // Ohne vorher zum Zahnrad zu rollen, wie es Playwright beim Klicken täte.
    await settingsButton(page).evaluate((element: HTMLButtonElement) => element.click());
    await expect(title(page, 'Einstellungen')).toBeVisible();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);

    await expect(page.getByText('5×5 · läuft bis 12.03.', { exact: true })).toBeVisible();
    await expect(page.getByText('Jeder hat eine eigene Anordnung.')).toBeVisible();
    await expect(sections(page)).toHaveText(['Meine Mitteilungen', 'Als Vorlage kopieren', 'Austreten']);
    await expect(page.locator('input:not([role=switch]), select, fieldset')).toHaveCount(0);
    // V71
    for (const name of ['Einladen', 'Link kopieren', 'Link erneuern', 'Spiel beenden', 'Spiel löschen', /entfernen$/i]) {
      await expect(button(page, name)).toHaveCount(0);
    }
    await expect(page.getByText('Entfernt')).toHaveCount(0);
    await expect(page.getByText((data as { code: string }).code)).toHaveCount(0);

    await button(page, 'Zurück').click();
    await expect(title(page, 'Skiurlaub 2027')).toBeVisible();
    await expect(page.getByRole('tab', { selected: true })).toHaveText(['Rangliste']);
    expect(await page.evaluate(() => window.scrollY)).toBe(before);
  });

  test('S100 ohne Enddatum und mit gleicher Anordnung steht nur „5×5 · läuft“ da', async ({ page }) => {
    await game(page, 'Anna', { fields: { shuffle_per_player: false } });
    await openSettings(page);
    await expect(page.getByText('5×5 · läuft', { exact: true })).toBeVisible();
    await expect(page.getByText('Jeder hat eine eigene Anordnung.')).toHaveCount(0);
  });

  test('S106 Anna tritt über die Einstellungen aus und landet auf „Meine Spiele“', async ({ page }) => {
    const { gameId, ids } = await game(page, 'Anna');
    await openSettings(page);
    acceptDialogs(page);
    await button(page, 'Austreten').click();
    await expect(title(page, 'Hallo Anna')).toBeVisible();
    const { data } = await adminClient().from('players').select('user_id').eq('game_id', gameId).eq('user_id', ids.Anna);
    expect(data).toEqual([]);
  });

  test('das Zahnrad ist mindestens 44 × 44 Punkte groß, auch mit kleiner Schrift', async ({ page }) => {
    await game(page, 'Anna');
    for (const size of ['14px', '17px']) {
      await page.evaluate((value) => (document.documentElement.style.fontSize = value), size);
      const box = (await settingsButton(page).boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
  });
});

test.describe('Tom leitet das laufende Spiel', () => {
  test('S101 er findet Einladen, Mitspieler, Spiel, Mitteilungen, Kopieren und Beenden, in dieser Reihenfolge', async ({ page }) => {
    await game(page, 'Tom');
    await expectOnlyGame(page);
    await openSettings(page);
    await expect(sections(page)).toHaveText(['Mitspieler einladen', 'Mitspieler', 'Spiel', 'Meine Mitteilungen', 'Als Vorlage kopieren', 'Spiel beenden']);
    await expect(button(page, 'Link erneuern')).toBeVisible();
    acceptDialogs(page);
    await button(page, 'Ben entfernen').click();
    await button(page, 'Ben wieder zulassen').click();
    await expect(page.getByRole('list', { name: 'Entfernt' })).toHaveCount(0);
  });

  test('S102 neuer Titel und neues Enddatum gelten sofort; die Größe steht als Text da', async ({ page }) => {
    const { gameId } = await game(page, 'Tom');
    await openSettings(page);
    await expect(page.getByText('Größe: 5×5', { exact: true })).toBeVisible();
    await expect(page.locator('select, fieldset')).toHaveCount(0);
    const endsOn = berlinDate(7);
    await page.getByLabel('Enddatum (freiwillig)').fill(endsOn);
    await page.getByLabel('Titel').fill('Skiurlaub 2028');
    await closeSettings(page);
    await expect(title(page, 'Skiurlaub 2028')).toBeVisible();
    const { data } = await adminClient().from('games').select('title, ends_on').eq('id', gameId).single();
    expect(data).toEqual({ title: 'Skiurlaub 2028', ends_on: endsOn });
  });

  test('ändert Tom den Titel auf einem anderen Gerät, steht er beim Zurückkehren in die App auch im Feld', async ({ page }) => {
    const { gameId } = await game(page, 'Tom');
    await openSettings(page);
    await expect(page.getByLabel('Titel')).toHaveValue('Skiurlaub 2027');
    await adminClient().from('games').update({ title: 'Skiurlaub 2028' }).eq('id', gameId);
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(page.getByLabel('Titel')).toHaveValue('Skiurlaub 2028');
  });

  test('S105 entfernt Tom Ben, fehlt er danach in der Rangliste', async ({ page }) => {
    await game(page, 'Tom');
    await openSettings(page);
    acceptDialogs(page);
    await button(page, 'Ben entfernen').click();
    await expect(button(page, 'Ben wieder zulassen')).toBeVisible();
    await closeSettings(page);
    await openTab(page, 'Rangliste');
    const ranking = page.getByRole('list', { name: 'Rangliste' });
    await expect(ranking.getByRole('listitem')).toHaveCount(3);
    await expect(ranking).not.toContainText('Ben');
  });

  test('G95 beendet er das Spiel, landet er oben auf der Spielseite mit dem Ergebnis', async ({ page }) => {
    await game(page, 'Tom');
    await openTab(page, 'Verlauf');
    await openSettings(page);
    await button(page, 'Spiel beenden').click();
    await card(page).getByRole('button', { name: 'Beenden' }).click();
    await expect(page.getByText(/^Spiel beendet\. Bis/)).toBeInViewport();
    await expect(title(page, 'Skiurlaub 2027')).toBeInViewport();
    await expect(page.getByRole('tab', { selected: true })).toHaveText(['Brett']);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  for (const [id, typed, message] of [
    ['G92 mit leerem Titel', '', NO_TITLE],
    ['G93 ohne Netz', 'Skiurlaub 2028', OFFLINE],
  ] as const) {
    test(`${id} bleiben die Einstellungen bei „Zurück“ offen, mit Meldung am Feld und dem Getippten`, async ({ page, context }) => {
      const { gameId } = await game(page, 'Tom');
      await openTab(page, 'Verlauf');
      await openSettings(page);
      await page.getByLabel('Titel').fill(typed);
      if (message === OFFLINE) await context.setOffline(true);
      await button(page, 'Zurück').click();
      const alert = page.locator('#title-message');
      await expect(alert).toHaveText(message);
      await expect(alert).toBeInViewport();
      await expect(title(page, 'Einstellungen')).toBeVisible();
      await expect(page.getByLabel('Titel')).toHaveValue(typed);
      await context.setOffline(false);
      await page.getByLabel('Titel').fill('Skiurlaub 2029');
      await closeSettings(page);
      await expect(title(page, 'Skiurlaub 2029')).toBeVisible();
      await expect(page.getByRole('tab', { selected: true })).toHaveText(['Verlauf']);
      await expect.poll(async () => (await adminClient().from('games').select('title').eq('id', gameId).single()).data).toEqual({ title: 'Skiurlaub 2029' });
    });
  }
});

test.describe('vor dem Start', () => {
  test('S103 von 5×5 auf 4×4: Nach „Zurück“ hat das Brett 16 Felder, keine Aufgabe ist verloren', async ({ page }) => {
    const { gameId } = await game(page, 'Tom', { started: false });
    await expect(board(page).locator('[data-cell]')).toHaveCount(25);
    await openSettings(page);
    await page.getByLabel('Größe').selectOption('4');
    await closeSettings(page);
    await expect(board(page).locator('[data-cell]')).toHaveCount(16);
    await expect(page.getByRole('list', { name: 'Nicht mehr auf dem Brett' }).getByRole('listitem')).toHaveCount(9);
    const { count } = await adminClient().from('tasks').select('id', { count: 'exact', head: true }).eq('game_id', gameId);
    expect(count).toBe(25);
  });

  test('S104 „Mitspieler einladen“ steht im Spiel und in den Einstellungen, mit demselben Code nach dem Erneuern', async ({ page }) => {
    const { gameId } = await game(page, 'Tom', { started: false });
    const stored = async () => ((await adminClient().from('game_invites').select('code').eq('game_id', gameId).single()).data as { code: string }).code;
    const first = await stored();
    await expect(shownCode(page)).toHaveText(first);
    acceptDialogs(page);
    await button(page, 'Link erneuern').click();
    await expect(shownCode(page)).not.toHaveText(first);
    const second = await stored();
    await expect(shownCode(page)).toHaveText(second);
    await openSettings(page);
    await expect(shownCode(page)).toHaveText(second);
    await expect(sections(page)).toHaveText(['Mitspieler einladen', 'Mitspieler', 'Spiel', 'Meine Mitteilungen', 'Als Vorlage kopieren', 'Spiel löschen']);
    await button(page, 'Link erneuern').click();
    await expect(shownCode(page)).not.toHaveText(second);
    const third = await stored();
    await closeSettings(page);
    await expect(shownCode(page)).toHaveText(third);
  });

  test('„Mitspieler“ im Spiel ist nur zum Lesen; entfernt Tom Ben in den Einstellungen, fehlt er dort', async ({ page }) => {
    await game(page, 'Tom', { started: false });
    const players = page.getByRole('list', { name: 'Mitspieler', exact: true });
    await expect(players.getByRole('listitem')).toHaveText(['Tom', 'Anna', 'Ben', 'Carla']);
    await expect(players.getByRole('button')).toHaveCount(0);
    await openSettings(page);
    acceptDialogs(page);
    await button(page, 'Ben entfernen').click();
    await expect(page.getByRole('list', { name: 'Entfernt' })).toContainText('Ben');
    await closeSettings(page);
    await expect(players.getByRole('listitem')).toHaveText(['Tom', 'Anna', 'Carla']);
    await expect(page.getByRole('list', { name: 'Entfernt' })).toHaveCount(0);
  });

  test('V72 darf Anna die Aufgaben noch nicht sehen, fehlt „Als Vorlage kopieren“; austreten kann sie nur dort', async ({ page }) => {
    await game(page, 'Anna', { started: false });
    await expect(button(page, 'Austreten')).toHaveCount(0);
    await openSettings(page);
    await expect(page.getByText('5×5 · in Vorbereitung', { exact: true })).toBeVisible();
    await expect(sections(page)).toHaveText(['Meine Mitteilungen', 'Austreten']);
  });
});

test.describe('nach dem Spielende', () => {
  test('G94 bis zum Ende der Nachfrist bleiben Kopieren und Mitteilungen, danach nur Kopieren; alles steht als Text da', async ({ page }) => {
    const { gameId } = await game(page, 'Tom', { fields: { shuffle_per_player: false } });
    // Von Hand beendet, weil die Nachfrist dann zu jeder Uhrzeit läuft.
    await adminClient().from('games').update({ ended_at: new Date().toISOString() }).eq('id', gameId);
    await page.reload();
    await openGame(page);
    await openSettings(page);
    await expect(sections(page)).toHaveText(['Spiel', 'Meine Mitteilungen', 'Als Vorlage kopieren']);
    await expect(page.getByText('Titel: Skiurlaub 2027', { exact: true })).toBeVisible();
    await expect(page.getByText('Enddatum: keins', { exact: true })).toBeVisible();
    await expect(page.locator('input:not([role=switch]), select, fieldset')).toHaveCount(0);
    await endGame(gameId, 2);
    await page.reload();
    await openGame(page);
    await openSettings(page);
    await expect(sections(page)).toHaveText(['Spiel', 'Als Vorlage kopieren']);
  });

  test('G94 Anna sieht „5×5 · beendet“ und kein „Austreten“', async ({ page }) => {
    const { gameId } = await game(page, 'Anna');
    await endGame(gameId, 2);
    await page.reload();
    await openGame(page);
    await openSettings(page);
    await expect(page.getByText('5×5 · beendet', { exact: true })).toBeVisible();
    await expect(sections(page)).toHaveText(['Als Vorlage kopieren']);
  });
});

test.describe('Tipp auf eine Mitteilung, während die Einstellungen offen sind', () => {
  test('G96 Ben landet im Spiel bei „Bitte bestätigen“', async ({ page }) => {
    const { gameId, emails } = await game(page, 'Ben');
    await openSettings(page);
    await tapNotification(page, await annaAsks(gameId, emails.Anna));
    await expect(page.getByRole('region', { name: 'Bitte bestätigen' }).getByText('Anna sagt: ‚Aufgabe 2‘ geschafft. Stimmt das?')).toBeInViewport();
    await expect(title(page, 'Einstellungen')).toHaveCount(0);
  });

  test('G96 Toms halb getippter Titel wird vorher gespeichert', async ({ page }) => {
    const { gameId, emails } = await game(page, 'Tom');
    const path = await annaAsks(gameId, emails.Anna);
    await openSettings(page);
    await page.getByLabel('Titel').fill('Skiurlaub 20');
    await tapNotification(page, path);
    await expect(page.getByRole('region', { name: 'Bitte bestätigen' }).getByText('Anna sagt: ‚Aufgabe 2‘ geschafft. Stimmt das?')).toBeInViewport();
    await expect(title(page, 'Skiurlaub 20')).toBeVisible();
  });

  test('G96 lässt sich der Titel nicht speichern, bleibt er mit Meldung stehen; danach steht die Anfrage im Spiel', async ({ page }) => {
    const { gameId, emails } = await game(page, 'Tom');
    await openTab(page, 'Verlauf');
    const path = await annaAsks(gameId, emails.Anna);
    await openSettings(page);
    await page.getByLabel('Titel').fill('');
    await tapNotification(page, path);
    await expect(page.locator('#title-message')).toHaveText(NO_TITLE);
    await expect(title(page, 'Einstellungen')).toBeVisible();
    await page.getByLabel('Titel').fill('Skiurlaub 2028');
    await button(page, 'Zurück').click();
    await expect(page.getByRole('region', { name: 'Bitte bestätigen' }).getByText('Anna sagt: ‚Aufgabe 2‘ geschafft. Stimmt das?')).toBeInViewport();
    await expect(title(page, 'Skiurlaub 2028')).toBeVisible();
  });
});

test.describe('ohne Service Worker, weil Playwright Anfragen einer von ihm gesteuerten Seite nicht zuverlässig abfängt', () => {
  test.use({ serviceWorkers: 'block' });

  test('G97 das Hochladen läuft weiter, während Anna die Einstellungen ansieht', async ({ page }) => {
    await game(page, 'Anna');
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(UPLOAD, async (route) => {
      await held;
      await route.continue();
    });
    await cell(page, 1).click();
    const chooser = page.waitForEvent('filechooser');
    await card(page).getByRole('button', { name: 'Foto hinzufügen' }).click();
    await (await chooser).setFiles({ name: 'IMG_0001.JPG', mimeType: 'image/jpeg', buffer: await cameraPhoto(page) });
    await expect(card(page).getByText('Foto wird hochgeladen …')).toBeVisible();
    await card(page).getByRole('button', { name: 'Schließen' }).click();
    await openSettings(page);
    const uploaded = page.waitForResponse(UPLOAD);
    release();
    expect((await uploaded).ok()).toBe(true);
    await closeSettings(page);
    await expect(cell(page, 1)).toHaveAccessibleName(/erledigt/);
  });

  test('scheitert ein Schalter erst, nachdem man auf „Zurück“ getippt hat, bleibt die Meldung nicht verborgen', async ({ page }) => {
    await game(page, 'Tom', { started: false });
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route((url) => url.pathname.endsWith('/rest/v1/games'), async (route) => {
      if (route.request().method() !== 'PATCH') return route.continue();
      await held;
      await route.abort('internetdisconnected');
    });
    await openSettings(page);
    await page.getByLabel('Freifeld in der Mitte').click();
    await button(page, 'Zurück').click();
    release();
    await expect(page.locator('#settings-message')).toHaveText(OFFLINE);
    await expect(page.locator('#settings-message')).toBeInViewport();
    await expect(page.getByLabel('Freifeld in der Mitte')).not.toBeChecked();
    await closeSettings(page);
  });

  for (const [first, second] of [
    ['Als Vorlage kopieren', 'Zurück'],
    ['Zurück', 'Spiel beenden'],
  ] as const) {
    test(`Prüfung M1: tippt man bei langsamem Netz auf „${first}“ und gleich auf „${second}“, bleibt die App bedienbar`, async ({ page }) => {
      await game(page, 'Tom');
      await page.route((url) => url.pathname.endsWith('/rest/v1/games'), async (route) => {
        if (route.request().method() === 'PATCH') await new Promise((resolve) => setTimeout(resolve, 1000));
        await route.continue();
      });
      await openSettings(page);
      const saved = page.waitForResponse((response) => response.request().method() === 'PATCH');
      await page.getByLabel('Titel').fill('Skiurlaub 2028');
      await button(page, first).click();
      // Mit der Maus statt `click`: Ein echter Finger wartet nicht, bis der Knopf wieder Tipps annimmt.
      const target = page.locator('.settings button', { hasText: second });
      await target.evaluate((element) => element.scrollIntoView({ block: 'center' }));
      const box = (await target.boundingBox())!;
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await saved;
      if (first === 'Als Vorlage kopieren') {
        await card(page).getByRole('button', { name: 'Abbrechen' }).click();
        await button(page, 'Zurück').click();
      }
      await expect(title(page, 'Skiurlaub 2028')).toBeVisible();
      await openTab(page, 'Rangliste');
      await expect(page.getByRole('tab', { selected: true })).toHaveText(['Rangliste']);
    });
  }

  test('Prüfung M2: ein Leerzeichen am Ende des Titels hält einen später ohne Netz nicht in den Einstellungen fest', async ({ page, context }) => {
    await game(page, 'Tom');
    await openSettings(page);
    await page.getByLabel('Titel').fill('Skiurlaub 2028 ');
    await closeSettings(page);
    await expect(title(page, 'Skiurlaub 2028')).toBeVisible();
    await context.setOffline(true);
    await openSettings(page);
    await expect(page.getByLabel('Titel')).toHaveValue('Skiurlaub 2028');
    await page.getByLabel('Titel').fill('Skiurlaub 2028 ');
    await closeSettings(page);
    await context.setOffline(false);
  });
});

for (const viewport of [{ width: 390, height: 844 }, devices['iPhone SE'].viewport]) {
  for (const started of [false, true]) {
    test(`G98 Zahnrad, „Zurück“ und alle Abschnitte sind auch mit großer Schrift ganz zu sehen, ${started ? 'laufend' : 'vor dem Start'}, ${viewport.width} Punkte breit`, async ({ page }) => {
      await page.setViewportSize(viewport);
      const { gameId, ids } = await game(page, 'Tom', { started, fields: { ends_on: '2099-03-12' } });
      await adminClient().from('profiles').update({ display_name: 'Benedikt Mustermann' }).eq('id', ids.Ben);
      await adminClient().from('players').delete().eq('game_id', gameId).eq('user_id', ids.Carla);
      await adminClient().from('removed_players').insert({ game_id: gameId, user_id: ids.Carla });
      await page.reload();
      await openGame(page);
      const check = async (where: string) => {
        for (const size of ['14px', '17px', '34px', '53px']) {
          await page.evaluate((value) => (document.documentElement.style.fontSize = value), size);
          const outside = await page.evaluate(() => {
            const width = document.documentElement.clientWidth;
            const wide = [...document.querySelectorAll('main *')].filter((element) => {
              const box = element.getBoundingClientRect();
              return box.width > 0 && (box.left < 0 || box.right > width);
            });
            return [...(document.documentElement.scrollWidth > width ? ['Seite'] : []), ...wide.map((element) => `${element.tagName} ${element.textContent}`)];
          });
          expect(outside, `${where}, ${size}`).toEqual([]);
        }
        await page.evaluate(() => (document.documentElement.style.fontSize = ''));
      };
      await check('Spiel');
      await openSettings(page);
      await expect(button(page, 'Benedikt Mustermann entfernen')).toBeVisible();
      await expect(button(page, 'Carla wieder zulassen')).toBeVisible();
      await check('Einstellungen');
    });
  }
}
