// Gleich nach „Entfernen“ wieder zulassen (Issue #147, Szenarien S147, G143–G145): Eine ältere Antwort setzt die Liste
// der Mitspieler nicht zurück. In iPhone-Größe mit WebKit gegen die lokale Supabase. V90 (nur der Ersteller darf das)
// prüft tests/db/mitspieler.test.ts. Tom, Anna, Ben, Carla und alle Adressen sind erfunden.
import { expect, test as base, type Page } from '@playwright/test';
import {
  addPlayer,
  addTasks,
  adminClient,
  createAccount,
  createGameFor,
  fullBoard,
  latestMail,
  startGame,
  uniqueEmail,
} from '../support/local-supabase';
import { openSettings } from '../support/settings';

const OFFLINE = 'Keine Verbindung. Versuch es gleich noch einmal.';

// Ohne Service Worker, weil Playwright Anfragen einer von ihm gesteuerten Seite nicht zuverlässig abfängt.
const test = base.extend({ serviceWorkers: 'block' });

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
/** Der Eintrag einer Person in der Liste „Mitspieler“ bzw. „Entfernt“. */
const entry = (page: Page, list: 'Mitspieler' | 'Entfernt', name: string) =>
  page.getByRole('list', { name: list, exact: true }).getByRole('listitem').filter({ hasText: name });

/** Tom leitet ein laufendes Spiel mit Anna und Ben und hat die Einstellungen offen; Rückfragen bestätigt er. */
async function openTomsSettings(page: Page) {
  const email = uniqueEmail('tom');
  const [tomId, annaId, benId] = await Promise.all([
    createAccount(email, 'Tom'),
    createAccount(uniqueEmail('anna'), 'Anna'),
    createAccount(uniqueEmail('ben'), 'Ben'),
  ]);
  const gameId = await createGameFor(tomId, { size: 3 });
  await addTasks(gameId, fullBoard(3, { keyword: false }));
  await addPlayer(gameId, annaId);
  await addPlayer(gameId, benId);
  await startGame(gameId);
  await page.goto('/');
  await page.getByLabel('Deine Mail-Adresse').fill(email);
  await page.getByRole('button', { name: 'Code schicken' }).click();
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(email)).code);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await page.getByRole('button', { name: /^Skiurlaub 2027/ }).click();
  await openSettings(page);
  page.on('dialog', (dialog) => void dialog.accept());
  return { gameId };
}

/**
 * Hält ab jetzt jede Antwort mit der Mitspielerliste fest; gelesen ist die Liste da schon. Nach einer Änderung liest die
 * Seite sie zweimal, für die Anzeige und für den Stand ohne Netz (#40); `bothRead` wartet auf beide und lässt spätere
 * Antworten durch. `release` gibt die festgehaltenen frei und wartet, bis die Seite sie verarbeitet hat.
 */
async function holdLists(page: Page) {
  let holding = true;
  let free = () => {};
  const freed = new Promise<void>((resolve) => (free = resolve));
  const held: Promise<void>[] = [];
  let read = 0;
  let passed = 0;
  await page.route(/\/rest\/v1\/rpc\/list_players/, async (route) => {
    const answer = async (wait: Promise<void> | null) => {
      const response = await route.fetch();
      if (wait) read += 1;
      await wait;
      await route.fulfill({ response });
      if (!wait) passed += 1;
    };
    if (!holding) return answer(null);
    const done = answer(freed);
    held.push(done);
    await done;
  });
  return {
    bothRead: async () => {
      await expect.poll(() => read).toBe(2);
      holding = false;
    },
    /** Eine spätere Liste ist schon da; fürs Handy liest die Seite erst wieder, wenn das Festgehaltene durch ist. */
    newerArrived: () => expect.poll(() => passed).toBe(1),
    release: async () => {
      free();
      await Promise.all(held);
      await page.waitForTimeout(500);
    },
  };
}

/** Carla tritt dem Spiel auf ihrem Handy bei. */
async function carlaJoins(gameId: string) {
  await addPlayer(gameId, await createAccount(uniqueEmail('carla'), 'Carla'));
}

test('S147 Tom lässt Ben gleich nach dem Entfernen wieder zu: Ben bleibt aus „Entfernt“ weg, auch wenn eine ältere Liste spät ankommt', async ({
  page,
}) => {
  const { gameId } = await openTomsSettings(page);
  const lists = await holdLists(page);
  await button(page, 'Ben entfernen').click();
  await lists.bothRead();
  await button(page, 'Ben wieder zulassen').click();
  await expect(entry(page, 'Entfernt', 'Ben')).toHaveCount(0);
  await lists.release();
  await expect(entry(page, 'Entfernt', 'Ben')).toHaveCount(0);
  await expect(entry(page, 'Mitspieler', 'Anna')).toBeVisible();
  const { data } = await adminClient().from('removed_players').select('user_id').eq('game_id', gameId);
  expect(data).toEqual([]);
});

test('G143 Tom entfernt Ben, während eine ältere Liste unterwegs ist: Ben bleibt unter „Entfernt“', async ({ page }) => {
  await openTomsSettings(page);
  const lists = await holdLists(page);
  await button(page, 'Anna entfernen').click();
  await lists.bothRead();
  await button(page, 'Ben entfernen').click();
  await expect(entry(page, 'Entfernt', 'Ben')).toBeVisible();
  // Die Liste nach Bens Entfernen ist schon da, erst dann kommt die von davor.
  await lists.newerArrived();
  await lists.release();
  await expect(entry(page, 'Entfernt', 'Ben')).toBeVisible();
  await expect(entry(page, 'Entfernt', 'Anna')).toBeVisible();
  await expect(button(page, 'Ben entfernen')).toHaveCount(0);
});

test('G144 „Wieder zulassen“ scheitert ohne Netz: Ben bleibt unter „Entfernt“, die Meldung steht da', async ({ page }) => {
  await openTomsSettings(page);
  const lists = await holdLists(page);
  await button(page, 'Ben entfernen').click();
  await lists.bothRead();
  await page.route(/\/rest\/v1\/rpc\/readmit_player/, (route) => route.abort('internetdisconnected'));
  await button(page, 'Ben wieder zulassen').click();
  await expect(page.getByText(OFFLINE)).toBeVisible();
  await lists.release();
  await expect(entry(page, 'Entfernt', 'Ben')).toBeVisible();
  await expect(page.getByText(OFFLINE)).toBeVisible();
});

test.describe('G145 Carla ist inzwischen beigetreten: Sie erscheint in der Liste', () => {
  test('nach „Entfernen“', async ({ page }) => {
    const { gameId } = await openTomsSettings(page);
    await carlaJoins(gameId);
    await button(page, 'Ben entfernen').click();
    await expect(entry(page, 'Mitspieler', 'Carla')).toBeVisible();
    await expect(entry(page, 'Entfernt', 'Ben')).toBeVisible();
  });

  test('auch wenn Tom Ben wieder zulässt, bevor die Liste da ist', async ({ page }) => {
    const { gameId } = await openTomsSettings(page);
    await carlaJoins(gameId);
    const lists = await holdLists(page);
    await button(page, 'Ben entfernen').click();
    await lists.bothRead();
    await button(page, 'Ben wieder zulassen').click();
    await expect(entry(page, 'Entfernt', 'Ben')).toHaveCount(0);
    await lists.release();
    await expect(entry(page, 'Mitspieler', 'Carla')).toBeVisible();
    await expect(entry(page, 'Entfernt', 'Ben')).toHaveCount(0);
  });

  test('und bleibt dort, wenn eine ältere Liste ohne sie erst danach ankommt', async ({ page }) => {
    const { gameId } = await openTomsSettings(page);
    const returnToApp = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    const lists = await holdLists(page);
    await returnToApp();
    await lists.bothRead();
    await carlaJoins(gameId);
    await returnToApp();
    await expect(entry(page, 'Mitspieler', 'Carla')).toBeVisible();
    await lists.release();
    await expect(entry(page, 'Mitspieler', 'Carla')).toBeVisible();
  });
});
