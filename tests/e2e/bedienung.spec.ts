// Bedienung mit VoiceOver, Handschuhen und großer Schrift (Issue #87, Szenarien S189–S194, G206–G208), in iPhone-Größe mit
// WebKit gegen die lokale Supabase. Dass auf allen Seiten jede Fläche groß genug ist, prüft zusätzlich knoepfe.spec.ts.
// Tom (Ersteller), Ben (Mitspieler), alle Adressen und Aufgaben sind erfunden.
import { expect, test, type Page } from '@playwright/test';
import { signIn } from '../support/iphone';
import {
  addPlayer,
  addTasks,
  adminClient,
  createAccount,
  createGameFor,
  fullBoard,
  startGame,
  uniqueEmail,
  type TaskRow,
} from '../support/local-supabase';
import { openProfile } from '../support/profile';
import { openSettings } from '../support/settings';
import { openTab } from '../support/tabs';
import { tapProblems } from '../support/tap-targets';

const LONG = 'Einmal mit dem allerletzten Sessellift ganz nach oben fahren und dort ein Gipfelfoto machen, mit Brille';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const dialog = (page: Page) => page.getByRole('dialog');
const board = (page: Page) => page.getByTestId('brett').filter({ visible: true });
const cell = (page: Page, number: number) => board(page).getByRole('button', { name: new RegExp(`^Feld ${number}:`) });
const title = (page: Page) => page.getByRole('heading', { level: 1, name: 'Skiurlaub 2027', exact: true });
const returnToApp = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
const setTextSize = (page: Page, size: string) => page.evaluate((value) => (document.documentElement.style.fontSize = value), size);

type Setup = { me: 'Tom' | 'Ben'; size?: number; tasks?: TaskRow[]; started?: boolean; fields?: Record<string, unknown> };

/** Ein Spiel von Tom mit Ben; angemeldet ist `me`, und das Spiel ist offen. */
async function openGame(page: Page, { me, size = 5, tasks = fullBoard(size), started = true, fields = {} }: Setup) {
  const people = { Tom: uniqueEmail('tom'), Ben: uniqueEmail('ben') };
  const tom = await createAccount(people.Tom, 'Tom');
  const ben = await createAccount(people.Ben, 'Ben');
  const gameId = await createGameFor(tom, { size, shuffle_per_player: false, tasks_visible_before_start: true, ...fields });
  await addTasks(gameId, tasks);
  await addPlayer(gameId, ben);
  if (started) await startGame(gameId);
  await page.goto('/');
  await signIn(page, people[me], me);
  await page.getByRole('button', { name: /^Skiurlaub 2027/ }).click();
  await expect(board(page)).toBeVisible();
  return { gameId, tom, ben };
}

test.describe('D4 der Fokus kommt zurück', () => {
  test('S189 Ben schließt die Karte von Feld 12, mit Knopf oder Escape: Der Fokus steht wieder auf Feld 12', async ({ page }) => {
    await openGame(page, { me: 'Ben' });
    await cell(page, 12).click();
    await button(page, 'Schließen').click();
    await expect(cell(page, 12)).toBeFocused();
    await cell(page, 13).click();
    await page.keyboard.press('Escape');
    await expect(cell(page, 13)).toBeFocused();
    // Auch wenn die Karte zugeht, weil das Feld erledigt ist.
    await cell(page, 14).click();
    await button(page, 'Erledigt').click();
    await expect(cell(page, 14)).toHaveAccessibleName(/erledigt/);
    await expect(cell(page, 14)).toBeFocused();
  });

  test('S189 Ben liest vor dem Start ein Feld: Danach steht der Fokus wieder darauf', async ({ page }) => {
    await openGame(page, { me: 'Ben', started: false });
    await cell(page, 3).click();
    await button(page, 'Schließen').click();
    await expect(cell(page, 3)).toBeFocused();
  });

  test('S189 Tom beim Füllen: nach „Abbrechen“, „Speichern“, „Speichern und weiter“ und „Feld leeren“', async ({ page }) => {
    await openGame(page, { me: 'Tom', started: false });
    await cell(page, 7).click();
    await button(page, 'Abbrechen').click();
    await expect(cell(page, 7)).toBeFocused();
    await cell(page, 8).click();
    await dialog(page).getByLabel('Aufgabe').fill('Glühwein getrunken');
    await button(page, 'Speichern').click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(cell(page, 8)).toBeFocused();
    await cell(page, 9).click();
    await dialog(page).getByLabel('Aufgabe').fill('Als Erster am Lift');
    await button(page, 'Speichern und weiter').click();
    await expect(dialog(page).getByRole('heading', { name: 'Feld 10' })).toBeVisible();
    await button(page, 'Abbrechen').click();
    await expect(cell(page, 10)).toBeFocused();
    await cell(page, 11).click();
    await button(page, 'Feld leeren').click();
    await expect(cell(page, 11)).toHaveAccessibleName(/leer/);
    await expect(cell(page, 11)).toBeFocused();
  });

  test('G206 das Brett ist inzwischen kleiner: Der Fokus steht auf dem Brett', async ({ page }) => {
    const { gameId } = await openGame(page, { me: 'Ben', started: false });
    await cell(page, 25).click();
    const { error } = await adminClient().from('games').update({ size: 3 }).eq('id', gameId);
    expect(error).toBeNull();
    await returnToApp(page);
    await expect(page.locator('[data-cell]')).toHaveCount(9);
    await button(page, 'Schließen').click();
    await expect(board(page)).toBeFocused();
  });

  test('G206 Tom blendet die Aufgaben aus, während Ben eine liest: Der Fokus steht auf der Überschrift (Prüfung, Befund 1)', async ({ page }) => {
    const { gameId } = await openGame(page, { me: 'Ben', started: false });
    await cell(page, 3).click();
    const showTasks = async (on: boolean) => {
      const { error } = await adminClient().from('games').update({ tasks_visible_before_start: on }).eq('id', gameId);
      expect(error).toBeNull();
      await returnToApp(page);
    };
    await showTasks(false);
    await expect(page.getByText('Tom bereitet das Brett noch vor.')).toBeVisible();
    await expect(title(page)).toBeFocused();
    // Blendet er sie wieder ein, geht die Karte nicht von selbst auf.
    await showTasks(true);
    await expect(board(page)).toBeVisible();
    await expect(dialog(page)).toHaveCount(0);
  });

  test('G206 das Spiel ist inzwischen vorbei: Der Fokus steht auf der Überschrift, nie im Nichts', async ({ page }) => {
    const { gameId } = await openGame(page, { me: 'Ben' });
    await cell(page, 12).click();
    const { error } = await adminClient().from('games').update({ ended_at: new Date().toISOString() }).eq('id', gameId);
    expect(error).toBeNull();
    await returnToApp(page);
    // Solange die Karte offen ist, wechselt die Seite nicht; die Antwort braucht einen Augenblick.
    await page.waitForLoadState('networkidle');
    await button(page, 'Schließen').click();
    await expect(page.getByText(/^Spiel beendet\./)).toBeVisible();
    await expect(title(page)).toBeFocused();
  });
});

test.describe('D5 und D8 beim Tippen', () => {
  test('S192 Tom tippt eine Aufgabe, die es schon gibt: „Steht schon auf Feld 7.“ wird einmal vorgelesen', async ({ page }) => {
    const tasks = fullBoard(5).map((task, index) => (index === 6 ? { ...task, text: 'Glühwein' } : task));
    await openGame(page, { me: 'Tom', started: false, tasks: tasks.slice(0, 20) });
    await cell(page, 21).click();
    // Die Fläche zum Vorlesen muss schon da sein, bevor etwas darin erscheint; sonst bleibt VoiceOver stumm.
    const spoken = dialog(page).getByRole('status');
    await expect(spoken).toBeAttached();
    await expect(spoken).toHaveText('');
    await spoken.evaluate((region) => {
      const seen: string[] = [];
      Object.assign(window, { seen });
      new MutationObserver((changes) => {
        for (const change of changes) for (const node of change.addedNodes) seen.push(node.textContent!);
      }).observe(region, { childList: true, subtree: true, characterData: true });
    });
    const text = dialog(page).getByLabel('Aufgabe');
    // Wie am Handy Zeichen für Zeichen; das Leerzeichen am Ende ändert am Hinweis nichts.
    await text.pressSequentially('Glühwein ');
    await expect(spoken).toHaveText('Steht schon auf Feld 7.');
    expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual(['Steht schon auf Feld 7.']);
    await text.pressSequentially('mit Schuss');
    await expect(spoken).toHaveText('');
    await expect(text).toBeFocused();
    await expect(text).toHaveValue('Glühwein mit Schuss');
  });

  test('S194 Name und Stichwort: keine Autokorrektur, keine Rechtschreibprüfung, Großschreibung am Anfang bleibt', async ({ page }) => {
    const expectPlain = async (field: ReturnType<Page['getByLabel']>, capitals: string) => {
      await expect(field).toHaveAttribute('autocorrect', 'off');
      await expect(field).toHaveAttribute('spellcheck', 'false');
      await expect(field).toHaveAttribute('autocapitalize', capitals);
    };
    await openGame(page, { me: 'Tom', started: false, size: 7 });
    await cell(page, 1).click();
    await expectPlain(dialog(page).getByLabel('Stichwort'), 'sentences');
    await button(page, 'Abbrechen').click();
    await button(page, 'Zurück').click();
    await openProfile(page);
    await button(page, 'Name ändern').click();
    const name = page.getByLabel('Wie sollen dich die anderen nennen?');
    await expectPlain(name, 'words');
    await name.fill('');
    await name.pressSequentially('Benedikt');
    await expect(name).toHaveValue('Benedikt');
  });
});

/** Alle sichtbaren Überschriften, wie VoiceOver sie nacheinander anspringt. */
const headings = (page: Page) => page.getByRole('heading').filter({ visible: true }).allTextContents();

test.describe('D6 Überschriften', () => {
  test('S190 Ben springt vor dem Start vom Brett zu „Mitspieler“; auch Startseite, Profil und Einstellungen haben Überschriften', async ({ page }) => {
    await openGame(page, { me: 'Ben', started: false });
    expect(await headings(page)).toEqual(['Skiurlaub 2027', 'Brett', 'Mitspieler']);
    await button(page, 'Zurück').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Hallo Ben' })).toBeVisible();
    expect(await headings(page)).toEqual(['Hallo Ben', 'Meine Spiele']);
    await openProfile(page);
    expect(await headings(page)).toEqual(['Profil', 'Dein Name', 'Auf den Home-Bildschirm']);
  });

  test('S190 Toms Einstellungen und „Nicht mehr auf dem Brett“', async ({ page }) => {
    await openGame(page, { me: 'Tom', started: false, size: 3, tasks: [...fullBoard(3), { row_index: null, column_index: null, text: 'Übrig' }] });
    expect(await headings(page)).toEqual(['Skiurlaub 2027', 'Mitspieler einladen', 'Brett', 'Nicht mehr auf dem Brett', 'Mitspieler']);
    await openSettings(page);
    expect(await headings(page)).toEqual(['Einstellungen', 'Mitspieler einladen', 'Mitspieler', 'Spiel', 'Meine Mitteilungen']);
  });

  test('der Schritt „1 Anmelden“ bleibt Text, darüber steht schon eine Überschrift', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.eyebrow').filter({ hasText: 'Anmelden' })).toBeVisible();
    expect(await headings(page)).toEqual(['Pisten-Bingo']);
  });
});

test.describe('D7 Flächen zum Antippen', () => {
  test('S191, G208 „Zurück“, Namen in der Rangliste und Fußzeile sind mindestens 44 Punkte hoch und überlappen sich nicht', async ({ page }) => {
    const { gameId } = await openGame(page, { me: 'Ben' });
    for (const name of ['Anna', 'Maximilianmustermann', 'Anna Lena Mustermann']) {
      await addPlayer(gameId, await createAccount(uniqueEmail('anna'), name));
    }
    await page.reload();
    await page.getByRole('button', { name: /^Skiurlaub 2027/ }).click();
    await openTab(page, 'Rangliste');
    await expect(button(page, 'Maximilianmustermann')).toBeVisible();
    expect(await tapProblems(page)).toEqual([]);
    await button(page, 'Tom').click();
    await expect(page.getByRole('heading', { name: 'Brett von Tom' })).toBeVisible();
    expect(await tapProblems(page)).toEqual([]);
    for (const control of [button(page, 'Zurück'), page.getByRole('link', { name: 'Impressum' }), page.getByRole('link', { name: 'Datenschutz' })]) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(43.9);
    }
  });

  test('G207 große Schrift auf 320 Punkten: Nichts ist überdeckt oder aus dem Bild geschoben', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await openGame(page, { me: 'Tom' });
    await openTab(page, 'Rangliste');
    const expectTidy = async (where: string) => {
      for (const size of ['33px', '40px', '53px']) {
        await setTextSize(page, size);
        const problems = await page.evaluate(() => {
          const visible = [...document.querySelectorAll('main *, footer *')].filter((element) => element.checkVisibility());
          // Text, der auf einer Fläche zum Antippen liegt, zu der er nicht gehört.
          const targets = visible.filter((element) => element.matches('button, a, label.switch'));
          const texts = visible.filter((element) => [...element.childNodes].some((node) => node.nodeType === 3 && node.textContent!.trim()));
          const linesOf = (element: Element) => {
            const range = document.createRange();
            range.selectNodeContents(element);
            return [...range.getClientRects()];
          };
          const covered = targets.flatMap((target) => {
            const box = target.getBoundingClientRect();
            return texts
              .filter((text) => text.matches('h1, h2, p') && !target.contains(text) && !text.contains(target))
              .filter((text) => linesOf(text).some((line) => line.bottom > box.top + 2 && line.top < box.bottom - 2 && line.right > box.left + 2 && line.left < box.right - 2))
              .map((text) => `„${text.textContent}“ unter „${target.textContent}“`);
          });
          const width = document.documentElement.clientWidth;
          const outside = visible.filter((element) => element.getBoundingClientRect().right > width + 1).map((element) => `${element.tagName} ragt hinaus`);
          return [...covered, ...outside];
        });
        expect(problems, `${where}, ${size}`).toEqual([]);
      }
      await setTextSize(page, '');
    };
    await expectTidy('Rangliste');
    await openSettings(page);
    await expectTidy('Einstellungen');
  });
});

test.describe('D10 die ganze Aufgabe vorlesen', () => {
  const tasks = fullBoard(7).map((task, index) => ({
    ...task,
    ...(index === 0 ? { text: 'Mit der Gondel fahren', keyword: 'Gondel', proof_types: ['photo'] } : {}),
    ...(index === 1 ? { text: 'Noch ein Glühwein!', keyword: 'Glühwein', proof_types: ['photo', 'confirmation'] } : {}),
  }));

  test('S193 Ben hört auf einem 7×7-Brett die ganze Aufgabe und sieht das Stichwort, auch auf Toms Brett', async ({ page }) => {
    await openGame(page, { me: 'Ben', size: 7, tasks });
    const expectSpoken = async () => {
      await expect(cell(page, 1)).toHaveAccessibleName('Feld 1: Mit der Gondel fahren. Nachweis: Foto');
      await expect(cell(page, 2)).toHaveAccessibleName('Feld 2: Noch ein Glühwein! Nachweis: Foto oder Bestätigung');
      await expect(cell(page, 3)).toHaveAccessibleName('Feld 3: Aufgabe 3');
      await expect(cell(page, 1).locator('.cell-text')).toHaveText('Gondel');
    };
    await expectSpoken();
    await cell(page, 3).click();
    await button(page, 'Erledigt').click();
    await expect(cell(page, 3)).toHaveAccessibleName('Feld 3: Aufgabe 3, erledigt');
    await openTab(page, 'Rangliste');
    await button(page, 'Tom').click();
    await expect(page.getByRole('heading', { name: 'Brett von Tom' })).toBeVisible();
    await expectSpoken();
  });

  test('S193 ebenso vor dem Start; ein leeres Feld heißt „leer“', async ({ page }) => {
    await openGame(page, { me: 'Tom', size: 7, tasks: tasks.slice(0, 48), started: false });
    await expect(cell(page, 1)).toHaveAccessibleName('Feld 1: Mit der Gondel fahren. Nachweis: Foto');
    await expect(cell(page, 1).locator('.cell-text')).toHaveText('Gondel');
    await expect(cell(page, 49)).toHaveAccessibleName('Feld 49: leer');
  });
});

/** Künstliche Ränder wie bei einem iPhone mit Aussparung; die echten meldet nur ein echtes iPhone. */
const setNotch = (page: Page, { top = 0, bottom = 0, side = 0 }) =>
  page.evaluate(
    (edges) => {
      for (const [name, value] of Object.entries(edges)) document.documentElement.style.setProperty(`--safe-${name}`, `${value}px`);
    },
    { top, bottom, left: side, right: side },
  );

test.describe('N2 Uhrzeit und Aussparung', () => {
  const PORTRAIT = { viewport: { width: 390, height: 844 }, edges: { top: 59, bottom: 34, side: 0 } };
  const LANDSCAPE = { viewport: { width: 844, height: 390 }, edges: { top: 0, bottom: 21, side: 59 } };

  for (const [name, { viewport, edges }] of Object.entries({ hochkant: PORTRAIT, quer: LANDSCAPE })) {
    test(`kein Fenster und keine Karte liegt darunter, ${name}, auch nicht mit langer Aufgabe und großer Schrift`, async ({ page }) => {
      await openGame(page, { me: 'Tom', size: 3, tasks: fullBoard(3).map((task) => ({ ...task, text: LONG, proof_types: ['photo', 'video', 'confirmation'] })) });
      await page.setViewportSize(viewport);
      await setNotch(page, edges);
      const expectInside = async (where: string, selector: string) => {
        for (const size of ['17px', '53px']) {
          await setTextSize(page, size);
          const boxes = await page.locator(selector).filter({ visible: true }).evaluateAll((all) => all.map((one) => one.getBoundingClientRect().toJSON() as DOMRect));
          expect(boxes.length, where).toBeGreaterThan(0);
          for (const box of boxes) {
            expect(box.left, `${where}, ${size}`).toBeGreaterThanOrEqual(edges.side);
            expect(box.right, `${where}, ${size}`).toBeLessThanOrEqual(viewport.width - edges.side);
            if (!selector.startsWith('dialog')) continue;
            expect(box.top, `${where}, ${size}`).toBeGreaterThanOrEqual(edges.top);
            expect(box.bottom, `${where}, ${size}`).toBeLessThanOrEqual(viewport.height - edges.bottom);
          }
        }
        await setTextSize(page, '');
      };
      await cell(page, 1).click();
      await expectInside('Karte', 'dialog[open]');
      await button(page, 'Aufgabe korrigieren').click();
      await expectInside('Korrigieren', 'dialog[open]');
      await button(page, 'Abbrechen').click();
      await openTab(page, 'Rangliste');
      await expectInside('Rangliste', 'main .card');
      await openSettings(page);
      await expectInside('Einstellungen', 'main .card');
      await button(page, 'Spiel beenden').click();
      await expectInside('Rückfrage', 'dialog[open]');
      const top = await page.locator('.topbar-title').evaluate((element) => element.getBoundingClientRect().top + window.scrollY);
      expect(top).toBeGreaterThanOrEqual(edges.top);
    });
  }
});
