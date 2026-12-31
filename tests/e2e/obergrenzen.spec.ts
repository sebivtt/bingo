// Verständlicher Satz statt „Das hat nicht geklappt“ an den Obergrenzen (Issue #57, Szenarien V84, V85, G136), in
// iPhone-Größe mit WebKit gegen die lokale Supabase. Tom, alle Adressen und Aufgaben sind erfunden.
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { addTasks, adminClient, createAccount, latestMail, uniqueEmail } from '../support/local-supabase';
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
  await addTasks(games[0]!, Array.from({ length: 200 }, (_, index) => ({ row_index: null, column_index: null, text: `Daneben ${index + 1}` })));
  await openFirstGame(page);
  await page.getByRole('button', { name: /^Feld 1:/ }).click();
  const window = page.getByRole('dialog', { name: 'Feld 1' });
  await window.getByLabel('Aufgabe').fill('Als Erster am Lift');
  await window.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(window.getByRole('alert')).toHaveText(TOO_MANY_TASKS);
  await expect(window.getByLabel('Aufgabe')).toHaveValue('Als Erster am Lift');
});

test.describe('G136 beim 50. Spiel geht nur die Antwort verloren', () => {
  // Ohne Service Worker, weil Playwright sonst die Anfragen der Seite nicht zuverlässig abfängt.
  test.use({ serviceWorkers: 'block' });

  test('der zweite Versuch öffnet das angelegte Spiel; reißt das Netz dabei wieder ab, steht da nichts von der Grenze', async ({ page }) => {
    const { tomId } = await tomWithGames(page, 49);
    await fillNewGame(page);
    // Funkloch, obwohl das Handy „online“ meldet: Das Anlegen erreicht die Datenbank, das Nachsehen danach nicht.
    let gone = true;
    let answers = false;
    await page.route(/\/rest\/v1\/games/, async (route) => {
      if (!gone) return route.fallback();
      if (route.request().method() !== 'POST') return route.abort('connectionreset');
      const response = await route.fetch();
      return answers ? route.fulfill({ response }) : route.abort('connectionreset');
    });
    await create(page);
    await expect(page.getByRole('alert')).toHaveText(OFFLINE, { timeout: 15_000 });
    expect(await gameCount(tomId)).toBe(50);

    // Jetzt kommt die Ablehnung an, aber das Nachsehen, ob es das Spiel schon gibt, scheitert.
    answers = true;
    const refused = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().includes('/rest/v1/games'));
    await create(page);
    expect(await (await refused).text()).toContain('too_many_games');
    await expect(page.getByRole('button', { name: 'Spiel anlegen' })).toBeEnabled({ timeout: 15_000 });
    await expect(page.getByRole('alert')).toHaveText(OFFLINE);

    gone = false;
    await create(page);
    await expect(page.getByRole('heading', { level: 1, name: 'Skiurlaub 2027', exact: true })).toBeVisible();
    await expect(page.getByText(TOO_MANY_GAMES)).toHaveCount(0);
    expect(await gameCount(tomId)).toBe(50);
  });
});
