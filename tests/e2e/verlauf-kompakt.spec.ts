// Verlauf mit kleinen Vorschaubildern (Issue #137, Szenarien S202–S204, G219–G223), in iPhone-Größe mit WebKit gegen die
// lokale Supabase. Tom (Ersteller), Carla, Ben, alle Adressen, Aufgaben, Fotos und Videos sind erfunden. Dass ein Video
// wirklich spielt, prüft `video.spec.ts` (S47).
import { randomUUID } from 'node:crypto';
import { test as base, devices, expect, type Locator, type Page } from '@playwright/test';
import {
  addPlayer,
  addTasks,
  adminClient,
  createAccount,
  createGameFor,
  deleteExpired,
  endGame,
  fullBoard,
  latestMail,
  startGame,
  uniqueEmail,
} from '../support/local-supabase';
import { contrastProblems } from '../support/contrast';
import { cameraPhoto } from '../support/photo';
import { openTab } from '../support/tabs';

// Ohne Service Worker, weil Playwright Anfragen einer von ihm gesteuerten Seite nicht zuverlässig abfängt.
const test = base.extend({ serviceWorkers: 'block' });

const THUMB = 72;
const NO_NET = 'Ohne Netz nicht verfügbar';
const PHOTO_MISSING = 'Das Foto lädt gerade nicht.';
const VIDEO_MISSING = 'Das Video lädt gerade nicht.';
const SIGN = /\/storage\/v1\/object\/sign\/evidence(-videos)?$/;
const FILE = /\/storage\/v1\/object\/sign\/evidence\/.+token=/;
const LONG_NAME = 'Maximiliane Beispiel';
const LONG_TASK = 'Einmal mit dem allerletzten Sessellift ganz nach oben fahren und dort ein Gipfelfoto machen, mit Brille';

const TASKS = ['Kopfstand mit Skiern', 'Als Erster am Lift', 'Germknödel gegessen', 'Rückwärts gefahren', 'Im Schnee gelegen', 'Gipfelfoto gemacht'];
/** So verteilt, dass keine Reihe voll wird und kein Bingo zwischen den Einträgen steht. */
const BOARD = [TASKS[0], TASKS[1], undefined, TASKS[2], undefined, TASKS[3], undefined, TASKS[4], TASKS[5]];

type Game = { gameId: string; carla: string; ben: string };

/** Laufendes 3×3-Spiel von Tom mit Ben und Carla; angemeldet ist Carla. */
async function carlasGame(page: Page, { ben: benName = 'Ben', tasks: texts = BOARD } = {}): Promise<Game> {
  const email = uniqueEmail('carla');
  const [tom, ben, carla] = await Promise.all([
    createAccount(uniqueEmail('tom'), 'Tom'),
    createAccount(uniqueEmail('ben'), benName),
    createAccount(email, 'Carla'),
  ]);
  const gameId = await createGameFor(tom, { size: 3, shuffle_per_player: false });
  await addTasks(gameId, fullBoard(3).map((task, index) => ({ ...task, text: texts[index] ?? task.text, proof_types: ['photo', 'video'] })));
  for (const player of [ben, carla]) await addPlayer(gameId, player);
  await startGame(gameId);
  await page.goto('/');
  await page.getByLabel('Deine Mail-Adresse').fill(email);
  await page.getByRole('button', { name: 'Code schicken' }).click();
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(email)).code);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await expect(page.getByRole('heading', { name: 'Hallo Carla', exact: true })).toBeVisible();
  return { gameId, carla, ben };
}

type Evidence = 'photo' | 'video' | null;

/** Hakt als Verwaltung ein Feld ab, mit Foto, Video (nur dem Namen nach eins) oder ohne; spätere Aufrufe stehen weiter oben. */
async function done(page: Page, { gameId }: Game, person: string, text: string, kind: Evidence, size: [number, number] = [640, 480]) {
  const admin = adminClient();
  const { data, error: missing } = await admin.from('tasks').select('id').eq('game_id', gameId).eq('text', text).single();
  if (missing) throw missing;
  const own = { game_id: gameId, user_id: person, task_id: (data as { id: string }).id };
  const now = new Date().toISOString();
  const checked = await admin.from('board_cells').update({ checked_at: now, arrived_at: now }).match(own);
  if (checked.error) throw checked.error;
  if (!kind) return;
  const name = `${gameId}/${person}/${own.task_id}/${randomUUID()}`;
  const picture = new Uint8Array(await cameraPhoto(page, 'steelblue', ...size));
  const upload = async (bucket: string, path: string, contentType: string) => {
    const { error } = await admin.storage.from(bucket).upload(path, picture, { contentType });
    if (error) throw error;
  };
  await upload('evidence', kind === 'photo' ? `${name}.jpg` : `${name}.thumb.jpg`, 'image/jpeg');
  if (kind === 'video') await upload('evidence-videos', `${name}.mp4`, 'video/mp4');
  const path = `${name}.${kind === 'photo' ? 'jpg' : 'mp4'}`;
  const { error } = await admin.from('evidence').insert({ ...own, path, seconds: kind === 'video' ? 20 : null });
  if (error) throw error;
}

const feed = (page: Page) => page.getByRole('tabpanel', { name: 'Verlauf' });
const entry = (page: Page, text: string) => feed(page).getByRole('listitem').filter({ hasText: text });
const line = (item: Locator) => item.getByText(/geschafft/);
const photoButton = (page: Page, text: string) => feed(page).getByRole('button', { name: `Foto zu ‚${text}‘ groß zeigen` });
const videoButton = (page: Page, text: string) => feed(page).getByRole('button', { name: `Video zu ‚${text}‘ abspielen` });

async function openFeed(page: Page) {
  await page.reload();
  await page.getByRole('button', { name: /^Skiurlaub 2027/ }).click();
  await openTab(page, 'Verlauf');
  await expect(feed(page).getByRole('listitem').first()).toBeVisible();
}

const boxOf = async (locator: Locator) => (await locator.boundingBox())!;
const setTextSize = (page: Page, size: string) => page.evaluate((value) => (document.documentElement.style.fontSize = value), size);

/** Steht das Bild rechts neben dem Text oder darunter? */
async function place(picture: Locator, text: Locator) {
  const [image, words] = [await boxOf(picture), await boxOf(text)];
  if (image.y >= words.y + words.height) return 'darunter';
  return image.x >= words.x + words.width ? 'rechts daneben' : 'überlappt';
}

/** Was aus der Karte ragt oder breiter ist als sein Platz. */
function outside(page: Page) {
  return feed(page).evaluate((panel) => {
    const card = panel.querySelector('.card')!.getBoundingClientRect();
    const wide = [...panel.querySelectorAll('li, li *')].filter((element) => {
      const box = element.getBoundingClientRect();
      return box.width > 0 && (box.left < card.left - 1 || box.right > card.right + 1 || element.scrollWidth > element.clientWidth + 1);
    });
    const scrolls = document.documentElement.scrollWidth > document.documentElement.clientWidth;
    return [...wide.map((element) => `${element.tagName} „${element.textContent!.slice(0, 30)}“`), ...(scrolls ? ['Seite'] : [])];
  });
}

/** Ob die Länge des Videos auf dem Satz steht, der statt des Bilds da ist. */
async function lengthCoversSentence(video: Locator) {
  const [sentence, length] = [await boxOf(video.getByText(VIDEO_MISSING)), await boxOf(video.getByText('▶ 0:20'))];
  return length.y < sentence.y + sentence.height && length.x < sentence.x + sentence.width;
}

/** Schlecht lesbare Stellen; ohne die Länge des Videos, deren halb durchsichtige Fläche die Messung nicht kennt. */
const unreadable = async (page: Page) => (await contrastProblems(page)).filter((problem) => !problem.includes('▶'));

/** Der Satz steht ganz da: breiter als das kleine Quadrat, nichts abgeschnitten, im Eintrag. */
async function expectSentence(item: Locator, sentence: string) {
  const words = item.getByText(sentence, { exact: true });
  await expect(words).toBeVisible();
  const cut = await words.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const text = range.getBoundingClientRect();
    const problems: string[] = [];
    if (text.width <= 72) problems.push('so schmal wie das Quadrat');
    for (let around: Element | null = element; around && around.tagName !== 'UL'; around = around.parentElement) {
      const box = around.getBoundingClientRect();
      if (text.left < box.left - 1 || text.right > box.right + 1 || text.top < box.top - 1 || text.bottom > box.bottom + 1) {
        problems.push(`ragt aus ${around.tagName}`);
      }
    }
    return problems;
  });
  expect(cut, sentence).toEqual([]);
}

test('S202, S204 kleines Bild rechts neben dem Text; ein Tipp zeigt es groß, danach steht der Verlauf an derselben Stelle', async ({ page }) => {
  const game = await carlasGame(page);
  for (const text of TASKS) await done(page, game, game.ben, text, 'photo');
  for (const text of TASKS) await done(page, game, game.carla, text, 'photo');
  await openFeed(page);
  // Ganz unten: Bens erster Eintrag.
  const button = photoButton(page, TASKS[0]!).last();
  await button.scrollIntoViewIfNeeded();
  expect(await boxOf(button)).toMatchObject({ width: THUMB, height: THUMB });
  expect(await place(button, line(entry(page, `Ben hat ‚${TASKS[0]}‘`)))).toBe('rechts daneben');
  const scrolled = () => page.evaluate(() => window.scrollY);
  const before = await scrolled();
  expect(before).toBeGreaterThan(0);
  await button.click();
  const viewer = page.getByRole('dialog', { name: `Ben hat ‚${TASKS[0]}‘ geschafft` });
  await expect(viewer.getByRole('button', { name: 'Sichern' })).toBeVisible();
  expect((await boxOf(viewer)).width).toBe(page.viewportSize()!.width);
  await viewer.getByRole('button', { name: 'Schließen' }).click();
  await expect(viewer).toHaveCount(0);
  expect(await scrolled()).toBe(before);
});

test('S203 ein Video trägt im kleinen Bild Abspielzeichen und Länge; ein Tipp öffnet es', async ({ page }) => {
  const game = await carlasGame(page);
  await done(page, game, game.ben, TASKS[3]!, 'video');
  await openFeed(page);
  const button = videoButton(page, TASKS[3]!);
  await expect(button.getByRole('img', { includeHidden: true })).toBeVisible();
  const box = await boxOf(button);
  expect(box).toMatchObject({ width: THUMB, height: THUMB });
  expect(await place(button, line(entry(page, TASKS[3]!)))).toBe('rechts daneben');
  for (const size of ['16px', '53px']) {
    await setTextSize(page, size);
    const length = button.getByText('▶ 0:20');
    await expect(length).toBeVisible();
    const [picture, badge] = [await boxOf(button), await boxOf(length)];
    expect(badge.x, size).toBeGreaterThanOrEqual(picture.x);
    expect(badge.y, size).toBeGreaterThanOrEqual(picture.y);
    expect(badge.x + badge.width, size).toBeLessThanOrEqual(picture.x + picture.width);
    expect(badge.y + badge.height, size).toBeLessThanOrEqual(picture.y + picture.height);
  }
  await button.click();
  await expect(page.getByRole('dialog', { name: `Ben hat ‚${TASKS[3]}‘ geschafft` }).getByRole('button', { name: 'Sichern' })).toBeVisible();
});

test('mindestens fünf Einträge mit Foto stehen auf 390 × 844 gleichzeitig da, auch unter „Meine Fotos und Videos sichern“', async ({ page }) => {
  const game = await carlasGame(page);
  for (const text of TASKS) await done(page, game, game.carla, text, 'photo');
  await openFeed(page);
  await expect(feed(page).getByRole('button', { name: 'Meine Fotos und Videos sichern' })).toBeInViewport({ ratio: 1 });
  const items = feed(page).getByRole('listitem').filter({ has: page.getByRole('button', { name: /groß zeigen$/ }) });
  await expect(items).toHaveCount(TASKS.length);
  // Jede Aufgabe hier braucht zwei Zeilen; mit der Uhrzeit ist der Text nicht höher als das Bild (Prüfung, Befund 1).
  for (const words of await items.locator('.feed-text').all()) expect((await boxOf(words)).height).toBeLessThanOrEqual(THUMB);
  const whole = await items.evaluateAll((all) => all.filter((item) => item.getBoundingClientRect().bottom <= window.innerHeight).length);
  expect(whole).toBeGreaterThanOrEqual(5);
});

test('ein Eintrag ohne Foto und Video nutzt die ganze Breite und bleibt niedriger als das Bild', async ({ page }) => {
  const game = await carlasGame(page);
  await done(page, game, game.ben, TASKS[0]!, 'photo');
  await done(page, game, game.ben, TASKS[1]!, null);
  await openFeed(page);
  const item = entry(page, TASKS[1]!);
  const [row, words] = [await boxOf(item), await boxOf(line(item))];
  expect(words.width).toBeGreaterThan(row.width - 1);
  const time = await boxOf(item.getByText(/^heute/));
  // Eine Zeile für den Satz, eine für die Uhrzeit.
  expect(time.y + time.height - words.y).toBeLessThan(THUMB);
});

test.describe('G219 die Sätze statt des Bilds', () => {
  const both = async (page: Page) => {
    const game = await carlasGame(page);
    await done(page, game, game.ben, TASKS[0]!, 'photo');
    await done(page, game, game.ben, TASKS[1]!, 'video');
    return game;
  };

  for (const size of ['16px', '53px']) {
    test(`ohne Netz, Schrift ${size}: ganz zu lesen`, async ({ page }) => {
      await both(page);
      await page.route(SIGN, (route) => route.abort());
      await openFeed(page);
      await setTextSize(page, size);
      for (const text of [TASKS[0]!, TASKS[1]!]) await expectSentence(entry(page, text), NO_NET);
      expect(await outside(page)).toEqual([]);
    });

    test(`das Bild selbst kommt nicht an, Schrift ${size}: ganz zu lesen, die Länge des Videos steht nicht darüber`, async ({ page }) => {
      await both(page);
      await page.route(FILE, (route) => route.abort());
      await openFeed(page);
      // Erst danach wächst die Schrift: Was dann unter dem Bildschirmrand läge, lüde der Browser gar nicht erst.
      for (const sentence of [PHOTO_MISSING, VIDEO_MISSING]) await expect(feed(page).getByText(sentence)).toBeVisible();
      await setTextSize(page, size);
      await expectSentence(entry(page, TASKS[0]!), PHOTO_MISSING);
      const video = entry(page, TASKS[1]!);
      await expectSentence(video, VIDEO_MISSING);
      expect(await lengthCoversSentence(video)).toBe(false);
      expect(await outside(page)).toEqual([]);
    });
  }

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`kommt das Bild selbst nicht an, ist der Satz ${colorScheme === 'light' ? 'hell' : 'dunkel'} gut lesbar, im Verlauf und auf der Karte`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await both(page);
      await page.route(FILE, (route) => route.abort());
      await openFeed(page);
      await expect(feed(page).getByText(PHOTO_MISSING)).toBeVisible();
      await expect(feed(page).getByText(VIDEO_MISSING)).toBeVisible();
      expect(await unreadable(page)).toEqual([]);
      // Bens Video auf der Karte seines Felds: derselbe Knopf.
      await openTab(page, 'Rangliste');
      await page.getByRole('list', { name: 'Rangliste' }).getByRole('button', { name: 'Ben' }).click();
      await page.getByTestId('brett').getByRole('button', { name: new RegExp(TASKS[1]!) }).click();
      await expect(page.getByRole('dialog').getByText(VIDEO_MISSING)).toBeVisible();
      expect(await unreadable(page)).toEqual([]);
      expect(await lengthCoversSentence(page.getByRole('dialog'))).toBe(false);
    });
  }

  test('nach dem Löschen: ganz zu lesen', async ({ page }) => {
    const { gameId } = await both(page);
    await endGame(gameId, 31);
    expect(deleteExpired()).toMatchObject({ exitCode: 0 });
    await openFeed(page);
    await expectSentence(entry(page, TASKS[0]!), 'Foto nach 30 Tagen gelöscht');
    await expectSentence(entry(page, TASKS[1]!), 'Video nach 30 Tagen gelöscht');
  });
});

test('G220 das Bild lädt langsam: Sein Platz ist frei gehalten, nichts springt', async ({ page }) => {
  const game = await carlasGame(page);
  for (const text of TASKS.slice(0, 3)) await done(page, game, game.ben, text, text === TASKS[1] ? 'video' : 'photo');
  const gate = () => {
    let open = () => {};
    const opened = new Promise<void>((resolve) => (open = resolve));
    return { opened, open };
  };
  const [links, files] = [gate(), gate()];
  await page.route(SIGN, async (route) => {
    await links.opened;
    await route.continue();
  });
  await page.route(FILE, async (route) => {
    await files.opened;
    await route.continue();
  });
  await openFeed(page);
  const places = () =>
    feed(page).getByRole('listitem').evaluateAll((all) => all.map((item) => [item.getBoundingClientRect().top, item.getBoundingClientRect().height]));
  await expect(feed(page).locator('[aria-busy]')).toHaveCount(3);
  const waiting = await places();
  // Das Bild steht neben dem Text; der Eintrag ist also schon jetzt mindestens so hoch wie das Bild.
  for (const [, height] of waiting) expect(height).toBeGreaterThanOrEqual(THUMB);
  links.open();
  await expect(photoButton(page, TASKS[0]!)).toBeVisible();
  expect(await places()).toEqual(waiting);
  files.open();
  const images = feed(page).locator('img');
  await expect.poll(() => images.evaluateAll((all) => all.map((image) => (image as HTMLImageElement).naturalWidth > 0))).toEqual([true, true, true]);
  expect(await places()).toEqual(waiting);
  expect(await boxOf(images.first())).toMatchObject({ width: THUMB, height: THUMB });
});

test('G221 Hoch- und Querformat füllen das Quadrat, ohne verzerrt zu sein', async ({ page }) => {
  const game = await carlasGame(page);
  // Die Kamera speichert quer, gezeigt wird wegen der Ausrichtung gedreht: 400 × 1600 wird breit.
  await done(page, game, game.ben, TASKS[0]!, 'photo', [1600, 400]);
  await done(page, game, game.ben, TASKS[1]!, 'photo', [400, 1600]);
  await openFeed(page);
  const images = feed(page).locator('img');
  await expect.poll(() => images.evaluateAll((all) => all.map((image) => (image as HTMLImageElement).naturalWidth))).toEqual([1600, 400]);
  for (const image of await images.all()) {
    expect(await boxOf(image)).toMatchObject({ width: THUMB, height: THUMB });
    await expect(image).toHaveCSS('object-fit', 'cover');
    await expect(image).toHaveCSS('object-position', '50% 50%');
  }
});

for (const [what, width, size] of [
  ['iPhone SE', devices['iPhone SE'].viewport.width, '16px'],
  ['iPhone SE mit größter Schrift', devices['iPhone SE'].viewport.width, '53px'],
  ['größte Schrift', 390, '53px'],
] as const) {
  test(`G222 ${what}: Das Bild steht unter dem Text, nichts ragt hinaus`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const game = await carlasGame(page, { ben: LONG_NAME, tasks: [LONG_TASK, TASKS[1]!] });
    await done(page, game, game.ben, LONG_TASK, 'photo');
    await done(page, game, game.ben, TASKS[1]!, 'video');
    await openFeed(page);
    await setTextSize(page, size);
    expect(await place(photoButton(page, LONG_TASK), entry(page, LONG_TASK).getByText(/^heute/))).toBe('darunter');
    expect(await place(videoButton(page, TASKS[1]!), entry(page, TASKS[1]!).getByText(/^heute/))).toBe('darunter');
    expect(await boxOf(photoButton(page, LONG_TASK))).toMatchObject({ width: THUMB, height: THUMB });
    expect(await outside(page)).toEqual([]);
  });
}

test('G223 langer Name und lange Aufgabe: Der Text bricht neben dem Bild um', async ({ page }) => {
  const game = await carlasGame(page, { ben: LONG_NAME, tasks: [LONG_TASK] });
  await done(page, game, game.ben, LONG_TASK, 'photo');
  await openFeed(page);
  const button = photoButton(page, LONG_TASK);
  expect(await place(button, line(entry(page, LONG_TASK)))).toBe('rechts daneben');
  expect((await boxOf(line(entry(page, LONG_TASK)))).height).toBeGreaterThan(THUMB);
  expect(await boxOf(button)).toMatchObject({ width: THUMB, height: THUMB });
  expect(await outside(page)).toEqual([]);
});
