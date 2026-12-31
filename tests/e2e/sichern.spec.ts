// Fotos und Videos sichern (Issue #42, Szenarien S59–S63, V50, G43–G46), in iPhone-Größe mit WebKit gegen die lokale
// Supabase. Das Teilen-Menü ist nachgestellt (tests/support/waiting.ts): Das echte gibt es nur auf dem Gerät. Tom
// (Ersteller), Anna, Ben, alle Adressen, Aufgaben, Fotos und Videos sind erfunden. V49 prüft tests/db/foto.test.ts.
// Die mit `@chromium` markierten Tests laufen zusätzlich mit Chromium (Issue #90).
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test as base, expect, type Page } from '@playwright/test';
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
import { cameraPhoto } from '../support/photo';
import { cancelSharing, fakeShareMenu, refuseSharing, sharedFiles, sharedPacks } from '../support/waiting';
import { openTab } from '../support/tabs';

// Ohne Service Worker, weil Playwright Anfragen einer von ihm gesteuerten Seite nicht zuverlässig abfängt.
const test = base.extend({ serviceWorkers: 'block' });

const OFFLINE = 'Keine Verbindung. Versuch es gleich noch einmal.';
const PHOTO_FAILED = 'Das Foto konnte nicht gesichert werden. Versuch es noch einmal.';
const VIDEO_FAILED = 'Das Video konnte nicht gesichert werden. Versuch es noch einmal.';
const PACK_FAILED = 'Paket 1 konnte nicht gesichert werden. Versuch es noch einmal.';
const SAVE_OWN = 'Meine Fotos und Videos sichern';
const FILM = readFileSync(new URL('../support/videos/fahrt-25s.mov', import.meta.url));
/** Das Laden einer Datei selbst, nicht das Holen des Links dazu. */
const PHOTO_FILE = /\/object\/sign\/evidence\/.+token=/;
const VIDEO_FILE = /\/object\/sign\/evidence-videos\/.+token=/;

type Game = { gameId: string; anna: string; ben: string; size: number };

/** Ein Spiel von Tom mit Anna und Ben auf einem Brett dieser Größe; in der App angemeldet ist Anna. */
async function annaInGame(page: Page, size = 3): Promise<Game> {
  await fakeShareMenu(page);
  const email = uniqueEmail('anna');
  const [tom, anna, ben] = [await createAccount(uniqueEmail('tom'), 'Tom'), await createAccount(email, 'Anna'), await createAccount(uniqueEmail('ben'), 'Ben')];
  const gameId = await createGameFor(tom, { size, shuffle_per_player: false });
  await addTasks(gameId, fullBoard(size).map((task) => ({ ...task, proof_types: ['photo', 'video'] })));
  for (const player of [anna, ben]) await addPlayer(gameId, player);
  await startGame(gameId);
  await page.goto('/');
  await page.getByLabel('Deine Mail-Adresse').fill(email);
  await page.getByRole('button', { name: 'Code schicken' }).click();
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(email)).code);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await expect(page.getByRole('heading', { name: 'Hallo Anna', exact: true })).toBeVisible();
  return { gameId, anna, ben, size };
}

type Wish = { photos?: number; videos?: number };

/**
 * Trägt als Verwaltung Fotos und Videos auf den ersten Feldern dieser Person ein, als hätte sie sie im Abstand von einer
 * Minute hochgeladen. Jedes Foto hat hinten verschieden viele Füllzeichen; daran ist es im Teilen-Menü zu erkennen.
 */
async function evidenceOf(page: Page, { gameId, size }: Game, person: string, { photos = 0, videos = 0 }: Wish) {
  const admin = adminClient();
  const { data } = await admin.from('tasks').select('id, row_index, column_index').eq('game_id', gameId);
  const tasks = (data as { id: string; row_index: number; column_index: number }[]).sort((a, b) => (a.row_index - b.row_index) * size + a.column_index - b.column_index);
  const picture = await cameraPhoto(page, 'steelblue', 640, 480);
  const added = Array.from({ length: photos + videos }, (_, index) => {
    const video = index >= photos;
    const path = `${gameId}/${person}/${tasks[index]!.id}/${randomUUID()}.${video ? 'mov' : 'jpg'}`;
    const content = Buffer.concat([video ? FILM : picture, Buffer.alloc(index + 1)]);
    return { task: tasks[index]!.id, path, video, content };
  });
  const upload = async (bucket: string, path: string, content: Buffer, contentType: string) => {
    const { error } = await admin.storage.from(bucket).upload(path, new Uint8Array(content), { contentType });
    if (error) throw error;
  };
  await Promise.all(
    added.map(async ({ task, path, video, content }, index) => {
      await upload(video ? 'evidence-videos' : 'evidence', path, content, video ? 'video/quicktime' : 'image/jpeg');
      if (video) await upload('evidence', path.replace('.mov', '.thumb.jpg'), picture, 'image/jpeg');
      const time = new Date(Date.now() - (100 - index) * 60_000).toISOString();
      const own = { game_id: gameId, user_id: person, task_id: task };
      const cell = await admin.from('board_cells').update({ checked_at: time, arrived_at: time }).match(own);
      const evidence = await admin.from('evidence').insert({ ...own, path, seconds: video ? 25 : null });
      if (cell.error ?? evidence.error) throw cell.error ?? evidence.error;
    }),
  );
  return added.map(({ path, content }) => ({ path, size: content.length }));
}

/** Öffnet das Spiel beim Reiter „Verlauf“, wo hier fast alles geschieht. */
async function openFeed(page: Page) {
  await page.reload();
  await page.getByRole('button', { name: /^Skiurlaub 2027/ }).click();
  await expect(page.getByTestId('brett')).toBeVisible();
  await openTab(page, 'Verlauf');
}

const feed = (page: Page) => page.getByRole('tabpanel', { name: 'Verlauf' });
const viewer = (page: Page) => page.getByRole('dialog');
const save = (page: Page) => viewer(page).getByRole('button', { name: 'Sichern' });
const saveOwn = (page: Page) => feed(page).getByRole('button', { name: SAVE_OWN });
const pack = (page: Page, number: number) => feed(page).getByRole('button', { name: `Paket ${number} sichern` });
const openPhoto = (page: Page) => feed(page).getByRole('button', { name: /^Foto zu .+ groß zeigen$/ }).first().click();
const openVideo = (page: Page) => feed(page).getByRole('button', { name: /^Video zu .+ abspielen$/ }).first().click();

/** Sammelt, welche Dateien die App ab jetzt aus dem Speicher lädt. */
function loadedFiles(page: Page): string[] {
  const loaded: string[] = [];
  page.on('request', (request) => {
    const path = /\/object\/sign\/evidence(?:-videos)?\/(.+)\?token=/.exec(request.url())?.[1];
    if (path) loaded.push(path);
  });
  return loaded;
}

test.describe('einzeln', () => {
  for (const ended of [false, true]) {
    test(`${ended ? 'S63 nach dem Ende' : 'S59, S61 im laufenden Spiel'}: Bens Foto über „Sichern“ ins Teilen-Menü @chromium`, async ({ page }) => {
      const game = await annaInGame(page);
      const [photo] = await evidenceOf(page, game, game.ben, { photos: 1 });
      if (ended) await endGame(game.gameId, 2);
      await openFeed(page);
      await openPhoto(page);
      await save(page).click();
      // Die hochgeladene Datei, Byte für Byte so groß wie im Speicher.
      await expect.poll(() => sharedFiles(page)).toEqual([{ name: 'pisten-bingo.jpg', type: 'image/jpeg', size: photo!.size }]);
      await expect(viewer(page).getByRole('alert')).toHaveCount(0);
      await viewer(page).getByRole('button', { name: 'Schließen' }).click();
      await expect(viewer(page)).toHaveCount(0);
    });
  }

  test('S60 Bens Video: das Video selbst, nicht das Vorschaubild @chromium', async ({ page }) => {
    const game = await annaInGame(page);
    const [video] = await evidenceOf(page, game, game.ben, { videos: 1 });
    await openFeed(page);
    await openVideo(page);
    await save(page).click();
    await expect.poll(() => sharedFiles(page)).toEqual([{ name: 'pisten-bingo.mov', type: 'video/quicktime', size: video!.size }]);
  });

  test('S60 von der Karte auf Bens Brett aus geht es genauso', async ({ page }) => {
    const game = await annaInGame(page);
    await evidenceOf(page, game, game.ben, { videos: 1 });
    await openFeed(page);
    await openTab(page, 'Rangliste');
    await page.getByRole('list', { name: 'Rangliste' }).getByRole('button', { name: 'Ben' }).click();
    await page.getByRole('button', { name: /^Feld 1:/ }).click();
    await page.getByRole('button', { name: /^Video zu .+ abspielen$/ }).click();
    await page.getByRole('button', { name: 'Sichern' }).click();
    await expect.poll(() => sharedPacks(page)).toEqual([1]);
  });

  test('G44 ohne Netz: „Keine Verbindung …“; mit Netz klappt derselbe Knopf', async ({ page, context }) => {
    const game = await annaInGame(page);
    await evidenceOf(page, game, game.ben, { videos: 1 });
    await openFeed(page);
    await openVideo(page);
    await context.setOffline(true);
    await save(page).click();
    await expect(viewer(page).getByRole('alert')).toHaveText(OFFLINE);
    expect(await sharedFiles(page)).toEqual([]);
    await context.setOffline(false);
    await save(page).click();
    await expect.poll(() => sharedPacks(page)).toEqual([1]);
    await expect(viewer(page).getByRole('alert')).toHaveCount(0);
  });

  test('G44 reißt das Netz vor dem Abspielen ab, bleibt das Fenster mit der Meldung offen (Prüfung, Befund 1)', async ({ page }) => {
    const game = await annaInGame(page);
    await evidenceOf(page, game, game.ben, { videos: 1 });
    await openFeed(page);
    await feed(page).getByRole('img').first().scrollIntoViewIfNeeded();
    await page.waitForLoadState('networkidle');
    await page.route(/:54321\//, (route) => route.abort('connectionreset'));
    await openVideo(page);
    await expect(viewer(page).locator('video')).toHaveCount(0);
    await save(page).click();
    await expect(viewer(page).getByRole('alert')).toHaveText(OFFLINE);
    // Auch wenn die Links dahinter neu geholt sind und fehlen.
    await page.waitForTimeout(1000);
    await expect(viewer(page).getByRole('alert')).toHaveText(OFFLINE);
  });

  for (const [what, open, file, message] of [
    ['Foto', openPhoto, PHOTO_FILE, PHOTO_FAILED],
    ['Video', openVideo, VIDEO_FILE, VIDEO_FAILED],
  ] as const) {
    test(`G45 ${what} lässt sich nicht laden: Meldung, danach klappt es`, async ({ page }) => {
      const game = await annaInGame(page);
      await evidenceOf(page, game, game.ben, what === 'Foto' ? { photos: 1 } : { videos: 1 });
      await openFeed(page);
      await feed(page).getByRole('img').first().scrollIntoViewIfNeeded();
      await page.route(file, (route) => route.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, body: 'kaputt' }));
      await open(page);
      await save(page).click();
      await expect(viewer(page).getByRole('alert')).toHaveText(message);
      expect(await sharedFiles(page)).toEqual([]);
      await page.unrouteAll();
      await save(page).click();
      await expect.poll(() => sharedPacks(page)).toEqual([1]);
      await expect(viewer(page).getByRole('alert')).toHaveCount(0);
    });
  }

  test('G45 das Teilen-Menü nimmt das Foto nicht an: Meldung', async ({ page }) => {
    const game = await annaInGame(page);
    await evidenceOf(page, game, game.ben, { photos: 1 });
    await openFeed(page);
    await openPhoto(page);
    await refuseSharing(page, 'DataError');
    await save(page).click();
    await expect(viewer(page).getByRole('alert')).toHaveText(PHOTO_FAILED);
  });

  test('G46 Teilen-Menü ohne Auswahl geschlossen: nichts passiert, keine Meldung', async ({ page }) => {
    const game = await annaInGame(page);
    await evidenceOf(page, game, game.ben, { photos: 1 });
    await openFeed(page);
    await openPhoto(page);
    await refuseSharing(page, 'AbortError');
    await save(page).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { shareMenu: { refuse: string[] } }).shareMenu.refuse)).toEqual([]);
    await expect(save(page)).toBeEnabled();
    await expect(viewer(page).getByRole('alert')).toHaveCount(0);
    expect(await sharedFiles(page)).toEqual([]);
  });

  test('ein großes Video lädt zu lange für das Teilen-Menü: „Tipp noch einmal“, dann ohne neues Laden', async ({ page }) => {
    const game = await annaInGame(page);
    await evidenceOf(page, game, game.ben, { videos: 1 });
    await openFeed(page);
    await openVideo(page);
    await refuseSharing(page, 'NotAllowedError');
    await save(page).click();
    await expect(viewer(page).getByRole('status')).toHaveText('Fertig geladen. Tipp noch einmal auf „Sichern“.');
    const loaded = loadedFiles(page);
    await save(page).click();
    await expect.poll(() => sharedPacks(page)).toEqual([1]);
    expect(loaded).toEqual([]);
  });

  test('beim Laden geschlossen: Das Teilen-Menü geht nicht nachträglich auf', async ({ page }) => {
    const game = await annaInGame(page);
    await evidenceOf(page, game, game.ben, { videos: 1 });
    await openFeed(page);
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(VIDEO_FILE, async (route) => {
      await held;
      await route.continue().catch(() => undefined);
    });
    await openVideo(page);
    await save(page).click();
    await expect(viewer(page).getByRole('status')).toHaveText(/^Video wird geladen … \d+ %$/);
    await viewer(page).getByRole('button', { name: 'Schließen' }).click();
    release();
    await page.waitForTimeout(1000);
    expect(await sharedFiles(page)).toEqual([]);
  });
});

test.describe('„Meine Fotos und Videos sichern“', () => {
  test('S62, V50 12 Fotos und 3 Videos in einem Paket, nur Annas eigene @chromium', async ({ page }) => {
    const game = await annaInGame(page, 5);
    const own = await evidenceOf(page, game, game.anna, { photos: 12, videos: 3 });
    await evidenceOf(page, game, game.ben, { photos: 2, videos: 1 });
    await openFeed(page);
    await saveOwn(page).click();
    await expect(feed(page).getByText('12 Fotos und 3 Videos. Sie werden in Paketen zu je 20 gesichert.')).toBeVisible();
    await expect(pack(page, 2)).toHaveCount(0);
    await pack(page, 1).click();
    await expect.poll(() => sharedPacks(page)).toEqual([15]);
    const shared = await sharedFiles(page);
    expect(shared.map(({ size }) => size)).toEqual(own.map(({ size }) => size));
    expect(shared.map(({ name }) => name)).toEqual(own.map(({ path }, index) => `pisten-bingo-${index + 1}.${path.split('.').pop()}`));
  });

  test('S62, S63 45 Stück nach dem Ende: 3 Pakete, jedes Foto genau einmal', async ({ page }) => {
    const game = await annaInGame(page, 7);
    const own = await evidenceOf(page, game, game.anna, { photos: 45 });
    await endGame(game.gameId, 2);
    await openFeed(page);
    await saveOwn(page).click();
    await expect(feed(page).getByRole('button', { name: /^Paket \d sichern$/ })).toHaveText(['Paket 1 sichern', 'Paket 2 sichern', 'Paket 3 sichern']);
    for (const [index, sizes] of [[20], [20, 20], [20, 20, 5]].entries()) {
      await pack(page, index + 1).click();
      await expect.poll(() => sharedPacks(page)).toEqual(sizes);
    }
    expect((await sharedFiles(page)).map(({ size }) => size)).toEqual(own.map(({ size }) => size));
  });

  test('G43 ohne eigene fehlt der Knopf; er kommt mit dem ersten Foto und geht mit dem letzten', async ({ page }) => {
    const game = await annaInGame(page);
    await evidenceOf(page, game, game.ben, { photos: 1 });
    await openFeed(page);
    await expect(feed(page).getByRole('listitem')).toHaveCount(1);
    await expect(saveOwn(page)).toHaveCount(0);
    await openTab(page, 'Brett');
    await page.getByRole('button', { name: /^Feld 1:/ }).click();
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Foto hinzufügen' }).click();
    await (await chooser).setFiles({ name: 'IMG_0001.JPG', mimeType: 'image/jpeg', buffer: await cameraPhoto(page) });
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await openTab(page, 'Verlauf');
    await expect(saveOwn(page)).toBeVisible();
    await openTab(page, 'Brett');
    await page.getByRole('button', { name: /^Feld 1:/ }).click();
    await page.getByRole('button', { name: 'Doch nicht erledigt' }).click();
    await page.getByRole('button', { name: 'Löschen', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await openTab(page, 'Verlauf');
    await expect(feed(page).getByRole('listitem')).toHaveCount(1);
    await expect(saveOwn(page)).toHaveCount(0);
  });

  test('G44 ohne Netz: „Keine Verbindung …“, danach klappt es', async ({ page, context }) => {
    const game = await annaInGame(page);
    await evidenceOf(page, game, game.anna, { photos: 2 });
    await openFeed(page);
    await saveOwn(page).click();
    await context.setOffline(true);
    await pack(page, 1).click();
    await expect(feed(page).getByRole('alert')).toHaveText(OFFLINE);
    await context.setOffline(false);
    await pack(page, 1).click();
    await expect.poll(() => sharedPacks(page)).toEqual([2]);
    await expect(feed(page).getByRole('alert')).toHaveCount(0);
  });

  test('G44 Funkloch, obwohl das Gerät „online“ meldet: Kommt nichts an, erscheint die Meldung (Prüfung, Befund 2)', async ({ page }) => {
    const game = await annaInGame(page);
    await evidenceOf(page, game, game.anna, { photos: 2 });
    await page.route(/\/object\/sign\/evidence$/, () => new Promise(() => undefined));
    await openFeed(page);
    await saveOwn(page).click();
    await pack(page, 1).click();
    await expect(feed(page).getByRole('status')).toHaveText('Paket 1 wird geladen … 0 von 2');
    await expect(feed(page).getByRole('alert')).toHaveText(OFFLINE, { timeout: 13_000 });
    await expect(pack(page, 1)).toBeEnabled();
  });

  test('G45, G46 ein Foto lädt nicht: Meldung; Menü geschlossen: keine', async ({ page }) => {
    const game = await annaInGame(page);
    const [first] = await evidenceOf(page, game, game.anna, { photos: 3 });
    await openFeed(page);
    await feed(page).getByRole('img').first().scrollIntoViewIfNeeded();
    await saveOwn(page).click();
    await page.route(new RegExp(`${first!.path}.+token=`), (route) => route.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, body: 'kaputt' }));
    await pack(page, 1).click();
    await expect(feed(page).getByRole('alert')).toHaveText(PACK_FAILED);
    await page.unrouteAll();
    await cancelSharing(page, true);
    await pack(page, 1).click();
    await expect(feed(page).getByRole('alert')).toHaveCount(0);
    await expect(pack(page, 1)).toBeEnabled();
    expect(await sharedFiles(page)).toEqual([]);
  });

  test('Tom hat inzwischen ein Foto entfernt: Meldung, danach kommt das Paket ohne es', async ({ page }) => {
    const game = await annaInGame(page);
    const own = await evidenceOf(page, game, game.anna, { photos: 3 });
    await openFeed(page);
    await saveOwn(page).click();
    await expect(feed(page).getByText(/^3 Fotos\./)).toBeVisible();
    // Erst fertig laden lassen, was der Tipp nachsieht; dann entfernt Tom.
    await page.waitForLoadState('networkidle');
    const admin = adminClient();
    await admin.from('evidence').update({ path: null }).eq('path', own[1]!.path);
    await admin.storage.from('evidence').remove([own[1]!.path]);
    // Beim Server fragen statt im Zwischenspeicher des Browsers, wo ein schon angesehenes Foto noch liegt.
    await page.route(PHOTO_FILE, (route) => route.continue());
    await pack(page, 1).click();
    await expect(feed(page).getByRole('alert')).toHaveText(PACK_FAILED);
    await expect(feed(page).getByText(/^2 Fotos\./)).toBeVisible();
    await pack(page, 1).click();
    await expect.poll(() => sharedPacks(page)).toEqual([2]);
    expect((await sharedFiles(page)).map(({ size }) => size)).toEqual([own[0]!.size, own[2]!.size]);
  });

  test('Android nimmt höchstens 10 Dateien auf einmal: Dann lädt die App sie herunter @chromium', async ({ page }) => {
    const game = await annaInGame(page, 5);
    await evidenceOf(page, game, game.anna, { photos: 12 });
    await openFeed(page);
    await saveOwn(page).click();
    await refuseSharing(page, 'NotAllowedError', 'NotAllowedError');
    const downloads: string[] = [];
    page.on('download', (download) => downloads.push(download.suggestedFilename()));
    await pack(page, 1).click();
    await expect(feed(page).getByRole('status')).toHaveText('Fertig geladen. Tipp noch einmal auf „Paket 1 sichern“.');
    await pack(page, 1).click();
    await expect.poll(() => downloads.length).toBe(12);
    expect(new Set(downloads).size).toBe(12);
    await expect(feed(page).getByRole('alert')).toHaveCount(0);
  });
});
