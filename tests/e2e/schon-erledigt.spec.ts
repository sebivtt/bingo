// „Schon erledigt“ und „schon vorbei“ statt „Das hat nicht geklappt“ (Issue #60, Szenarien S120–S122, V76, V77, G115,
// G116), in iPhone-Größe mit WebKit gegen die lokale Supabase. Tom, Anna, alle Adressen und Aufgaben sind erfunden.
import { expect, test as base, type Page } from '@playwright/test';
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
import { openSettings } from '../support/settings';

const OFFLINE = 'Keine Verbindung. Versuch es gleich noch einmal.';
const FAILED = 'Das hat nicht geklappt. Versuch es gleich noch einmal.';
const OVER = 'Dieses Spiel ist schon vorbei.';
// Beim Leeren seit Issue #80 mit eigenem Satz.
const STARTED = 'Das Spiel ist schon gestartet.';

// Ohne Service Worker, weil Playwright Anfragen einer von ihm gesteuerten Seite nicht zuverlässig abfängt.
const test = base.extend({ serviceWorkers: 'block' });

/** Toms Spiel mit Anna und vollem Brett, geöffnet von `me`; ohne `started` noch in Vorbereitung. */
async function openGame(page: Page, me: 'Tom' | 'Anna', { started = false } = {}) {
  const emails = { Tom: uniqueEmail('tom'), Anna: uniqueEmail('anna') };
  const tomId = await createAccount(emails.Tom, 'Tom');
  const annaId = await createAccount(emails.Anna, 'Anna');
  const gameId = await createGameFor(tomId, { size: 3, tasks_visible_before_start: true });
  await addTasks(gameId, fullBoard(3, { keyword: false }));
  await addPlayer(gameId, annaId);
  if (started) await startGame(gameId);
  await page.goto('/');
  await page.getByLabel('Deine Mail-Adresse').fill(emails[me]);
  await page.getByRole('button', { name: 'Code schicken' }).click();
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(emails[me])).code);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await page.getByRole('button', { name: /^Skiurlaub 2027/ }).click();
  await expect(page.getByTestId('brett')).toBeVisible();
  // Rückfragen vor Austreten und Löschen bestätigen.
  page.on('dialog', (dialog) => void dialog.accept());
  return { gameId, tomId, annaId };
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const alert = (page: Page) => page.getByRole('alert').filter({ visible: true });
const cell = (page: Page, number: number) => page.getByRole('button', { name: new RegExp(`^Feld ${number}:`) });
const card = (page: Page) => page.getByRole('dialog');

/** „Meine Spiele“ ohne das Spiel und ohne Fehlermeldung. */
async function expectHomeWithoutGame(page: Page, name: 'Tom' | 'Anna') {
  await expect(page.getByRole('heading', { name: `Hallo ${name}`, exact: true })).toBeVisible();
  await expect(page.getByText('Skiurlaub 2027')).toHaveCount(0);
  await expect(alert(page)).toHaveCount(0);
}

/**
 * Funkloch: Die erste Anfrage dieser Art kommt an, ihre Antwort geht verloren. Die Probe, ob das Netz zurück ist, scheitert
 * so lange auch; sonst lüde die Seite manchmal vor dem zweiten Tipp von selbst neu.
 */
async function loseFirstAnswer(page: Page, path: RegExp, method: string) {
  await page.route(/\/rest\/v1\/profiles/, (route) => route.abort('internetdisconnected'));
  let lost = false;
  await page.route(path, async (route) => {
    if (lost || route.request().method() !== method) return route.fallback();
    lost = true;
    await route.fetch();
    return route.abort('internetdisconnected');
  });
}

async function taskTexts(gameId: string): Promise<string[]> {
  const { data } = await adminClient().from('tasks').select('text').eq('game_id', gameId);
  return (data as { text: string }[]).map((task) => task.text);
}

async function gameOf(gameId: string) {
  const { data } = await adminClient().from('games').select('title, ends_on').eq('id', gameId).maybeSingle();
  return data as { title: string; ends_on: string | null } | null;
}

test.describe('schon erledigt: der neue Stand ohne Fehlermeldung', () => {
  test('S120 Anna tritt aus, die Antwort geht verloren, sie tippt noch einmal: „Meine Spiele“ ohne das Spiel', async ({ page }) => {
    await openGame(page, 'Anna');
    await openSettings(page);
    await loseFirstAnswer(page, /\/rest\/v1\/rpc\/leave_game/, 'POST');
    await button(page, 'Austreten').click();
    await expect(alert(page)).toHaveText(OFFLINE);
    await button(page, 'Austreten').click();
    await expectHomeWithoutGame(page, 'Anna');
  });

  test('S121 Tom hat das Spiel schon auf dem Handy gelöscht und löscht es auf dem iPad noch einmal', async ({ page }) => {
    const { gameId } = await openGame(page, 'Tom');
    await openSettings(page);
    await adminClient().from('games').delete().eq('id', gameId);
    await button(page, 'Spiel löschen').click();
    await expectHomeWithoutGame(page, 'Tom');
  });

  test('S122 Tom leert Feld 3, die Antwort geht verloren, er tippt noch einmal: leer und neu füllbar', async ({ page }) => {
    const { gameId } = await openGame(page, 'Tom');
    await loseFirstAnswer(page, /\/rest\/v1\/tasks/, 'DELETE');
    await cell(page, 3).click();
    await button(page, 'Feld leeren').click();
    await expect(alert(page)).toHaveText(OFFLINE);
    await button(page, 'Feld leeren').click();
    await expect(card(page)).toHaveCount(0);
    await expect(alert(page)).toHaveCount(0);
    await expect(cell(page, 3)).toHaveAccessibleName(/leer/);

    await cell(page, 3).click();
    await card(page).getByLabel('Aufgabe', { exact: true }).fill('Kopfstand mit Skiern');
    await button(page, 'Speichern').click();
    await expect(cell(page, 3)).toContainText('Kopfstand mit Skiern');
    expect(await taskTexts(gameId)).toHaveLength(9);
  });

  test('S122 auf dem iPad ist das Feld inzwischen neu gefüllt: Tom sieht die neue Aufgabe', async ({ page }) => {
    const { gameId } = await openGame(page, 'Tom');
    await cell(page, 3).click();
    await adminClient().from('tasks').delete().eq('game_id', gameId).eq('text', 'Aufgabe 3');
    await addTasks(gameId, [{ row_index: 0, column_index: 2, text: 'Neu vom iPad' }]);
    await button(page, 'Feld leeren').click();
    await expect(cell(page, 3)).toContainText('Neu vom iPad');
    await expect(alert(page)).toHaveCount(0);
  });
});

test.describe('nicht erlaubt gilt nie als erledigt', () => {
  test('V76 auf dem iPad gestartet, Tom leert ein Feld: Meldung, die Aufgabe bleibt', async ({ page }) => {
    const { gameId } = await openGame(page, 'Tom');
    await cell(page, 3).click();
    await startGame(gameId);
    await button(page, 'Feld leeren').click();
    await expect(alert(page)).toBeVisible();
    await expect(card(page)).toBeVisible();
    expect(await taskTexts(gameId)).toContain('Aufgabe 3');
  });

  test('V76 auf dem iPad kam die Aufgabe unter „Nicht mehr auf dem Brett“, dann der Start: Meldung (Prüfung, Befund 1)', async ({ page }) => {
    const { gameId } = await openGame(page, 'Tom');
    await cell(page, 3).click();
    // Nach dem Start sieht auch Tom solche Aufgaben nicht mehr; „nicht zu finden“ heißt dann nicht „geleert“.
    const { error } = await adminClient().from('tasks').update({ row_index: null, column_index: null }).eq('game_id', gameId).eq('text', 'Aufgabe 3');
    expect(error).toBeNull();
    await startGame(gameId);
    await button(page, 'Feld leeren').click();
    await expect(alert(page)).toHaveText(STARTED);
    await expect(card(page)).toBeVisible();
    expect(await taskTexts(gameId)).toContain('Aufgabe 3');
  });

  test('V76 auf dem iPad gestartet, Tom löscht das Spiel: Meldung, das Spiel bleibt', async ({ page }) => {
    const { gameId } = await openGame(page, 'Tom');
    await openSettings(page);
    await startGame(gameId);
    await button(page, 'Spiel löschen').click();
    await expect(alert(page)).toContainText(FAILED);
    expect(await gameOf(gameId)).not.toBeNull();
  });

  test('V77 der Ersteller kann nicht austreten: Meldung, er bleibt im Spiel', async ({ page }) => {
    // Tom selbst hat keinen Knopf „Austreten“. Deshalb wird Anna bei offener Seite zur Erstellerin.
    const { gameId, annaId } = await openGame(page, 'Anna');
    await openSettings(page);
    const { error } = await adminClient().from('games').update({ creator_id: annaId }).eq('id', gameId);
    expect(error).toBeNull();
    await button(page, 'Austreten').click();
    await expect(alert(page)).toContainText(FAILED);
    await expect(button(page, 'Austreten')).toBeVisible();
    const { data } = await adminClient().from('players').select('user_id').eq('game_id', gameId).eq('user_id', annaId);
    expect(data).toHaveLength(1);
  });
});

test.describe('G115 das Spiel endet, während Toms Seite offen ist', () => {
  test('Titel und Enddatum: „Dieses Spiel ist schon vorbei.“', async ({ page }) => {
    const { gameId } = await openGame(page, 'Tom', { started: true });
    await openSettings(page);
    await endGame(gameId);
    const before = await gameOf(gameId);
    await page.getByLabel('Titel').fill('Skiurlaub 2028');
    await page.getByLabel('Titel').blur();
    await expect(page.locator('#title-message')).toHaveText(OVER);
    await page.getByLabel('Enddatum (freiwillig)').fill('2099-03-12');
    await expect(page.locator('#ends-on-message')).toHaveText(OVER);
    expect(await gameOf(gameId)).toEqual(before);
  });

  test('Aufgabe: „Dieses Spiel ist schon vorbei.“', async ({ page }) => {
    const { gameId } = await openGame(page, 'Tom', { started: true });
    await page.getByTestId('brett').getByRole('button', { name: /Aufgabe 3/ }).click();
    await button(page, 'Aufgabe korrigieren').click();
    await endGame(gameId);
    await page.getByLabel('Aufgabe', { exact: true }).fill('Kopfstand mit Skiern');
    await button(page, 'Speichern').click();
    await expect(alert(page)).toHaveText(OVER);
    expect(await taskTexts(gameId)).not.toContain('Kopfstand mit Skiern');
  });
});

test.describe('G116 ohne Netz nie ein stiller Erfolg', () => {
  test('Feld leeren und Spiel löschen ohne Netz: „Keine Verbindung“, nichts ändert sich', async ({ page, context }) => {
    const { gameId } = await openGame(page, 'Tom');
    await cell(page, 3).click();
    await context.setOffline(true);
    await button(page, 'Feld leeren').click();
    await expect(alert(page)).toHaveText(OFFLINE);
    await button(page, 'Abbrechen').click();
    await expect(cell(page, 3)).toContainText('Aufgabe 3');
    await openSettings(page);
    await button(page, 'Spiel löschen').click();
    await expect(alert(page)).toHaveText(OFFLINE);
    await context.setOffline(false);
    expect(await taskTexts(gameId)).toHaveLength(9);
  });

  test('das Netz reißt beim Nachsehen ab: „Keine Verbindung“ statt „ausgetreten“', async ({ page }) => {
    const { gameId, annaId } = await openGame(page, 'Anna');
    await openSettings(page);
    await adminClient().from('players').delete().eq('game_id', gameId).eq('user_id', annaId);
    await page.route(/\/rest\/v1\/(games|profiles)/, (route) => route.abort('internetdisconnected'));
    await button(page, 'Austreten').click();
    // Leseabfragen wiederholt Supabase rund 7 Sekunden lang.
    await expect(alert(page)).toHaveText(OFFLINE, { timeout: 20_000 });
    await expect(button(page, 'Austreten')).toBeVisible();
  });
});
