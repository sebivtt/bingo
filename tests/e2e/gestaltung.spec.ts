// Erscheinungsbild im Vereinsstil und Name „Pisten-Bingo“ (Issue #38, NFA-05, Szenarien S1–S6, V1–V3, G1–G3),
// in iPhone-Größe mit WebKit gegen die lokale Supabase. Alle Personen und Adressen sind erfunden.
import { randomUUID } from 'node:crypto';
import { devices, expect, test, type Page } from '@playwright/test';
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
  localSupabase,
  startGame,
  signedInClient,
  uniqueEmail,
} from '../support/local-supabase';
import { contrastProblems } from '../support/contrast';
import { cameraPhoto } from '../support/photo';
import { fakeShareMenu, refuseSharing } from '../support/waiting';
import { unfoldInstallHint, unfoldMoreSettings, unfoldRequests } from '../support/folds';
import { openTab } from '../support/tabs';
import { closeSettings, openSettings } from '../support/settings';
import { openProfile } from '../support/profile';

// Farben aus dem Issue, wie der Browser sie meldet. Absichtlich ausgeschrieben: geprüft wird gegen das Issue.
const VIOLET = 'rgb(97, 107, 249)';
const NAVY = 'rgb(30, 32, 80)';
const WHITE = 'rgb(255, 255, 255)';
const CARD_DARK = 'rgb(44, 47, 107)';
const LIGHT_BACKGROUNDS = ['rgb(245, 246, 255)', 'rgb(201, 203, 245)'];
const NAME_QUESTION = 'Wie sollen dich die anderen nennen?';

/** Hintergrundfarbe des ersten Elements ab `selector` aufwärts, das eine eigene, deckende Hintergrundfarbe hat. */
function backgroundOf(page: Page, selector: string) {
  return page.locator(selector).first().evaluate((start) => {
    for (let element: Element | null = start; element; element = element.parentElement) {
      const color = getComputedStyle(element).backgroundColor;
      if (color !== 'rgba(0, 0, 0, 0)' && color !== 'transparent') return color;
    }
    return getComputedStyle(document.documentElement).backgroundColor;
  });
}

/** Gegen die sichtbare Breite: `innerWidth` wächst auf dem Handy mit zu breitem Inhalt mit (unabhängige Prüfung, B2). */
async function expectNoSideScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

/** Startseite → Code-Seite → (ohne Namen) Namensseite. Liefert die Mail-Adresse. */
async function reachCodePage(page: Page, email = uniqueEmail('anna')) {
  await page.goto('/');
  await page.getByLabel('Deine Mail-Adresse').fill(email);
  await page.getByRole('button', { name: 'Code schicken' }).click();
  await expect(page.getByLabel('Code', { exact: true })).toBeVisible();
  return email;
}

async function signIn(page: Page, displayName?: string) {
  const email = uniqueEmail('anna');
  const id = await createAccount(email, displayName);
  await reachCodePage(page, email);
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(email)).code);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  return id;
}

/**
 * Seiten aus #32 nacheinander: „Meine Spiele“ mit Spielen, „Neues Spiel“ mit Meldung, Einstellungen vor und nach dem
 * Start; dazu „Als Vorlage kopieren“ (#13). `check` prüft jede davon.
 */
async function visitGamePages(page: Page, userId: string, check: (where: string) => Promise<void>) {
  // Fast 60 Zeichen, damit ein langer Titel geprüft ist.
  const title = 'Skiurlaub am Arlberg mit einem recht langen Titel zum Prüfen';
  await createGameFor(userId, { title, free_cell: true, ends_on: '2099-03-12' });
  await startGame(await createGameFor(userId, { title: 'Läuft schon' }));
  await page.reload();
  await expect(page.getByRole('listitem')).toHaveCount(2);
  await check('Meine Spiele');
  await page.getByRole('button', { name: 'Neues Spiel' }).click();
  await page.getByRole('button', { name: 'Spiel anlegen' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await check('Neues Spiel mit Meldung');
  await unfoldMoreSettings(page);
  await check('Neues Spiel mit weiteren Einstellungen');
  await page.getByRole('button', { name: 'Zurück' }).click();
  await page.getByRole('listitem').filter({ hasText: title }).getByRole('button').click();
  await openSettings(page);
  await expect(page.getByRole('button', { name: 'Spiel löschen' })).toBeVisible();
  await check('Einstellungen vor dem Start');
  await closeSettings(page);
  await check('Spiel vor dem Start');
  await page.getByRole('button', { name: 'Zurück' }).click();
  await page.getByRole('listitem').filter({ hasText: 'Läuft schon' }).getByRole('button').click();
  await openSettings(page);
  await expect(page.getByLabel('Titel')).toBeVisible();
  await check('Einstellungen nach dem Start');
  // #13: Rückfrage und danach das neue Spiel mit seinem Hinweis.
  await page.getByRole('button', { name: 'Als Vorlage kopieren' }).click();
  await check('Rückfrage zum Kopieren');
  await page.getByRole('dialog').getByRole('button', { name: 'Kopieren' }).click();
  await expect(page.getByText('Kopie angelegt.')).toBeVisible();
  await check('Kopie mit Hinweis');
}

/** Blauviolette Seite mit Bergkette als unterem Abschluss, die keinen Knopf und kein Feld verdeckt (S1, S2, G3). */
async function expectBrandPage(page: Page) {
  // Beim Öffnen ersetzt die App ihre leere Seite durch die richtige; dazwischen gäbe es keine Farbe (Issue #140, F10).
  await expect(page.locator('main:not([aria-busy])')).toBeVisible();
  expect(await backgroundOf(page, 'main')).toBe(VIOLET);
  const mountains = page.getByTestId('bergkette');
  await expect(mountains).toBeVisible();
  const mountainsTop = (await mountains.boundingBox())!.y;
  for (const control of await page.locator('main button, main input').all()) {
    const box = (await control.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(mountainsTop);
  }
  for (const input of await page.locator('main input').all()) {
    expect(await input.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(WHITE);
  }
}

test.describe('erlaubt', () => {
  test('S1 Anna öffnet die App: blauviolett, Logo, „Pisten-Bingo“ in Anton, Bergkette unten', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle('Pisten-Bingo');
    const title = page.getByRole('heading', { level: 1, name: 'Pisten-Bingo' });
    await expect(title).toBeVisible();
    expect(await title.evaluate((element) => getComputedStyle(element).fontFamily)).toMatch(/^"?Anton"?,/);
    const logo = page.getByRole('img', { name: 'SC Piste & Prosecco' });
    await expect(logo).toBeVisible();
    await expect(logo).toHaveAttribute('src', '/logo.svg');
    expect(await logo.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
    await expectBrandPage(page);
  });

  test('S2 Anna meldet sich an: Code- und Namensseite blauviolett, Felder weiß', async ({ page }) => {
    const email = uniqueEmail('anna');
    await createAccount(email);
    await reachCodePage(page, email);
    await expectBrandPage(page);
    await page.getByLabel('Code', { exact: true }).fill((await latestMail(email)).code);
    await page.getByRole('button', { name: 'Anmelden' }).click();
    await expect(page.getByLabel(NAME_QUESTION)).toBeVisible();
    await expectBrandPage(page);
    // Überschriften in Anton, auch die Frage auf der Karte (unabhängige Prüfung, B3).
    const question = page.getByRole('heading', { level: 1, name: NAME_QUESTION });
    expect(await question.evaluate((element) => getComputedStyle(element).fontFamily)).toMatch(/^"?Anton"?,/);
  });

  test('Arbeitsbildschirm hell: blauvioletter Kopf, heller Grund, weiße Karten', async ({ page }) => {
    await signIn(page, 'Anna');
    await expect(page.getByRole('heading', { name: 'Hallo Anna', exact: true })).toBeVisible();
    expect(await backgroundOf(page, 'header')).toBe(VIOLET);
    await expect(page.getByRole('banner')).toContainText('Pisten-Bingo');
    expect(LIGHT_BACKGROUNDS).toContain(await backgroundOf(page, 'main'));
    expect(await backgroundOf(page, 'main :text("Noch keine Spiele. Leg eins an oder lass dich einladen.")')).toBe(WHITE);
    expect(await page.getByRole('heading', { name: 'Hallo Anna' }).evaluate((h) => getComputedStyle(h).color)).toBe(NAVY);
  });
});

test.describe('S3 dunkle Darstellung folgt dem iPhone', () => {
  test.use({ colorScheme: 'dark' });

  test('Startseite bleibt blauviolett', async ({ page }) => {
    await page.goto('/');
    await expectBrandPage(page);
  });

  test('Arbeitsbildschirm nachtblau, Karten dunkel, Schrift weiß', async ({ page }) => {
    await signIn(page, 'Anna');
    await expect(page.getByRole('heading', { name: 'Hallo Anna', exact: true })).toBeVisible();
    expect(await backgroundOf(page, 'header')).toBe(VIOLET);
    expect(await backgroundOf(page, 'main')).toBe(NAVY);
    expect(await backgroundOf(page, 'main :text("Noch keine Spiele. Leg eins an oder lass dich einladen.")')).toBe(CARD_DARK);
    expect(await page.getByText('Noch keine Spiele. Leg eins an oder lass dich einladen.').evaluate((p) => getComputedStyle(p).color)).toBe(WHITE);
  });
});

test('S4 App-Symbol: weißer Berg auf Blauviolett, in allen erzeugten Größen', async ({ page }) => {
  await page.goto('/');
  for (const file of ['/icon-192.png', '/icon-512.png', '/apple-touch-icon.png']) {
    const pixels = await page.evaluate(async (src) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [image.width, image.height];
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      const at = (x: number, y: number) => [...context.getImageData(x, y, 1, 1).data].slice(0, 3).join(',');
      // Ecke oben links: Hintergrund. Unten in der Mitte: der Berg.
      return { corner: at(2, 2), mountain: at(image.width / 2, image.height * 0.8) };
    }, file);
    expect(pixels.corner, file).toBe('97,107,249');
    expect(pixels.mountain, file).toBe('255,255,255');
  }
});

test.describe('verboten', () => {
  for (const colorScheme of ['light', 'dark'] as const) {
    test.describe(`V1 kein Text unter der Mindest-Lesbarkeit (${colorScheme === 'light' ? 'hell' : 'dunkel'})`, () => {
      test.use({ colorScheme });

      test('Startseite mit Meldung, Code-Seite', async ({ page }) => {
        await page.goto('/');
        await page.getByRole('button', { name: 'Code schicken' }).click();
        await expect(page.getByRole('alert')).toBeVisible();
        expect(await contrastProblems(page)).toEqual([]);
        await reachCodePage(page);
        await page.getByLabel('Code', { exact: true }).fill('000000');
        await page.getByRole('button', { name: 'Anmelden' }).click();
        await expect(page.getByRole('alert')).toBeVisible();
        expect(await contrastProblems(page)).toEqual([]);
      });

      test('Namensseite mit Meldung, Startseite nach der Anmeldung, Profil, Name ändern', async ({ page }) => {
        await signIn(page);
        await page.getByLabel(NAME_QUESTION).fill('A');
        await page.getByRole('button', { name: 'Weiter' }).click();
        await expect(page.getByRole('alert')).toBeVisible();
        expect(await contrastProblems(page)).toEqual([]);
        await page.getByLabel(NAME_QUESTION).fill('Anna');
        await page.getByRole('button', { name: 'Weiter' }).click();
        await expect(page.getByRole('heading', { name: 'Hallo Anna', exact: true })).toBeVisible();
        expect(await contrastProblems(page)).toEqual([]);
        await openProfile(page);
        expect(await contrastProblems(page)).toEqual([]);
        await page.getByRole('button', { name: 'Name ändern' }).click();
        await expect(page.getByRole('button', { name: 'Abbrechen' })).toBeVisible();
        expect(await contrastProblems(page)).toEqual([]);
      });

      test('Meine Spiele, Neues Spiel, Einstellungen eines Spiels (#32)', async ({ page }) => {
        const id = await signIn(page, 'Anna');
        await expect(page.getByRole('heading', { name: 'Hallo Anna', exact: true })).toBeVisible();
        await visitGamePages(page, id, async (where) => expect(await contrastProblems(page), where).toEqual([]));
      });
    });
  }

  test('V2 die App fragt nur die eigene Adresse und Supabase an, Anton kommt von der eigenen Adresse', async ({
    page,
    baseURL,
  }) => {
    const allowed = new Set([new URL(baseURL!).origin, new URL(localSupabase().API_URL).origin]);
    const foreign: string[] = [];
    const fonts: string[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (!allowed.has(url.origin)) foreign.push(request.url());
      if (request.resourceType() === 'font') fonts.push(request.url());
    });
    await signIn(page);
    await page.getByLabel(NAME_QUESTION).fill('Anna');
    await page.getByRole('button', { name: 'Weiter' }).click();
    await expect(page.getByRole('heading', { name: 'Hallo Anna', exact: true })).toBeVisible();
    // Der Kopf „Pisten-Bingo“ steht in Anton; der Browser lädt die Schrift, sobald er sie zum ersten Mal braucht.
    await expect.poll(() => page.evaluate(() => document.fonts.check('16px Anton'))).toBe(true);
    expect(foreign).toEqual([]);
    expect(fonts.length).toBeGreaterThan(0);
    for (const font of fonts) expect(new URL(font).origin).toBe(new URL(baseURL!).origin);
  });
});

test.describe('Grenzfälle', () => {
  test('G1 bis Anton geladen ist, steht der Text in der Systemschrift', async ({ page }) => {
    // Wie ohne Netz und ohne Zwischenspeicher: Die Schrift kommt nie an.
    await page.route(/\.(woff2?|ttf)(\?.*)?$/, (route) => route.abort());
    await page.goto('/');
    const title = page.getByRole('heading', { level: 1, name: 'Pisten-Bingo' });
    await expect(title).toBeVisible();
    // Entscheidend ist „swap“: Der Browser zeigt sofort die Ersatzschrift aus der Liste, statt den Text unsichtbar zu
    // lassen. Ob der Text gerade sichtbar ist, lässt sich im Test nicht zuverlässig messen (unabhängige Prüfung, B4).
    const display = await page.evaluate(() => [...document.fonts].filter((f) => f.family.includes('Anton')).map((f) => f.display));
    expect(display.length).toBeGreaterThan(0);
    for (const value of display) expect(value).toBe('swap');
  });

});

/**
 * G2: Bei großer Schrift aus den iPhone-Einstellungen (bis 200 %) ragt nichts aus Karten und Knöpfen, und die Seite
 * scrollt nicht waagerecht. Die App rechnet alle Schriftgrößen von der Grundschrift aus.
 */
async function expectNothingEscapes(page: Page, where: string, sizes = ['100%', '200%']) {
  for (const size of sizes) {
    await page.evaluate((value) => (document.documentElement.style.fontSize = value), size);
    await expectNoSideScroll(page);
    const escaped = await page.evaluate(() =>
      [...document.querySelectorAll('main *, header *, footer *')]
        .filter((element) => {
          const box = element.getBoundingClientRect();
          const parent = element.parentElement!.getBoundingClientRect();
          const outside = box.left < parent.left - 1 || box.right > parent.right + 1;
          // Text, der breiter ist als sein Knopf oder seine Karte, ändert deren Rand nicht, nur ihre Inhaltsbreite.
          const textTooWide = element.scrollWidth > element.clientWidth + 1 && getComputedStyle(element).overflowX === 'visible';
          return box.width > 0 && (outside || textTooWide);
        })
        .map((element) => `${element.tagName} „${element.textContent!.slice(0, 30)}“`),
    );
    expect(escaped, `${where}, ${size}`).toEqual([]);
  }
  await page.evaluate(() => (document.documentElement.style.fontSize = ''));
}

test.describe('G2 langer Name und große Schrift brechen nicht aus Karten und Knöpfen aus', () => {
  for (const viewport of [{ width: 390, height: 844 }, devices['iPhone SE'].viewport]) {
    test(`${viewport.width} Punkte breit, alle Seiten`, async ({ page }) => {
      await page.setViewportSize(viewport);
      // Auf dem iPhone SE zusätzlich knapp über dem Doppelten: Dort war „Neues Spiel“ zu breit (#84).
      const sizes = viewport.width === 320 ? ['100%', '200%', '33px'] : ['100%', '200%'];
      const email = uniqueEmail('anna');
      const userId = await createAccount(email);
      await page.goto('/');
      await expectNothingEscapes(page, 'Startseite', sizes);
      await reachCodePage(page, email);
      await expectNothingEscapes(page, 'Code', sizes);
      await page.getByLabel('Code', { exact: true }).fill((await latestMail(email)).code);
      await page.getByRole('button', { name: 'Anmelden' }).click();
      await page.getByLabel(NAME_QUESTION).fill('A');
      await page.getByRole('button', { name: 'Weiter' }).click();
      await expect(page.getByRole('alert')).toBeVisible();
      await expectNothingEscapes(page, 'Name', sizes);
      await page.getByLabel(NAME_QUESTION).fill('WWWWWWWWWWWWWWWWWWWW');
      await page.getByRole('button', { name: 'Weiter' }).click();
      await expect(page.getByRole('heading', { name: /^Hallo W+$/ })).toBeVisible();
      await expectNothingEscapes(page, 'Startseite nach der Anmeldung', sizes);
      await visitGamePages(page, userId, (where) => expectNothingEscapes(page, where, sizes));
    });
  }
});

test.describe('G3 iPhone SE', () => {
  // Kleinstes iPhone, das Safari noch aktuell hält (320 × 568 Punkte).
  test.use({ viewport: devices['iPhone SE'].viewport });

  test('Startseite ohne waagerechtes Scrollen, die Bergkette verdeckt keinen Knopf', async ({ page }) => {
    await page.goto('/');
    await expectNoSideScroll(page);
    await expectBrandPage(page);
  });
});

/**
 * Brett beim Füllen (#33): ein 7×7 mit langen Aufgaben, Stichwörtern und drei Zeichen je Feld, dazu das Fenster eines
 * Felds und „Nicht mehr auf dem Brett“. `check` prüft jeden dieser Stände.
 */
async function visitBoard(page: Page, userId: string, check: (where: string) => Promise<void>) {
  const long = 'Einmal mit dem allerletzten Sessellift ganz nach oben fahren und dort ein Gipfelfoto machen, mit Brille';
  const tasks = fullBoard(7).map((task) => ({ ...task, text: long, keyword: 'Gipfelfoto12', proof_types: ['photo', 'video', 'confirmation'] }));
  const gameId = await createGameFor(userId, { title: 'Brett', size: 7 });
  await addTasks(gameId, [...tasks.slice(1), { row_index: null, column_index: null, text: long }]);
  await page.reload();
  await page.getByRole('listitem').filter({ hasText: 'Brett' }).getByRole('button').click();
  await expect(page.getByTestId('brett')).toBeVisible();
  await check('Brett 7×7 beim Füllen');
  await page.getByRole('button', { name: /^Feld 2:/ }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await check('Fenster eines Felds');
}

test.describe('Brett füllen (#33)', () => {
  for (const colorScheme of ['light', 'dark'] as const) {
    test.describe(colorScheme === 'light' ? 'hell' : 'dunkel', () => {
      test.use({ colorScheme });

      test('V1 kein Text unter der Mindest-Lesbarkeit', async ({ page }) => {
        const id = await signIn(page, 'Anna');
        await expect(page.getByRole('heading', { name: 'Hallo Anna', exact: true })).toBeVisible();
        await visitBoard(page, id, async (where) => expect(await contrastProblems(page), where).toEqual([]));
      });
    });
  }

  for (const viewport of [{ width: 390, height: 844 }, devices['iPhone SE'].viewport]) {
    test(`G2 große Schrift bricht nicht aus, ${viewport.width} Punkte breit`, async ({ page }) => {
      await page.setViewportSize(viewport);
      const id = await signIn(page, 'Anna');
      await expect(page.getByRole('heading', { name: 'Hallo Anna', exact: true })).toBeVisible();
      await visitBoard(page, id, (where) => expectNothingEscapes(page, where));
    });
  }
});

/**
 * Spiel mit voller Reihe, Gewinnern und Rangliste mit langem Namen (#7), laufend und als „Endstand“, aus Sicht einer
 * Mitspielerin. `check` prüft beide.
 */
async function visitRanking(page: Page, userId: string, check: (where: string) => Promise<void>) {
  const creatorId = await createAccount(uniqueEmail('lang'), 'WWWWWWWWWWWWWWWWWWWW');
  const gameId = await createGameFor(creatorId, { title: 'Rangliste', size: 3, shuffle_per_player: false });
  await addTasks(gameId, fullBoard(3));
  await addPlayer(gameId, userId);
  await startGame(gameId);
  const { error } = await adminClient()
    .from('board_cells')
    .update({ checked_at: new Date().toISOString() })
    .eq('game_id', gameId)
    .eq('row_index', 1);
  if (error) throw error;
  const open = async (result: RegExp) => {
    await page.reload();
    await page.getByRole('listitem').filter({ hasText: 'Rangliste' }).getByRole('button').click();
    await expect(page.getByText(result)).toBeVisible();
  };
  await open(/hat das erste Bingo! Das Spiel läuft weiter\.$/);
  await check('Brett mit Ergebnis');
  await openTab(page, 'Rangliste');
  await check('Rangliste');
  await endGame(gameId, 2);
  await open(/hat gewonnen!$/);
  await check('Endstand');
  await openTab(page, 'Verlauf');
  await check('Verlauf nach dem Ende');
}

test.describe('Rangliste und Endstand (#7)', () => {
  for (const colorScheme of ['light', 'dark'] as const) {
    test.describe(colorScheme === 'light' ? 'hell' : 'dunkel', () => {
      test.use({ colorScheme });

      test('V1 kein Text unter der Mindest-Lesbarkeit', async ({ page }) => {
        const id = await signIn(page, 'Anna');
        await expect(page.getByRole('heading', { name: 'Hallo Anna', exact: true })).toBeVisible();
        await visitRanking(page, id, async (where) => expect(await contrastProblems(page), where).toEqual([]));
      });
    });
  }

  for (const viewport of [{ width: 390, height: 844 }, devices['iPhone SE'].viewport]) {
    test(`G2 große Schrift bricht nicht aus, ${viewport.width} Punkte breit`, async ({ page }) => {
      await page.setViewportSize(viewport);
      const id = await signIn(page, 'Anna');
      await expect(page.getByRole('heading', { name: 'Hallo Anna', exact: true })).toBeVisible();
      await visitRanking(page, id, (where) => expectNothingEscapes(page, where));
    });
  }
});

/**
 * Bestätigung (#8) mit langen Namen und Texten: Startseite mit „Bitte bestätigen“ (auch mit offenem Grund) und „Neu seit
 * deinem letzten Besuch“, wartendes Feld auf einem 7×7, die Karte beim Anfragen und mit Ablehnung. `check` prüft alles.
 */
async function visitConfirmations(page: Page, userId: string, check: (where: string) => Promise<void>) {
  const name = 'WWWWWWWWWWWWWWWWWWWW';
  const text = 'Einmal mit dem allerletzten Sessellift ganz nach oben fahren und dort ein Gipfelfoto machen, mit Brille';
  const email = uniqueEmail('lang');
  const creatorId = await createAccount(email, name);
  const gameId = await createGameFor(creatorId, { title: 'Skiurlaub am Arlberg mit einem recht langen Titel zum Prüfen', size: 7, shuffle_per_player: false });
  await addTasks(gameId, fullBoard(7).map((task) => ({ ...task, text, proof_types: ['confirmation'] })));
  await addPlayer(gameId, userId);
  await startGame(gameId);
  const other = await signedInClient(email);
  const { data } = await adminClient().from('tasks').select('id').eq('game_id', gameId).order('row_index').order('column_index');
  const taskIds = (data as { id: string }[]).map((row) => row.id);
  await other.rpc('request_confirmation', { task: taskIds[8], witness: userId });
  // Nach dem ersten Besuch ein Bingo der anderen Person.
  await page.reload();
  await expect(page.getByRole('region', { name: 'Bitte bestätigen' })).toBeVisible();
  await expect
    .poll(async () => (await adminClient().from('last_visits').select('user_id').eq('user_id', userId)).data?.length)
    .toBe(1);
  const now = new Date().toISOString();
  await adminClient().from('board_cells').update({ checked_at: now, arrived_at: now }).eq('game_id', gameId).eq('user_id', creatorId).eq('row_index', 0);
  await page.reload();
  await expect(page.getByRole('region', { name: 'Neu seit deinem letzten Besuch' })).toBeVisible();
  await check('Startseite mit Anfrage und neuem Bingo');
  await unfoldInstallHint(page);
  await check('Startseite mit aufgeklapptem Hinweis zum Home-Bildschirm');
  await page.getByRole('button', { name: 'Ablehnen' }).click();
  await page.getByLabel('Grund (freiwillig)').fill('x'.repeat(121));
  await page.getByRole('button', { name: 'Ablehnen' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await check('Ablehnen mit Meldung');
  await page.getByRole('button', { name: /^Skiurlaub am Arlberg/ }).click();
  await unfoldRequests(page);
  await check('Spiel mit aufgeklappter Anfrage');
  await page.getByRole('button', { name: /^Feld 1:/ }).click();
  await check('Karte zum Anfragen');
  await page.getByRole('button', { name: 'Um Bestätigung bitten' }).click();
  await expect(page.getByText('wartet', { exact: true })).toBeVisible();
  await check('Brett mit wartendem Feld');
  const { data: asked } = await adminClient().from('confirmation_requests').select('id').eq('game_id', gameId).eq('user_id', userId).single();
  await other.rpc('answer_request', { request: (asked as { id: string }).id, confirm: false, rejection_reason: 'W'.repeat(120) });
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByText('wartet', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: /^Feld 1:/ }).click();
  await expect(page.getByText(/hat abgelehnt: W+/)).toBeVisible();
  await check('Karte mit Ablehnung');
}

test.describe('Bestätigung (#8)', () => {
  for (const colorScheme of ['light', 'dark'] as const) {
    test.describe(colorScheme === 'light' ? 'hell' : 'dunkel', () => {
      test.use({ colorScheme });

      test('V1 kein Text unter der Mindest-Lesbarkeit', async ({ page }) => {
        const id = await signIn(page, 'Anna');
        await expect(page.getByRole('heading', { name: 'Hallo Anna', exact: true })).toBeVisible();
        await visitConfirmations(page, id, async (where) => expect(await contrastProblems(page), where).toEqual([]));
      });
    });
  }

  for (const viewport of [{ width: 390, height: 844 }, devices['iPhone SE'].viewport]) {
    test(`G2 große Schrift bricht nicht aus, ${viewport.width} Punkte breit`, async ({ page }) => {
      await page.setViewportSize(viewport);
      const id = await signIn(page, 'Anna');
      await expect(page.getByRole('heading', { name: 'Hallo Anna', exact: true })).toBeVisible();
      await visitConfirmations(page, id, (where) => expectNothingEscapes(page, where));
    });
  }
});

/**
 * Das offene Foto füllt den Bildschirm, liegt also zu Recht außerhalb der Karte, aus der es kommt: Hier muss alles auf dem
 * Bildschirm stehen, auch die Knöpfe unten, und vom Foto etwas übrig bleiben.
 */
async function expectViewerFits(page: Page, where: string) {
  for (const size of ['100%', '200%']) {
    await page.evaluate((value) => (document.documentElement.style.fontSize = value), size);
    const outside = await page.evaluate(() =>
      [...document.querySelectorAll('dialog[open] > *')]
        .filter((element) => {
          const box = element.getBoundingClientRect();
          const offScreen = box.left < 0 || box.top < 0 || box.right > innerWidth + 1 || box.bottom > innerHeight + 1;
          const tooWide = element.scrollWidth > element.clientWidth + 1;
          // Nur das Foto gibt nach, wenn Text und Knöpfe viel Platz brauchen; es darf nicht ganz verschwinden.
          return offScreen || tooWide || (element instanceof HTMLImageElement && box.height < 40);
        })
        .map((element) => `${element.tagName} „${element.textContent!.slice(0, 30)}“ ${JSON.stringify(element.getBoundingClientRect())}`),
    );
    expect(outside, `${where}, ${size}`).toEqual([]);
  }
  await page.evaluate(() => (document.documentElement.style.fontSize = ''));
}

/** Sichern (#42): das offene Foto mit Meldung und die Pakete mit Meldung im Verlauf. `check` prüft beide. */
async function visitSaving(page: Page, userId: string, check: (where: string) => Promise<void>, checkViewer = check) {
  const gameId = await createGameFor(userId, { title: 'Sichern', size: 3 });
  await addTasks(gameId, fullBoard(3).map((task) => ({ ...task, proof_types: ['photo'] })));
  await startGame(gameId);
  const admin = adminClient();
  const { data } = await admin.from('board_cells').select('task_id').eq('game_id', gameId).limit(1).single();
  const own = { game_id: gameId, user_id: userId, task_id: (data as { task_id: string }).task_id };
  const path = `${gameId}/${userId}/${own.task_id}/${randomUUID()}.jpg`;
  await admin.storage.from('evidence').upload(path, new Uint8Array(await cameraPhoto(page, 'steelblue', 640, 480)), { contentType: 'image/jpeg' });
  const now = new Date().toISOString();
  await admin.from('board_cells').update({ checked_at: now, arrived_at: now }).match(own);
  const { error } = await admin.from('evidence').insert({ ...own, path });
  if (error) throw error;
  await fakeShareMenu(page);
  await page.reload();
  await page.getByRole('listitem').filter({ hasText: 'Sichern' }).getByRole('button').click();
  await openTab(page, 'Verlauf');
  await page.getByRole('button', { name: 'Meine Fotos und Videos sichern' }).click();
  await refuseSharing(page, 'DataError', 'DataError');
  await page.getByRole('button', { name: 'Paket 1 sichern' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await check('Pakete mit Meldung');
  await page.getByRole('button', { name: /groß zeigen$/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Sichern' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
  await checkViewer('Foto bildschirmfüllend mit Meldung');
}

test.describe('Fotos und Videos sichern (#42)', () => {
  for (const colorScheme of ['light', 'dark'] as const) {
    test.describe(colorScheme === 'light' ? 'hell' : 'dunkel', () => {
      test.use({ colorScheme });

      test('V1 kein Text unter der Mindest-Lesbarkeit', async ({ page }) => {
        const id = await signIn(page, 'Anna');
        await expect(page.getByRole('heading', { name: 'Hallo Anna', exact: true })).toBeVisible();
        await visitSaving(page, id, async (where) => expect(await contrastProblems(page), where).toEqual([]));
      });
    });
  }

  for (const viewport of [{ width: 390, height: 844 }, devices['iPhone SE'].viewport]) {
    test(`G2 große Schrift bricht nicht aus, ${viewport.width} Punkte breit`, async ({ page }) => {
      await page.setViewportSize(viewport);
      const id = await signIn(page, 'Anna');
      await expect(page.getByRole('heading', { name: 'Hallo Anna', exact: true })).toBeVisible();
      await visitSaving(page, id, (where) => expectNothingEscapes(page, where), (where) => expectViewerFits(page, where));
    });
  }
});

/** Löschen nach 30 Tagen (#43): Hinweis in „Meine Spiele“ und im Spiel, danach der Satz statt des Fotos. `check` prüft alles. */
async function visitExpiry(page: Page, userId: string, check: (where: string) => Promise<void>) {
  const gameId = await createGameFor(userId, { title: 'Löschen', size: 3 });
  await addTasks(gameId, fullBoard(3).map((task) => ({ ...task, proof_types: ['photo'] })));
  await startGame(gameId);
  const admin = adminClient();
  const { data } = await admin.from('board_cells').select('task_id').eq('game_id', gameId).limit(1).single();
  const own = { game_id: gameId, user_id: userId, task_id: (data as { task_id: string }).task_id };
  const now = new Date().toISOString();
  await admin.from('board_cells').update({ checked_at: now, arrived_at: now }).match(own);
  const { error } = await admin.from('evidence').insert({ ...own, path: `${gameId}/${userId}/${own.task_id}/${randomUUID()}.jpg` });
  if (error) throw error;
  await endGame(gameId, 2);
  const open = async () => {
    await page.reload();
    await page.getByRole('listitem').filter({ hasText: 'Löschen' }).getByRole('button').click();
  };
  await page.reload();
  await expect(page.getByText(/Fotos und Videos sind noch bis/)).toBeVisible();
  await check('Meine Spiele mit Hinweis');
  await open();
  await expect(page.getByText(/Fotos und Videos sind noch bis/)).toBeVisible();
  await check('Spiel mit Hinweis');
  await endGame(gameId, 31);
  expect(deleteExpired()).toMatchObject({ exitCode: 0 });
  await open();
  await openTab(page, 'Verlauf');
  await expect(page.getByText('Foto nach 30 Tagen gelöscht')).toBeVisible();
  await check('Verlauf nach dem Löschen');
  await openTab(page, 'Brett');
  await page.getByRole('button', { name: /^Feld \d: .+, erledigt/ }).click();
  await expect(page.getByRole('dialog').getByText('Foto nach 30 Tagen gelöscht')).toBeVisible();
  await check('Karte nach dem Löschen');
}

test.describe('Fotos und Videos löschen (#43)', () => {
  for (const colorScheme of ['light', 'dark'] as const) {
    test.describe(colorScheme === 'light' ? 'hell' : 'dunkel', () => {
      test.use({ colorScheme });

      test('V1 kein Text unter der Mindest-Lesbarkeit', async ({ page }) => {
        const id = await signIn(page, 'Anna');
        await expect(page.getByRole('heading', { name: 'Hallo Anna', exact: true })).toBeVisible();
        await visitExpiry(page, id, async (where) => expect(await contrastProblems(page), where).toEqual([]));
      });
    });
  }

  for (const viewport of [{ width: 390, height: 844 }, devices['iPhone SE'].viewport]) {
    test(`G2 große Schrift bricht nicht aus, ${viewport.width} Punkte breit`, async ({ page }) => {
      await page.setViewportSize(viewport);
      const id = await signIn(page, 'Anna');
      await expect(page.getByRole('heading', { name: 'Hallo Anna', exact: true })).toBeVisible();
      await visitExpiry(page, id, (where) => expectNothingEscapes(page, where));
    });
  }
});

const BENEDIKT = 'Benedikt Mustermann';
/** 20 Zeichen ohne Leerzeichen, so lang wie ein Anzeigename sein darf. */
const ONE_WORD = 'Maximilianmustermann';
/** Die Stufen aus dem Issue: normale Textgröße des iPhones, eine darüber, dann bis zur größten. */
const TEXT_SIZES = ['17px', '19px', '28px', '33px', '40px', '47px', '53px'];

const setTextSize = (page: Page, size: string) => page.evaluate((value) => (document.documentElement.style.fontSize = value), size);

/** Der Eintrag einer Person in einer der Namenslisten. */
const listEntry = (page: Page, list: 'Mitspieler' | 'Entfernt' | 'Rangliste', name: string) =>
  page.getByRole('list', { name: list, exact: true }).getByRole('listitem').filter({ hasText: name });

/** Ein Spiel von Tom mit Anna, „Maximilianmustermann“ und dem entfernten Benedikt (#85). */
async function gameWithRemovedPlayer(tomId: string, annaId: string) {
  const gameId = await createGameFor(tomId, { title: 'Namenslisten', size: 3, shuffle_per_player: false });
  await addTasks(gameId, fullBoard(3));
  await addPlayer(gameId, annaId);
  await addPlayer(gameId, await createAccount(uniqueEmail('max'), ONE_WORD));
  const { error } = await adminClient()
    .from('removed_players')
    .insert({ game_id: gameId, user_id: await createAccount(uniqueEmail('benedikt'), BENEDIKT) });
  if (error) throw error;
  return gameId;
}

async function openNameLists(page: Page) {
  await page.reload();
  await page.getByRole('listitem').filter({ hasText: 'Namenslisten' }).getByRole('button').click();
  await expect(page.getByRole('heading', { name: 'Namenslisten', exact: true })).toBeVisible();
}

/**
 * Was an den Namen nicht lesbar ist: ragt aus der Zeile, steht als Säule aus einzelnen Buchstaben da (unter fünf Zeichen je
 * Zeile) oder ist getrennt, obwohl das Wort in eine eigene Zeile passte. Nur das eine sehr lange Wort darf auch dann
 * getrennt sein (Festlegung im Issue #85).
 */
function nameProblems(page: Page) {
  return page.evaluate(
    (longWord) =>
      [...document.querySelectorAll<HTMLElement>('.player-list .player-name, .ranking .player-name')]
        .filter((name) => name.checkVisibility())
        .flatMap((name) => {
          const row = (name.closest('.ranking-player') ?? name.closest('li')!).getBoundingClientRect();
          return [...name.textContent!.matchAll(/\S+/g)].flatMap((word) => {
            // Je Zeile die Zeichen und ihre Breite; ein neuer Zeilenanfang zeigt sich an der Höhe.
            const lines: { text: string; top: number; width: number }[] = [];
            let outside = false;
            for (let index = 0; index < word[0].length; index += 1) {
              const range = document.createRange();
              range.setStart(name.firstChild!, word.index + index);
              range.setEnd(name.firstChild!, word.index + index + 1);
              const box = range.getBoundingClientRect();
              if (box.left < row.left - 1 || box.right > row.right + 1) outside = true;
              const line = lines.at(-1);
              if (line && Math.abs(line.top - box.top) < 2) {
                line.text += word[0][index];
                line.width += box.width;
              } else lines.push({ text: word[0][index]!, top: box.top, width: box.width });
            }
            const width = lines.reduce((sum, line) => sum + line.width, 0);
            const column = lines.slice(0, -1).some((line) => line.text.length < 5);
            const needless = lines.length > 1 && width <= row.width && word[0] !== longWord;
            const shown = lines.map((line) => line.text).join('|');
            return [outside && `${shown}: ragt hinaus`, column && `${shown}: Säule`, needless && `${shown}: unnötig getrennt`].filter(Boolean);
          });
        }),
    ONE_WORD,
  );
}

/** Steht der Knopf neben dem Namen (gleiche Höhe) oder darunter? */
async function buttonPlace(entry: ReturnType<typeof listEntry>) {
  const name = (await entry.locator('.player-name').boundingBox())!;
  const button = (await entry.getByRole('button').boundingBox())!;
  if (button.y >= name.y + name.height) return 'darunter';
  return button.x >= name.x + name.width ? 'daneben' : 'überlappt';
}

test.describe('Namenslisten bei großer Schrift (#85)', () => {
  test('S130 normale Schrift: Name und Knopf stehen nebeneinander', async ({ page }) => {
    const tomId = await signIn(page, 'Tom');
    await expect(page.getByRole('heading', { name: 'Hallo Tom', exact: true })).toBeVisible();
    await gameWithRemovedPlayer(tomId, await createAccount(uniqueEmail('anna'), 'Anna'));
    await openNameLists(page);
    await openSettings(page);
    await setTextSize(page, '17px');
    expect(await buttonPlace(listEntry(page, 'Mitspieler', 'Anna'))).toBe('daneben');
    expect(await buttonPlace(listEntry(page, 'Entfernt', BENEDIKT))).toBe('daneben');
  });

  test('S131 große Schrift: „Entfernen“ steht unter „Benedikt Mustermann“, beides ganz lesbar', async ({ page }) => {
    const tomId = await signIn(page, 'Tom');
    await expect(page.getByRole('heading', { name: 'Hallo Tom', exact: true })).toBeVisible();
    const gameId = await createGameFor(tomId, { title: 'Namenslisten' });
    await addPlayer(gameId, await createAccount(uniqueEmail('benedikt'), BENEDIKT));
    await openNameLists(page);
    await openSettings(page);
    for (const size of ['28px', '33px', '53px']) {
      await setTextSize(page, size);
      expect(await buttonPlace(listEntry(page, 'Mitspieler', BENEDIKT)), size).toBe('darunter');
      expect(await nameProblems(page), size).toEqual([]);
    }
    await expectNothingEscapes(page, 'Mitspieler', ['28px', '33px', '53px']);
  });

  test('V82 große Schrift: Anna sieht die Namen, aber keinen der Knöpfe', async ({ page }) => {
    const annaId = await signIn(page, 'Anna');
    await expect(page.getByRole('heading', { name: 'Hallo Anna', exact: true })).toBeVisible();
    await gameWithRemovedPlayer(await createAccount(uniqueEmail('tom'), 'Tom'), annaId);
    await openNameLists(page);
    await setTextSize(page, '53px');
    await expect(listEntry(page, 'Mitspieler', ONE_WORD)).toBeVisible();
    await expect(page.getByText(BENEDIKT)).toHaveCount(0);
    for (const name of [/entfernen/i, /wieder zulassen/i]) await expect(page.getByRole('button', { name })).toHaveCount(0);
    await openSettings(page);
    for (const name of [/entfernen/i, /wieder zulassen/i]) await expect(page.getByRole('button', { name })).toHaveCount(0);
  });

  for (const width of [320, 375, 390]) {
    test(`G129 und G130 ${width} Punkte breit: nichts ragt hinaus, alle Namen bleiben lesbar`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      const tomId = await signIn(page, 'Tom');
      await expect(page.getByRole('heading', { name: 'Hallo Tom', exact: true })).toBeVisible();
      const gameId = await gameWithRemovedPlayer(tomId, await createAccount(uniqueEmail('benedikt'), BENEDIKT));
      const check = async (where: string) => {
        await expectNothingEscapes(page, where, TEXT_SIZES);
        for (const size of TEXT_SIZES) {
          await setTextSize(page, size);
          expect(await nameProblems(page), `${where}, ${size}`).toEqual([]);
        }
        await setTextSize(page, '');
      };
      await openNameLists(page);
      await expect(listEntry(page, 'Mitspieler', ONE_WORD)).toBeVisible();
      await check('Mitspieler vor dem Start');
      await openSettings(page);
      await expect(listEntry(page, 'Entfernt', BENEDIKT)).toBeVisible();
      await check('Einstellungen vor dem Start');
      await startGame(gameId);
      await openNameLists(page);
      await openTab(page, 'Rangliste');
      await expect(listEntry(page, 'Rangliste', ONE_WORD)).toBeVisible();
      await check('Rangliste');
      await openSettings(page);
      await expect(listEntry(page, 'Entfernt', BENEDIKT)).toBeVisible();
      await check('Einstellungen im laufenden Spiel');
    });
  }
});

/**
 * Was jemand sieht, bevor das Spiel losgeht (Issue #88, F6): die Einladung ohne Anmeldung, angemeldet mit Meldung, offen und
 * mit der Frage zum gleichen Namen, danach „… bereitet das Brett noch vor.“. Titel und Name sind so lang wie erlaubt.
 */
async function visitInvitation(page: Page, check: (where: string) => Promise<void>) {
  const title = 'Skiurlaub am Arlberg mit einem recht langen Titel zum Prüfen';
  const gameId = await createGameFor(await createAccount(uniqueEmail('lang'), ONE_WORD), { title, ends_on: '2099-03-12' });
  const { data, error } = await adminClient().from('game_invites').select('code').eq('game_id', gameId).single();
  if (error) throw error;
  const invitation = `/einladung/${(data as { code: string }).code}`;
  await page.goto(invitation);
  await expect(page.getByText('Du wurdest zu einem Bingo eingeladen.')).toBeVisible();
  await check('Einladung ohne Anmeldung');
  // Die App merkt sich die Einladung; für die normale Anmeldung muss sie vergessen sein.
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await signIn(page, ONE_WORD);
  await expect(page.getByRole('heading', { name: `Hallo ${ONE_WORD}`, exact: true })).toBeVisible();
  await page.goto('/einladung/ZZZZZZ');
  await expect(page.getByRole('alert')).toBeVisible();
  await check('Einladung mit Meldung');
  await page.goto(invitation);
  await expect(page.getByRole('button', { name: 'Beitreten' })).toBeVisible();
  await check('Einladung');
  // Der Hinweis auf den gleichen Namen kommt nur, wenn ihn schon ein anderer Mitspieler trägt; hier ist es der Ersteller.
  await page.getByRole('button', { name: 'Beitreten' }).click();
  await expect(page.getByRole('button', { name: 'So lassen' })).toBeVisible();
  await check('Einladung bei gleichem Namen');
  await page.getByRole('button', { name: 'So lassen' }).click();
  await expect(page.getByText(`${ONE_WORD} bereitet das Brett noch vor.`)).toBeVisible();
  await check('Brett in Vorbereitung');
}

test.describe('Einladung und Brett in Vorbereitung (#88)', () => {
  for (const colorScheme of ['light', 'dark'] as const) {
    test.describe(colorScheme === 'light' ? 'hell' : 'dunkel', () => {
      test.use({ colorScheme });

      test('V1 kein Text unter der Mindest-Lesbarkeit', async ({ page }) => {
        await visitInvitation(page, async (where) => expect(await contrastProblems(page), where).toEqual([]));
      });
    });
  }

  for (const viewport of [{ width: 390, height: 844 }, devices['iPhone SE'].viewport]) {
    test(`G2 große Schrift bricht nicht aus, ${viewport.width} Punkte breit`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await visitInvitation(page, (where) => expectNothingEscapes(page, where));
    });
  }
});

/** Steht „Nötig sind … Aufgaben.“ neben der kleinen Brettvorschau oder darunter? */
async function sentencePlace(page: Page) {
  const board = (await page.getByTestId('brett').boundingBox())!;
  const sentence = (await page.getByText(/^Nötig sind/).boundingBox())!;
  if (sentence.y >= board.y + board.height) return 'darunter';
  return sentence.x >= board.x + board.width ? 'daneben' : 'überlappt';
}

/**
 * Wörter des Satzes, die aus der Karte ragen oder getrennt sind, obwohl sie in eine eigene Zeile unter der Vorschau passten.
 * Bei der größten Schrift ist „Aufgaben.“ auf dem iPhone SE breiter als die Karte; dort darf es „Aufga-ben.“ heißen.
 */
function unreadableWords(page: Page) {
  return page.getByText(/^Nötig sind/).evaluate((sentence) => {
    const row = sentence.parentElement!.getBoundingClientRect();
    // React legt „Nötig sind “, die Zahl und „ Aufgaben.“ als eigene Textstücke an.
    return [...sentence.childNodes].flatMap((node) =>
      [...node.textContent!.matchAll(/\S+/g)]
        .filter((word) => {
          const range = document.createRange();
          range.setStart(node, word.index);
          range.setEnd(node, word.index + word[0].length);
          const boxes = [...range.getClientRects()];
          const lines = new Set(boxes.map((box) => Math.round(box.top)));
          const width = boxes.reduce((sum, box) => sum + box.width, 0);
          return (lines.size > 1 && width <= row.width) || boxes.some((box) => box.left < row.left - 1 || box.right > row.right + 1);
        })
        .map((word) => word[0]),
    );
  });
}

/** Angemeldet als Tom, „Neues Spiel“ offen. */
async function openNewGame(page: Page) {
  await signIn(page, 'Tom');
  await page.getByRole('button', { name: 'Neues Spiel' }).click();
  await expect(page.getByText('Nötig sind 25 Aufgaben.')).toBeVisible();
}

test.describe('„Neues Spiel“ bei großer Schrift (#84)', () => {
  for (const width of [320, 375, 390]) {
    test(`S132 normale Schrift, ${width} Punkte breit: Vorschau und Satz stehen nebeneinander`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await openNewGame(page);
      for (const size of ['16px', '17px']) {
        await setTextSize(page, size);
        expect(await sentencePlace(page), size).toBe('daneben');
        expect(await unreadableWords(page), size).toEqual([]);
      }
    });

    test(`S133, G131 und G132 große Schrift, ${width} Punkte breit: Satz ganz lesbar, nichts ragt hinaus`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await openNewGame(page);
      for (const [boardSize, sentence] of [['5', 'Nötig sind 25 Aufgaben.'], ['7', 'Nötig sind 49 Aufgaben.']] as const) {
        await page.getByLabel('Größe').selectOption(boardSize);
        await expect(page.getByText(sentence)).toBeVisible();
        await expectNothingEscapes(page, sentence, TEXT_SIZES);
        for (const size of TEXT_SIZES) {
          await setTextSize(page, size);
          expect(await unreadableWords(page), `${sentence}, ${size}`).toEqual([]);
        }
        for (const size of ['40px', '53px']) {
          await setTextSize(page, size);
          expect(await sentencePlace(page), `${sentence}, ${size}`).toBe('darunter');
        }
        await setTextSize(page, '');
      }
    });
  }
});
