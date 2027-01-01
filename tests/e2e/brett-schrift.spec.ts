// Schrift in den Feldern des Bretts (Issue #86, Szenarien S1–S5 und G1–G3), mit WebKit gegen die lokale Supabase.
// Alle Personen und Adressen sind erfunden.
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
  type TaskRow,
} from '../support/local-supabase';

// iPhone SE, kleines und normales iPhone; Grundschrift von der Voreinstellung des iPhones bis zur größten Stufe.
const WIDTHS = [320, 375, 390];
const BASE_SIZES = [17, 23, 28, 53];

const KAISERSCHMARRN = 'Einen Kaiserschmarrn auf der Hütte essen';
const TEXTS = [
  KAISERSCHMARRN,
  'Gondel',
  'Donaudampfschifffahrtsgesellschaftskapitänsmütze',
  'Einmal mit dem allerletzten Sessellift ganz nach oben fahren und dort ein Gipfelfoto machen, mit Brille',
  'Glühwein getrunken',
  'Jemandem Sonnencreme geliehen',
  'Äpfel jonglieren',
  // Safari bricht vor der ersten Trennstelle nicht um, auch wenn das Stück davor zu breit ist (unabhängige Prüfung, 1).
  // Fehlt dem Browser unter Linux das deutsche Trennwörterbuch, zeigt das nur der Lauf auf einem Mac.
  'Schwammkopf umarmen',
  'SCHWIMMBAD',
];
// Höchstens 12 Zeichen: breite Buchstaben, breite erste Silben, viele Trennstellen, Leerzeichen und Emojis.
const KEYWORDS = [
  'Gondel',
  'WWWWWWWWWWWW',
  'Kaiserschmar',
  'Glühwein',
  'Gipfelfoto12',
  'WWWWWWWW',
  'Sonnencreme',
  'Schnapsrunde',
  'Après-Ski',
  'Skischuh',
  'Schwünge',
  'Schwimmbad',
  'Germknödel',
  'SCHRUMPFKOPF',
  'WINTERWUNDER',
  'WWWWW WWWWW',
  'Wm Wmmmm',
  '🎿'.repeat(12),
];

function proofTypes(row: number, index: number) {
  if (row === 2) return ['confirmation'];
  return (index + row) % 3 === 2 ? ['none'] : ['photo', 'video', 'confirmation'];
}

const tasksFor = (size: number): TaskRow[] =>
  fullBoard(size).map((task, index) => ({
    ...task,
    text: TEXTS[index % TEXTS.length]!,
    keyword: size >= 6 ? KEYWORDS[index % KEYWORDS.length]! : null,
    // Drei Zeichen oder keins, beides in jeder Reihe; in der dritten nur „Bestätigung“, damit dort Felder warten können.
    proof_types: proofTypes(task.row_index!, index),
  }));

async function signIn(page: Page, email: string) {
  await page.goto('/');
  await page.getByLabel('Deine Mail-Adresse').fill(email);
  await page.getByRole('button', { name: 'Code schicken' }).click();
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(email)).code);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await expect(page.getByRole('heading', { name: 'Hallo Anna', exact: true })).toBeVisible();
}

/** Meldet Anna an und öffnet ihr Spiel vor dem Start, mit vollem Brett. */
async function openFilledBoard(page: Page, size: number, tasks = tasksFor(size)) {
  const email = uniqueEmail('anna');
  const userId = await createAccount(email, 'Anna');
  const gameId = await createGameFor(userId, { title: 'Brett', size, shuffle_per_player: false });
  await addTasks(gameId, tasks);
  await signIn(page, email);
  await openBoard(page);
  return { email, userId, gameId };
}

async function openBoard(page: Page) {
  await page.reload();
  await page.getByRole('button', { name: /^Brett/ }).click();
  await expect(page.getByTestId('brett')).toBeVisible();
}

/**
 * Startet das Spiel: die oberste Reihe voll (Haken, Zeichen und Rahmen), in der zweiten Haken ohne volle Reihe, in der
 * dritten zwei wartende Felder.
 */
async function play(page: Page, size: number, game: { email: string; userId: string; gameId: string }) {
  await addPlayer(game.gameId, await createAccount(uniqueEmail('ben'), 'Ben'));
  await startGame(game.gameId);
  const now = new Date().toISOString();
  const check = (row: number, columns: number) =>
    adminClient()
      .from('board_cells')
      .update({ checked_at: now, arrived_at: now })
      .eq('game_id', game.gameId)
      .eq('user_id', game.userId)
      .eq('row_index', row)
      .lt('column_index', columns);
  for (const { error } of [await check(0, size), await check(1, size - 1)]) if (error) throw error;
  const { data } = await adminClient()
    .from('tasks')
    .select('id')
    .eq('game_id', game.gameId)
    .eq('row_index', 2)
    .limit(2);
  const anna = await signedInClient(game.email);
  for (const task of data as { id: string }[]) {
    const { error } = await anna.rpc('request_confirmation', { task: task.id });
    if (error) throw error;
  }
  await openBoard(page);
  await expect(page.getByText('wartet', { exact: true })).toHaveCount(2);
  await expect(page.locator('[data-cell].bingo')).toHaveCount(size);
}

/**
 * Misst jedes Feld und nennt, was nicht stimmt: Text ragt aus dem Feld oder ist mitten in einer Zeile abgeschnitten,
 * Zeichen, Band oder Rahmen liegen auf dem Text. Das gewollte Kürzen mit „…“ ist kein Fehler, außer bei `whole`: Dann
 * muss der Text ganz dastehen.
 */
function textProblems(page: Page, whole: boolean) {
  return page.getByTestId('brett').evaluate((board, mustBeWhole) => {
    const problems: string[] = [];
    const inside = (inner: DOMRect, outer: DOMRect, frame: number) =>
      inner.left >= outer.left + frame - 0.5 &&
      inner.right <= outer.right - frame + 0.5 &&
      inner.top >= outer.top + frame - 0.5 &&
      inner.bottom <= outer.bottom - frame + 0.5;
    const overlap = (a: DOMRect, b: DOMRect) =>
      Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
    type Report = (when: boolean, what: string) => void;
    const checkText = (cell: Element, text: Element, report: Report) => {
      const [cellBox, textBox] = [cell.getBoundingClientRect(), text.getBoundingClientRect()];
      report(cell.scrollHeight > cell.clientHeight || cell.scrollWidth > cell.clientWidth, 'Inhalt größer als das Feld');
      const range = document.createRange();
      range.selectNodeContents(text);
      // Nur Zeilen, von denen etwas zu sehen ist; hinter dem „…“ rechnet Safari unsichtbar weiter.
      const lines = [...range.getClientRects()].filter((line) => line.top < textBox.bottom - 1);
      report(lines.some((line) => line.left < textBox.left - 1 || line.right > textBox.right + 1), 'Zeile am Rand abgeschnitten');
      // Der Rahmen einer vollen Reihe ist 3 Punkte breit. Rechts darf ein Trennstrich darauf stehen (er liegt davor und
      // bleibt sichtbar), weil Safari ihn beim Umbrechen nicht mitrechnet; der Text davor nicht.
      const inFrame = lines.some((line) => line.left < cellBox.left + 2.5) || textBox.top < cellBox.top + 2.5 || textBox.bottom > cellBox.bottom - 2.5;
      report(cell.classList.contains('bingo') && inFrame, 'Rahmen liegt auf dem Text');
      // Ganze Zeilen: Der Kasten ist ein Vielfaches der Zeilenhöhe hoch, sonst fehlt der letzten Zeile unten etwas.
      const lineCount = textBox.height / parseFloat(getComputedStyle(text).lineHeight);
      report(Math.abs(lineCount - Math.round(lineCount)) > 0.05, 'Zeile unten abgeschnitten');
      report(mustBeWhole && text.scrollHeight > text.clientHeight + 1, 'Stichwort nicht ganz zu lesen');
    };
    const checkSigns = (cell: Element, text: Element, report: Report) => {
      const signs = [...cell.querySelectorAll('.cell-check, .proof-icons, .cell-waiting')];
      for (const sign of signs) {
        const box = sign.getBoundingClientRect();
        report(overlap(box, text.getBoundingClientRect()), `${sign.className} liegt auf dem Text`);
        report(!inside(box, cell.getBoundingClientRect(), 0), `${sign.className} ragt aus dem Feld`);
        const others = signs.filter((other) => other !== sign);
        report(others.some((other) => overlap(box, other.getBoundingClientRect())), `${sign.className} überdeckt ein Zeichen`);
      }
    };
    [...board.querySelectorAll('[data-cell]')].forEach((cell, index) => {
      const text = cell.querySelector('.cell-text');
      if (!text) return;
      const report: Report = (when, what) => {
        if (when) problems.push(`Feld ${index + 1} „${text.textContent!.slice(0, 20)}“: ${what}`);
      };
      checkText(cell, text, report);
      checkSigns(cell, text, report);
    });
    return problems;
  }, whole);
}

/**
 * Alle Felder quadratisch und so groß wie vor #86; damit passt das Brett auch in die Breite. Die ganze Seite prüft
 * `gestaltung.spec.ts`.
 */
async function expectSquareCells(page: Page, size: number, width: number, where: string) {
  const boxes = await page.locator('[data-cell]').evaluateAll((cells) => cells.map((cell) => cell.getBoundingClientRect().toJSON() as DOMRect));
  // Seitenränder je 5 % der Breite, 3 Punkte zwischen den Feldern: die Maße vor #86.
  const expected = (width * 0.9 - 3 * (size - 1)) / size;
  for (const box of boxes) {
    expect(Math.abs(box.width - expected), where).toBeLessThan(0.5);
    expect(Math.abs(box.height - expected), where).toBeLessThan(0.5);
    expect(box.right, where).toBeLessThanOrEqual(width * 0.95 + 0.5);
  }
}

/**
 * G199 aus #186: Was bisher ganz dastand, steht auch in größerer Schrift ganz da, ohne Trennung mitten im Wort. Verglichen
 * wird mit demselben Feld ohne die größere Schrift (`data-grown`). Dazu, welche Felder überhaupt größer sind.
 */
function growthProblems(page: Page) {
  return page.getByTestId('brett').evaluate((board) => {
    const problems: string[] = [];
    let grown = 0;
    const isCut = (text: HTMLElement) => text.scrollHeight > text.clientHeight + 1;
    for (const text of board.querySelectorAll<HTMLElement>('.cell-text')) {
      const name = `„${text.textContent!.slice(0, 20)}“`;
      const size = parseFloat(getComputedStyle(text).fontSize);
      const [cut, attribute] = [isCut(text), text.getAttribute('data-grown')];
      if (size > parseFloat(getComputedStyle(document.documentElement).fontSize) + 0.01) problems.push(`${name} größer als der übrige Text`);
      if (attribute === null) continue;
      grown += 1;
      // Jedes Wort steht in einer Zeile; an einem Bindestrich darf es umbrechen.
      for (const word of text.textContent!.matchAll(/[^\s-]+/g)) {
        const range = document.createRange();
        range.setStart(text.firstChild!, word.index);
        range.setEnd(text.firstChild!, word.index + word[0].length);
        const lines = new Set([...range.getClientRects()].map((box) => Math.round(box.top)));
        if (lines.size > 1) problems.push(`${name} mitten im Wort umgebrochen`);
      }
      text.removeAttribute('data-grown');
      if (cut && !isCut(text)) problems.push(`${name} war vorher ganz zu lesen`);
      if (size < parseFloat(getComputedStyle(text).fontSize)) problems.push(`${name} kleiner als vorher`);
      text.setAttribute('data-grown', attribute);
    }
    return { problems, grown };
  });
}

const setBaseSize = (page: Page, size: number) =>
  page.evaluate((value) => (document.documentElement.style.fontSize = `${value}px`), size);

const fontSizeOf = (page: Page, cell: number) =>
  page.locator('[data-cell] .cell-text').nth(cell).evaluate((text) => parseFloat(getComputedStyle(text).fontSize));

/** Prüft das offene Brett in allen Breiten und Textgrößen und sammelt alles, was nicht stimmt. */
async function checkAllSizes(page: Page, size: number, state: string) {
  const problems: string[] = [];
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 844 });
    for (const base of BASE_SIZES) {
      await setBaseSize(page, base);
      // Zwei Bilder abwarten: Die App misst nach, sobald sich die Größe ändert.
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      const where = `${size}×${size} ${state}, ${width} Punkte, Grundschrift ${base}`;
      await expectSquareCells(page, size, width, where);
      problems.push(...(await textProblems(page, size >= 6)).map((problem) => `${where}: ${problem}`));
      const growth = await growthProblems(page);
      problems.push(...growth.problems.map((problem) => `${where}: ${problem}`));
      // Kurze Aufgaben gibt es auf jedem Brett bis 5×5; 6×6 und 7×7 bleiben, wie sie sind (#186).
      if (growth.grown > 0 !== size <= 5) problems.push(`${where}: ${growth.grown} Felder in größerer Schrift`);
    }
  }
  expect(problems).toEqual([]);
}

for (const size of [3, 4, 5, 6, 7]) {
  test(`S1–S3, G1, G2: ${size}×${size}, kein Text abgeschnitten oder verdeckt, vor dem Start und im Spiel`, async ({ page }) => {
    const game = await openFilledBoard(page, size);
    await checkAllSizes(page, size, 'vor dem Start');
    await play(page, size, game);
    await checkAllSizes(page, size, 'im Spiel');
  });
}

test('S4 größte Textgröße: Die Karte zeigt die ganze Aufgabe in voller Schrift', async ({ page }) => {
  await openFilledBoard(page, 5);
  await setBaseSize(page, 53);
  await page.getByRole('button', { name: /^Feld 1:/ }).click();
  const task = page.getByRole('dialog').getByLabel('Aufgabe');
  await expect(task).toHaveValue(KAISERSCHMARRN);
  expect(await task.evaluate((field) => parseFloat(getComputedStyle(field).fontSize))).toBeCloseTo(53 * 1.25, 0);
});

test('S5 3×3: Die Schrift im Feld wächst mit der Textgröße', async ({ page }) => {
  await openFilledBoard(page, 3);
  await setBaseSize(page, 17);
  const normal = await fontSizeOf(page, 1);
  await setBaseSize(page, 28);
  expect(await fontSizeOf(page, 1)).toBeGreaterThan(normal * 1.3);
});

for (const [size, before] of [[3, 0.7], [4, 0.7], [5, 0.7], [6, 0.6], [7, 0.6]] as const) {
  test(`normales iPhone, normale Textgröße, ${size}×${size}: kurze Aufgaben nicht kleiner als vor #86`, async ({ page }) => {
    await openFilledBoard(page, size, fullBoard(size).map((task) => ({ ...task, text: 'Gondel', keyword: 'Gondel' })));
    await setBaseSize(page, 17);
    expect(await fontSizeOf(page, 1)).toBeGreaterThanOrEqual(17 * before - 0.01);
  });
}

test('ändert sich die Textgröße bei offenem Brett, passt sich die Schrift in beide Richtungen an', async ({ page }) => {
  await openFilledBoard(page, 5, fullBoard(5).map((task) => ({ ...task, text: 'SCHWIMMBAD' })));
  await setBaseSize(page, 11);
  const small = await fontSizeOf(page, 1);
  // Seit #186 so groß, wie das Feld es erlaubt, höchstens wie der übrige Text.
  expect(small).toBeGreaterThanOrEqual(11 * 0.7 - 0.1);
  expect(small).toBeLessThanOrEqual(11.01);
  await setBaseSize(page, 53);
  await expect.poll(() => textProblems(page, true)).toEqual([]);
  await setBaseSize(page, 11);
  await expect.poll(() => fontSizeOf(page, 1)).toBeCloseTo(small, 1);
});

test('G3 Handy quer und iPad: Die Schrift wird höchstens so groß, wie die Textgröße es vorsieht', async ({ page }) => {
  await openFilledBoard(page, 3);
  await setBaseSize(page, 17);
  for (const viewport of [{ width: 844, height: 390 }, { width: 1024, height: 1366 }]) {
    await page.setViewportSize(viewport);
    // „Gondel“ steht seit #186 so groß da wie der übrige Text, größer nie.
    await expect.poll(() => fontSizeOf(page, 1)).toBeCloseTo(17, 1);
    expect(await textProblems(page, false)).toEqual([]);
  }
});
