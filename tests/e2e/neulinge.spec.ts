// Für Neulinge und in der Sonne (Issue #186, Szenarien S185–S188, V114, G200–G204), in iPhone-Größe mit WebKit gegen die
// lokale Supabase. G199 steht in brett-schrift.spec.ts, G205 in tests/db/bingo.test.ts. Tom (Ersteller), Ben, Carla, alle
// Adressen und Aufgaben sind erfunden.
import { expect, test, type Page } from '@playwright/test';
import { signIn } from '../support/iphone';
import {
  addPlayer,
  addTasks,
  adminClient,
  createAccount,
  createGameFor,
  endGame,
  fullBoard,
  startGame,
  uniqueEmail,
  type TaskRow,
} from '../support/local-supabase';
import { openTab } from '../support/tabs';

const RULE = 'Hak ab, was du geschafft hast. Wer zuerst eine volle Reihe hat (waagerecht, senkrecht oder schräg), gewinnt.';
const SIGNS = 'Die Zeichen in den Feldern zeigen, was als Nachweis zählt: ';
const LONG = 'Einmal mit dem allerletzten Sessellift ganz nach oben fahren und dort ein Gipfelfoto machen, mit Brille';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const board = (page: Page) => page.getByTestId('brett').filter({ visible: true });
const cell = (page: Page, number: number) => board(page).getByRole('button', { name: new RegExp(`^Feld ${number}:`) });
const entry = (page: Page) => page.getByRole('button', { name: /^Skiurlaub 2027/ });
const rule = (page: Page) => page.getByText(RULE, { exact: true }).filter({ visible: true });
const signs = (page: Page) => page.getByText(SIGNS).filter({ visible: true });

/** Legt ein Spiel von Tom an, `gameId` mit Code; Ben spielt mit. */
async function tomsGame(tasks: TaskRow[], fields: Record<string, unknown> = {}) {
  const tom = await createAccount(uniqueEmail('tom'), 'Tom');
  const ben = await createAccount(uniqueEmail('ben'), 'Ben');
  const gameId = await createGameFor(tom, { size: 3, shuffle_per_player: false, ...fields });
  await addTasks(gameId, tasks);
  await addPlayer(gameId, ben);
  await startGame(gameId);
  const { data } = await adminClient().from('game_invites').select('code').eq('game_id', gameId).single();
  return { gameId, tom, ben, code: (data as { code: string }).code };
}

/** Aufgaben eines 3×3-Bretts; je Feldnummer der verlangte Nachweis, sonst keiner. */
const withProofs = (proofs: Record<number, string[]>, freeCell = false) =>
  fullBoard(3, { freeCell }).map((task) => ({ ...task, proof_types: proofs[task.row_index! * 3 + task.column_index! + 1] ?? ['none'] }));

async function signInCarla(page: Page) {
  const email = uniqueEmail('carla');
  const carla = await createAccount(email, 'Carla');
  await page.goto('/');
  await signIn(page, email, 'Carla');
  return carla;
}

/** Carla spielt bei Tom mit und hat das Spiel offen. */
async function carlaPlays(page: Page, tasks: TaskRow[], fields: Record<string, unknown> = {}) {
  const game = await tomsGame(tasks, fields);
  const carla = await signInCarla(page);
  await addPlayer(game.gameId, carla);
  await openGame(page);
  return { ...game, carla };
}

async function openGame(page: Page) {
  await page.reload();
  await entry(page).click();
  await expect(board(page)).toBeVisible();
}

/** Hakt für jemanden direkt in der Datenbank ab. */
async function checkFor(gameId: string, userId: string, number: number) {
  const now = new Date().toISOString();
  const { error } = await adminClient()
    .from('board_cells')
    .update({ checked_at: now, arrived_at: now })
    .match({ game_id: gameId, user_id: userId, row_index: Math.floor((number - 1) / 3), column_index: (number - 1) % 3 });
  if (error) throw error;
}

const fontSize = (page: Page, number: number) =>
  page.locator('[data-cell] .cell-text').nth(number - 1).evaluate((text) => parseFloat(getComputedStyle(text).fontSize));

test.describe('Schrift auf dem Brett', () => {
  for (const size of [3, 4, 5]) {
    test(`S185 ${size}×${size}: „Glühwein“ steht größer da als bisher, höchstens wie der übrige Text, eine lange Aufgabe unverändert`, async ({ page }) => {
      const tasks = fullBoard(size).map((task, index) => ({ ...task, text: index === 1 ? LONG : 'Glühwein' }));
      const { tom } = await carlaPlays(page, tasks, { size });
      expect(tom).toBeTruthy();
      // Ohne die Schrift des iPhones nimmt der Testbrowser auf GitHub eine viel breitere (DejaVu); darin hat „Glühwein“ beim
      // 5×5 wirklich keinen Platz. Arial ist etwa so breit wie die Schrift des iPhones.
      await page.addStyleTag({ content: '.cell-text { font-family: Arial, "Liberation Sans"; }' });
      await page.evaluate(() => (document.documentElement.style.fontSize = '17px'));
      const before = 17 * 0.7;
      // Die App misst nach, sobald sich die Größe ändert.
      await expect.poll(() => fontSize(page, 1)).toBeGreaterThan(before * 1.1);
      expect(await fontSize(page, 1)).toBeLessThanOrEqual(17.01);
      expect(await fontSize(page, 2)).toBeCloseTo(before, 1);
      // Auf Toms Brett bleibt alles, wie es war.
      await openTab(page, 'Rangliste');
      await button(page, 'Tom').click();
      await expect(page.getByRole('heading', { name: 'Brett von Tom' })).toBeVisible();
      const other = await board(page).locator('.cell-text').first().evaluate((text) => parseFloat(getComputedStyle(text).fontSize));
      expect(other).toBeCloseTo(before, 1);
    });
  }
});

test.describe('Spielregel', () => {
  test('S186 auf der Einladung stehen Spielregel und wozu der Code da ist', async ({ page }) => {
    const { code } = await tomsGame(fullBoard(3));
    await signInCarla(page);
    await page.goto(`/einladung/${code}`);
    await expect(rule(page)).toBeVisible();
    const line = (await page.getByText('Tom lädt dich zu ‚Skiurlaub 2027‘ ein · 3×3').boundingBox())!;
    const ruleBox = (await rule(page).boundingBox())!;
    const join = (await button(page, 'Beitreten').boundingBox())!;
    expect(ruleBox.y).toBeGreaterThanOrEqual(line.y + line.height);
    expect(join.y).toBeGreaterThanOrEqual(ruleBox.y + ruleBox.height);
    await expect(
      page.getByText(`Spielst du lieber vom Home-Bildschirm? Tippe dort auf ‚Spiel beitreten‘ und gib diesen Code ein: ${code}`, { exact: true }),
    ).toBeVisible();
  });

  test('V114 ohne Anmeldung zeigt die Einladung weder Titel noch Namen noch Spielregel', async ({ page }) => {
    const { code } = await tomsGame(fullBoard(3));
    await page.goto(`/einladung/${code}`);
    await expect(button(page, 'Anmelden')).toBeVisible();
    for (const text of ['Skiurlaub 2027', 'Tom', 'Wer zuerst eine volle Reihe hat', code]) await expect(page.getByText(text)).toHaveCount(0);
  });

  test('S187, G202 Carla tritt bei: Spielregel und Satz zu den Zeichen über dem Brett, bis zu ihrem ersten Haken', async ({ page }) => {
    const { code } = await tomsGame(withProofs({ 1: ['photo'], 2: ['video'], 3: ['confirmation'] }));
    await signInCarla(page);
    await page.goto(`/einladung/${code}`);
    await button(page, 'Beitreten').click();
    await expect(rule(page)).toBeVisible();
    await expect(signs(page)).toHaveText(`${SIGNS}Foto, Video oder Bestätigung.`);
    for (const text of [rule(page), signs(page)]) {
      const box = (await text.boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual((await board(page).boundingBox())!.y);
    }
    await cell(page, 5).click();
    await button(page, 'Erledigt').click();
    await expect(cell(page, 5)).toHaveAccessibleName(/erledigt/);
    for (const text of [rule(page), signs(page)]) await expect(text).toHaveCount(0);
    await openGame(page);
    await expect(cell(page, 5)).toHaveAccessibleName(/erledigt/);
    for (const text of [rule(page), signs(page)]) await expect(text).toHaveCount(0);
    // G202: Ist der einzige Haken wieder weg, hilft die Regel wieder.
    await cell(page, 5).click();
    await button(page, 'Doch nicht erledigt').click();
    await button(page, 'Zurücknehmen').click();
    await expect(rule(page)).toBeVisible();
  });

  test('G200 verlangt kein Feld einen Nachweis, fehlt der Satz zu den Zeichen', async ({ page }) => {
    await carlaPlays(page, fullBoard(3));
    await expect(rule(page)).toBeVisible();
    await expect(signs(page)).toHaveCount(0);
  });

  test('G200 kommt nur Foto vor, nennt der Satz nur Foto', async ({ page }) => {
    await carlaPlays(page, withProofs({ 1: ['photo'] }));
    await expect(signs(page)).toHaveText(`${SIGNS}Foto.`);
  });

  test('G201 wartet der erste Eintrag auf Netz, ist die Spielregel weg', async ({ page, context }) => {
    await carlaPlays(page, fullBoard(3));
    await expect(rule(page)).toBeVisible();
    await context.setOffline(true);
    await cell(page, 5).click();
    await button(page, 'Erledigt').click();
    await expect(cell(page, 5)).toHaveAccessibleName(/wartet auf Netz/);
    await expect(rule(page)).toHaveCount(0);
  });

  test('G201 wartet der erste Eintrag auf Bestätigung, ist die Spielregel weg', async ({ page }) => {
    await carlaPlays(page, withProofs({ 1: ['confirmation'] }));
    await expect(rule(page)).toBeVisible();
    await cell(page, 1).click();
    await button(page, 'Um Bestätigung bitten').click();
    await expect(cell(page, 1)).toHaveAccessibleName(/wartet auf Bestätigung/);
    await expect(rule(page)).toHaveCount(0);
  });

  test('auf einem fremden Brett und nach dem Spielende steht die Spielregel nicht', async ({ page }) => {
    const { gameId } = await carlaPlays(page, withProofs({ 1: ['photo'] }));
    await openTab(page, 'Rangliste');
    await button(page, 'Tom').click();
    await expect(page.getByRole('heading', { name: 'Brett von Tom' })).toBeVisible();
    await expect(rule(page)).toHaveCount(0);
    await endGame(gameId, 2);
    await openGame(page);
    await expect(rule(page)).toHaveCount(0);
    await expect(signs(page)).toHaveCount(0);
  });
});

test.describe('Ende ohne ein erledigtes Feld', () => {
  for (const freeCell of [false, true]) {
    test(`${freeCell ? 'G203 mit Freifeld' : 'S188'}: kein Sieger im Endstand und in „Meine Spiele“`, async ({ page }) => {
      const { gameId } = await carlaPlays(page, withProofs({}, freeCell), { free_cell: freeCell });
      await endGame(gameId, 2);
      await page.reload();
      await expect(entry(page)).toContainText('Beendet · 3×3');
      await expect(entry(page)).not.toContainText(/Sieger|Gewonnen/);
      await openGame(page);
      await expect(page.getByRole('heading', { name: 'Endstand' })).toBeVisible();
      await expect(page.getByText('Kein Bingo – niemand hat ein Feld erledigt.', { exact: true })).toBeVisible();
      await expect(page.getByText(/Sieger/)).toHaveCount(0);
    });
  }

  test('G204 nur Ben hat ein Feld: Er ist Sieger nach Punkten, auch mit Freifeld', async ({ page }) => {
    const { gameId, ben } = await carlaPlays(page, withProofs({}, true), { free_cell: true });
    await checkFor(gameId, ben, 1);
    await endGame(gameId, 2);
    await page.reload();
    await expect(entry(page)).toContainText('Beendet · Sieger nach Punkten: Ben');
    await openGame(page);
    await expect(page.getByText('Kein Bingo – Sieger nach Punkten: Ben')).toBeVisible();
  });
});
