// Verständlicher Satz statt „Das hat nicht geklappt“ an den Obergrenzen (Issue #57, Szenarien V84, V85, G136), in
// iPhone-Größe mit WebKit gegen die lokale Supabase. Tom, alle Adressen und Aufgaben sind erfunden.
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { addTasks, adminClient, createAccount, latestMail, uniqueEmail, type TaskRow } from '../support/local-supabase';
import { openSettings } from '../support/settings';

const OFFLINE = 'Keine Verbindung. Versuch es gleich noch einmal.';
const TOO_MANY_GAMES = 'Mehr als 50 Spiele gehen nicht. Lösch erst eins, das noch nicht gestartet ist.';
const TOO_MANY_TASKS = 'Mehr als 200 Aufgaben gehen in einem Spiel nicht.';

/** Tom hat `count` eigene Spiele und ist angemeldet; liefert die Kennungen seiner Spiele, „Spiel 1“ zuerst. */
async function tomWithGames(page: Page, count: number) {
  const email = uniqueEmail('tom');
  const tomId = await createAccount(email, 'Tom');
  const rows = Array.from({ length: count }, (_, index) => ({ id: randomUUID(), creator_id: tomId, title: `Spiel ${index + 1}` }));
  const { error } = await adminClient().from('games').insert(rows);
  if (error) throw error;
  await page.goto('/');
  await page.getByLabel('Deine Mail-Adresse').fill(email);
  await page.getByRole('button', { name: 'Code schicken' }).click();
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(email)).code);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await expect(page.getByRole('heading', { name: 'Hallo Tom', exact: true })).toBeVisible();
  return { tomId, games: rows.map((row) => row.id) };
}

async function gameCount(tomId: string) {
  const { count } = await adminClient().from('games').select('id', { count: 'exact', head: true }).eq('creator_id', tomId);
  return count;
}

async function taskCount(gameId: string) {
  const { count } = await adminClient().from('tasks').select('id', { count: 'exact', head: true }).eq('game_id', gameId);
  return count;
}

/** Aufgaben unter „Nicht mehr auf dem Brett“. */
const parked = (count: number): TaskRow[] =>
  Array.from({ length: count }, (_, index) => ({ row_index: null, column_index: null, text: `Daneben ${index + 1}` }));

async function fillNewGame(page: Page) {
  await page.getByRole('button', { name: 'Neues Spiel' }).click();
  await page.getByLabel('Titel').fill('Skiurlaub 2027');
}

const create = (page: Page) => page.getByRole('button', { name: 'Spiel anlegen' }).click();
const openFirstGame = (page: Page) => page.getByRole('button', { name: /^Spiel 1(?!\d)/ }).click();

test('V84 das 51. Spiel, neu angelegt: der Satz sagt, was zu tun ist, und das Eingetippte bleibt', async ({ page }) => {
  const { tomId } = await tomWithGames(page, 50);
  await fillNewGame(page);
  await create(page);
  await expect(page.getByRole('alert')).toHaveText(TOO_MANY_GAMES);
  await expect(page.getByLabel('Titel')).toHaveValue('Skiurlaub 2027');
  expect(await gameCount(tomId)).toBe(50);
});

test('V84 das 51. Spiel als Kopie: derselbe Satz in der Rückfrage', async ({ page }) => {
  const { tomId } = await tomWithGames(page, 50);
  await openFirstGame(page);
  await openSettings(page);
  await page.getByRole('button', { name: 'Als Vorlage kopieren' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Kopieren' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toHaveText(TOO_MANY_GAMES);
  expect(await gameCount(tomId)).toBe(50);
});

test('V85 die 201. Aufgabe: der Satz steht im Fenster des Felds, und das Eingetippte bleibt', async ({ page }) => {
  const { games } = await tomWithGames(page, 1);
  await addTasks(games[0]!, parked(200));
  await openFirstGame(page);
  await page.getByRole('button', { name: /^Feld 1:/ }).click();
  const window = page.getByRole('dialog', { name: 'Feld 1' });
  await window.getByLabel('Aufgabe').fill('Als Erster am Lift');
  await window.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(window.getByRole('alert')).toHaveText(TOO_MANY_TASKS);
  await expect(window.getByLabel('Aufgabe')).toHaveValue('Als Erster am Lift');
});

/**
 * Funkloch, obwohl das Handy „online“ meldet: Das Anlegen (`POST` an `path`) erreicht die Datenbank, das Nachsehen in
 * `table` nicht. Erst geht auch die Antwort auf das Anlegen verloren, nach `answer()` kommt sie an; `end()` beendet es.
 */
async function deadSpot(page: Page, path: string, table: string) {
  let state: 'lost' | 'answered' | 'over' = 'lost';
  const isCreate = (method: string, url: string) => method === 'POST' && new URL(url).pathname.endsWith(`/rest/v1/${path}`);
  await page.route(/\/rest\/v1\//, async (route) => {
    const request = route.request();
    if (state === 'over') return route.fallback();
    if (isCreate(request.method(), request.url())) {
      const response = await route.fetch();
      return state === 'answered' ? route.fulfill({ response }) : route.abort('connectionreset');
    }
    return new URL(request.url()).pathname.endsWith(`/rest/v1/${table}`) ? route.abort('connectionreset') : route.fallback();
  });
  return {
    answer: () => (state = 'answered'),
    end: () => (state = 'over'),
    /** Der Text der nächsten Antwort auf das Anlegen. */
    nextAnswer: async () => (await page.waitForResponse((r) => isCreate(r.request().method(), r.url()))).text(),
  };
}

test.describe('G136 nur die Antwort geht verloren; reißt das Netz beim zweiten Versuch wieder ab, steht da nichts von der Grenze', () => {
  // Ohne Service Worker, weil Playwright sonst die Anfragen der Seite nicht zuverlässig abfängt.
  test.use({ serviceWorkers: 'block' });
  // Im Funkloch wiederholt Supabase das Nachsehen rund 7 Sekunden lang, hier zweimal.
  const patient = { timeout: 15_000 };

  test('beim 50. Spiel: Danach öffnet der nächste Versuch das angelegte Spiel', async ({ page }) => {
    const { tomId } = await tomWithGames(page, 49);
    await fillNewGame(page);
    const spot = await deadSpot(page, 'games', 'games');
    await create(page);
    await expect(page.getByRole('alert')).toHaveText(OFFLINE, patient);
    expect(await gameCount(tomId)).toBe(50);

    spot.answer();
    const refused = spot.nextAnswer();
    await create(page);
    expect(await refused).toContain('too_many_games');
    await expect(page.getByRole('button', { name: 'Spiel anlegen' })).toBeEnabled(patient);
    await expect(page.getByRole('alert')).toHaveText(OFFLINE);

    spot.end();
    await create(page);
    await expect(page.getByRole('heading', { level: 1, name: 'Skiurlaub 2027', exact: true })).toBeVisible();
    expect(await gameCount(tomId)).toBe(50);
  });

  test('bei der Kopie als 50. Spiel: Danach öffnet der nächste Versuch die Kopie', async ({ page }) => {
    const { tomId } = await tomWithGames(page, 49);
    await openFirstGame(page);
    await openSettings(page);
    await page.getByRole('button', { name: 'Als Vorlage kopieren' }).click();
    const window = page.getByRole('dialog');
    const copy = window.getByRole('button', { name: 'Kopieren' });
    const spot = await deadSpot(page, 'rpc/copy_game', 'games');
    await copy.click();
    await expect(window.getByRole('alert')).toHaveText(OFFLINE, patient);
    expect(await gameCount(tomId)).toBe(50);

    spot.answer();
    const refused = spot.nextAnswer();
    await copy.click();
    expect(await refused).toContain('too_many_games');
    await expect(copy).toBeEnabled(patient);
    await expect(window.getByRole('alert')).toHaveText(OFFLINE);

    spot.end();
    await copy.click();
    await expect(page.getByRole('heading', { level: 1, name: 'Spiel 1 (Kopie)', exact: true })).toBeVisible();
    expect(await gameCount(tomId)).toBe(50);
  });

  test('bei der 200. Aufgabe: Danach gilt sie als gespeichert', async ({ page }) => {
    const { games } = await tomWithGames(page, 1);
    await addTasks(games[0]!, parked(199));
    await openFirstGame(page);
    await page.getByRole('button', { name: /^Feld 1:/ }).click();
    const window = page.getByRole('dialog', { name: 'Feld 1' });
    await window.getByLabel('Aufgabe').fill('Als Erster am Lift');
    const save = window.getByRole('button', { name: 'Speichern', exact: true });
    const spot = await deadSpot(page, 'tasks', 'tasks');
    await save.click();
    await expect(window.getByRole('alert')).toHaveText(OFFLINE, patient);
    expect(await taskCount(games[0]!)).toBe(200);

    spot.answer();
    const refused = spot.nextAnswer();
    await save.click();
    expect(await refused).toContain('too_many_tasks');
    await expect(save).toBeEnabled(patient);
    await expect(window.getByRole('alert')).toHaveText(OFFLINE);

    spot.end();
    await save.click();
    await expect(window).toBeHidden();
    await expect(page.getByRole('button', { name: /^Feld 1:.*Als Erster am Lift/ })).toBeVisible();
    expect(await taskCount(games[0]!)).toBe(200);
  });
});
