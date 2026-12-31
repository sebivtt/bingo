// Startseite mit den Spielen zuerst und Profil (Issue #134, Szenarien S107–S110, V73, G99–G103), in iPhone-Größe mit
// WebKit gegen die lokale Supabase. Tom, Anna, Ben, alle Adressen und Aufgaben sind erfunden.
// Der mit `@chromium` markierte Test läuft zusätzlich mit Chromium in Android-Größe (Issue #90).
import { expect, test, type Page } from '@playwright/test';
import {
  addPlayer,
  addTasks,
  adminClient,
  createAccount,
  createGameFor,
  fullBoard,
  latestMail,
  signedInClient,
  startGame,
  uniqueEmail,
} from '../support/local-supabase';
import { closeProfile, openProfile, profileButton } from '../support/profile';
import { withoutSavedState } from '../support/saved-state';

const OFFLINE = 'Keine Verbindung. Versuch es gleich noch einmal.';
const EMPTY = 'Noch keine Spiele. Leg eins an oder lass dich einladen.';
const SE = { width: 320, height: 568 };

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true });
const entry = (page: Page) => page.getByRole('button', { name: /^Skiurlaub 2027/ });
const hello = (page: Page, name: string) => page.getByRole('heading', { level: 1, name: `Hallo ${name}`, exact: true });
const newBingos = (page: Page) => page.getByRole('region', { name: 'Neu seit deinem letzten Besuch' });

async function signIn(page: Page, email: string, name: string) {
  await page.goto('/');
  await page.getByLabel('Deine Mail-Adresse').fill(email);
  await button(page, 'Code schicken').click();
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(email)).code);
  await button(page, 'Anmelden').click();
  await expect(hello(page, name)).toBeVisible();
}

/** Laufendes 3×3-Spiel von Tom mit Anna; in der App ist Anna angemeldet. Aufgabe 1 verlangt eine Bestätigung. */
async function annaWithGame(page: Page, name = 'Anna') {
  const [tomEmail, annaEmail] = [uniqueEmail('tom'), uniqueEmail('anna')];
  const [tom, anna] = [await createAccount(tomEmail, 'Tom'), await createAccount(annaEmail, name)];
  const gameId = await createGameFor(tom, { size: 3, shuffle_per_player: false });
  const tasks = fullBoard(3);
  tasks[0] = { ...tasks[0]!, proof_types: ['confirmation'] };
  await addTasks(gameId, tasks);
  await addPlayer(gameId, anna);
  await startGame(gameId);
  await signIn(page, annaEmail, name);
  await expect(entry(page)).toBeVisible();
  return { gameId, tom, tomEmail, anna, annaEmail };
}

/** Meldet sich mit einem Konto ohne Spiele an. */
async function benWithoutGames(page: Page) {
  const email = uniqueEmail('ben');
  await createAccount(email, 'Ben');
  await signIn(page, email, 'Ben');
}

/** Tom hakt die unterste Reihe ab; ohne Umweg über die App, als wäre es gerade angekommen. */
async function tomGetsBingo(gameId: string, tom: string) {
  const { data } = await adminClient().from('tasks').select('id').eq('game_id', gameId).in('text', ['Aufgabe 7', 'Aufgabe 8', 'Aufgabe 9']);
  const now = new Date().toISOString();
  const { error } = await adminClient()
    .from('board_cells')
    .update({ checked_at: now, arrived_at: now })
    .eq('user_id', tom)
    .in('task_id', (data as { id: string }[]).map((row) => row.id));
  expect(error).toBeNull();
}

/** Tom bittet um Bestätigung von Aufgabe 1. */
async function tomAsks(gameId: string, tomEmail: string) {
  const { data } = await adminClient().from('tasks').select('id').eq('game_id', gameId).eq('text', 'Aufgabe 1').single();
  const { error } = await (await signedInClient(tomEmail)).rpc('request_confirmation', { task: (data as { id: string }).id });
  expect(error).toBeNull();
}

/** Prüft, dass die Elemente in dieser Reihenfolge untereinander stehen. */
async function expectBelowEachOther(elements: ReturnType<Page['locator']>[]) {
  const tops: number[] = [];
  for (const element of elements) {
    await expect(element).toBeVisible();
    tops.push((await element.boundingBox())!.y);
  }
  expect(tops).toEqual([...tops].sort((a, b) => a - b));
  expect(new Set(tops).size).toBe(tops.length);
}

test.describe('erlaubt', () => {
  test('S107 Anna sieht zuerst ihr Spiel, darunter „Neues Spiel“ und „Spiel beitreten“ @chromium', async ({ page }) => {
    await annaWithGame(page);
    await expectBelowEachOther([profileButton(page), page.getByText('Meine Spiele'), entry(page), button(page, 'Neues Spiel')]);
    await expectBelowEachOther([entry(page), button(page, 'Spiel beitreten'), page.getByRole('link', { name: 'Datenschutz' })]);
    // Was man selten braucht, steht nur noch im Profil.
    await expect(button(page, 'Name ändern')).toHaveCount(0);
    await expect(button(page, 'Abmelden')).toHaveCount(0);
    // Oben rechts, auf einer Höhe mit „Hallo Anna“.
    const [person, greeting] = [(await profileButton(page).boundingBox())!, (await hello(page, 'Anna').boundingBox())!];
    expect(person.x).toBeGreaterThan(page.viewportSize()!.width / 2);
    expect(person.y).toBeLessThan(greeting.y + greeting.height);
    await entry(page).click();
    await expect(page.getByTestId('brett')).toBeVisible();
    // Im Spiel steht dort das Zahnrad (#133).
    await expect(profileButton(page)).toHaveCount(0);
  });

  test('S108 Anna ändert ihren Namen im Profil und ist wieder dort; er steht im Profil und auf der Startseite', async ({ page }) => {
    await annaWithGame(page);
    await openProfile(page);
    await expect(page.getByText('Anna', { exact: true })).toBeVisible();
    await button(page, 'Name ändern').click();
    await page.getByRole('textbox').fill('Annika');
    await button(page, 'Speichern').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Profil' })).toBeVisible();
    await expect(page.getByText('Annika', { exact: true })).toBeVisible();
    // Auch „Abbrechen“ führt ins Profil, ohne etwas zu ändern.
    await button(page, 'Name ändern').click();
    await page.getByRole('textbox').fill('Verworfen');
    await button(page, 'Abbrechen').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Profil' })).toBeVisible();
    await expect(page.getByText('Annika', { exact: true })).toBeVisible();
    await closeProfile(page);
    await expect(hello(page, 'Annika')).toBeVisible();
  });

  test('S109 Anna meldet sich im Profil ab und sieht die Anmeldeseite', async ({ page }) => {
    await annaWithGame(page);
    await openProfile(page);
    await button(page, 'Abmelden').click();
    await expect(page.getByLabel('Deine Mail-Adresse')).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('Deine Mail-Adresse')).toBeVisible();
  });

  for (const viewport of [{ width: 390, height: 844 }, SE]) {
    test(`S110 Ben ohne Spiel sieht den Hinweis und beide Knöpfe ohne Scrollen, ${viewport.width} Punkte breit`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await benWithoutGames(page);
      await expect(page.getByText(EMPTY)).toBeInViewport({ ratio: 1 });
      await expect(button(page, 'Neues Spiel')).toBeInViewport({ ratio: 1 });
      await expect(button(page, 'Spiel beitreten')).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
    });
  }

  test('Anfragen und „Neu seit deinem letzten Besuch“ bleiben über den Spielen (OFF-02)', async ({ page }) => {
    const { gameId, tom, tomEmail } = await annaWithGame(page);
    await tomAsks(gameId, tomEmail);
    await tomGetsBingo(gameId, tom);
    await page.reload();
    await expectBelowEachOther([
      page.getByRole('region', { name: 'Bitte bestätigen' }),
      newBingos(page),
      page.getByText('Meine Spiele'),
      entry(page),
      button(page, 'Neues Spiel'),
    ]);
  });
});

test.describe('verboten', () => {
  test('V73 im Profil steht nur der eigene Name, keine Mail-Adresse', async ({ page }) => {
    // Die Schritte zum Home-Bildschirm (#135) zeigt es nur in Safari auf dem iPhone, nicht in der App selbst.
    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
    await annaWithGame(page);
    await openProfile(page);
    await expect(page.getByRole('main')).toHaveText(/^\s*Zurück\s*Profil\s*Dein Name\s*Anna\s*Name ändern\s*Abmelden\s*$/);
    expect(await page.locator('body').textContent()).not.toContain('@');
  });
});

test.describe('Grenzfälle', () => {
  test('G99 wartet noch etwas auf Netz, fragt „Abmelden“ im Profil nach', async ({ page, context }) => {
    await annaWithGame(page);
    await entry(page).click();
    await expect(page.getByTestId('brett')).toBeVisible();
    await context.setOffline(true);
    await expect(page.getByText(/^Ohne Netz · /).filter({ visible: true })).toBeVisible();
    await page.getByTestId('brett').getByRole('button', { name: /Aufgabe 5/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Erledigt', exact: true }).click();
    await expect(page.getByText('1 Eintrag wartet auf Netz').filter({ visible: true })).toBeVisible();
    await button(page, 'Zurück').click();
    await openProfile(page);
    await button(page, 'Abmelden').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Abmelden? 1 Eintrag wartet noch auf Netz und geht dann verloren.');
    await dialog.getByRole('button', { name: 'Abbrechen' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Profil' })).toBeVisible();
    await button(page, 'Abmelden').click();
    await dialog.getByRole('button', { name: 'Abmelden' }).click();
    await expect(page.getByLabel('Deine Mail-Adresse')).toBeVisible();
  });

  test('G101 ohne Netz öffnet sich das Profil; „Name ändern“ meldet beim Speichern die fehlende Verbindung', async ({ page, context }) => {
    await annaWithGame(page);
    await context.setOffline(true);
    await openProfile(page);
    await expect(page.getByText('Anna', { exact: true })).toBeVisible();
    await button(page, 'Name ändern').click();
    await page.getByRole('textbox').fill('Annika');
    await button(page, 'Speichern').click();
    await expect(page.getByRole('alert')).toHaveText(OFFLINE);
    await expect(page.getByRole('textbox')).toHaveValue('Annika');
    await button(page, 'Abbrechen').click();
    await expect(page.getByText('Anna', { exact: true })).toBeVisible();
  });

  test('G102 „Neu seit deinem letzten Besuch“ steht nach einem Blick ins Profil noch da', async ({ page }) => {
    const { gameId, tom } = await annaWithGame(page);
    await tomGetsBingo(gameId, tom);
    await page.reload();
    await expect(newBingos(page).getByRole('listitem')).toHaveText(['Tom hat ein Bingo · Skiurlaub 2027']);
    await openProfile(page);
    await closeProfile(page);
    await expect(newBingos(page).getByRole('listitem')).toHaveText(['Tom hat ein Bingo · Skiurlaub 2027']);
  });

  test('G103 iPhone SE, große Schrift, langer Name: Der Profilknopf ist ganz zu sehen, nichts ragt über den Rand', async ({ page }) => {
    await page.setViewportSize(SE);
    // 20 Zeichen, so lang wie erlaubt, und ohne Leerzeichen, damit nichts von selbst umbricht.
    await annaWithGame(page, 'Wintersportfreundin7');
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
        if (where !== 'Startseite') continue;
        await expect(profileButton(page)).toBeInViewport({ ratio: 1 });
        const box = (await profileButton(page).boundingBox())!;
        expect(box.width, size).toBeGreaterThanOrEqual(44);
        expect(box.height, size).toBeGreaterThanOrEqual(44);
      }
      await page.evaluate(() => (document.documentElement.style.fontSize = ''));
    };
    await check('Startseite');
    await openProfile(page);
    await check('Profil');
  });
});

test.describe('Grenzfall mit nachgestellter Antwort', () => {
  // Ohne Service Worker, weil Playwright Anfragen einer von ihm gesteuerten Seite nicht zuverlässig abfängt.
  test.use({ serviceWorkers: 'block' });

  test('G100 die Spiele laden noch oder das Laden scheitert: Knöpfe und Profil sind trotzdem da', async ({ page }) => {
    await benWithoutGames(page);
    let answer = () => {};
    const answered = new Promise<void>((resolve) => (answer = resolve));
    await withoutSavedState(page);
    await page.route(/\/rest\/v1\/games/, async (route) => {
      await answered;
      await route.fulfill({ status: 403, json: { code: '42501', message: 'permission denied for table games', details: null, hint: null } });
    });
    await page.reload();
    await expect(page.locator('main [aria-busy=true]')).toBeVisible();
    const everythingThere = async () => {
      for (const name of ['Neues Spiel', 'Spiel beitreten', 'Profil']) await expect(button(page, name)).toBeEnabled();
    };
    await everythingThere();
    answer();
    await expect(button(page, 'Nochmal versuchen')).toBeVisible();
    await everythingThere();
    await openProfile(page);
  });
});

test.describe('Befunde der unabhängigen Prüfung', () => {
  for (const name of ['Neues Spiel', 'Spiel beitreten']) {
    test(`M1 „${name}“ beginnt oben, auch wenn man dafür an vielen Spielen vorbeigerollt ist`, async ({ page }) => {
      await page.setViewportSize(SE);
      const { anna } = await annaWithGame(page);
      for (let number = 1; number <= 7; number += 1) await createGameFor(anna, { title: `Skitag ${number}` });
      await page.reload();
      await expect(page.getByRole('listitem').filter({ hasText: 'Skitag' })).toHaveCount(7);
      // Große Schrift, damit auch die kurze Seite „Spiel beitreten“ länger als der Bildschirm ist.
      await page.evaluate(() => (document.documentElement.style.fontSize = '34px'));
      await button(page, name).scrollIntoViewIfNeeded();
      expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
      await button(page, name).click();
      await expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible();
      await expect(button(page, 'Zurück')).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
    });
  }
});
