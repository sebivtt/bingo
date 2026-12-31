// „Abbrechen“ während des Speicherns: Eine späte Antwort lässt das offene Fenster in Ruhe (Issue #76, Szenarien S128,
// S129, V81, G127, G128), in iPhone-Größe mit WebKit gegen die lokale Supabase. Tom, alle Adressen und Aufgaben sind erfunden.
import { expect, test as base, type Page } from '@playwright/test';
import {
  addTasks,
  adminClient,
  createAccount,
  createGameFor,
  fullBoard,
  latestMail,
  startGame,
  uniqueEmail,
  type TaskRow,
} from '../support/local-supabase';
import { closeSettings, openSettings } from '../support/settings';

const OFFLINE = 'Keine Verbindung. Versuch es gleich noch einmal.';
const STARTED = 'Das Spiel ist schon gestartet.';

// Ohne Service Worker, weil Playwright Anfragen einer von ihm gesteuerten Seite nicht zuverlässig abfängt.
const test = base.extend({ serviceWorkers: 'block' });

/** Tom hat sein 3×3-Spiel offen, wenn nicht anders angegeben in Vorbereitung; liefert die Kennung des Spiels. */
async function openTomsGame(page: Page, tasks: TaskRow[], started = false): Promise<string> {
  const email = uniqueEmail('tom');
  const gameId = await createGameFor(await createAccount(email, 'Tom'), { size: 3, shuffle_per_player: false });
  await addTasks(gameId, tasks);
  if (started) await startGame(gameId);
  await page.goto('/');
  await page.getByLabel('Deine Mail-Adresse').fill(email);
  await page.getByRole('button', { name: 'Code schicken' }).click();
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(email)).code);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await page.getByRole('button', { name: /^Skiurlaub 2027/ }).click();
  await expect(cell(page, 1)).toBeVisible();
  return gameId;
}

const FULL = fullBoard(3, { keyword: false });
/** Wie `FULL`, aber Feld 2 und 3 sind leer. */
const GAPS = FULL.filter((_, index) => index !== 1 && index !== 2);

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const cell = (page: Page, number: number) => page.getByRole('button', { name: new RegExp(`^Feld ${number}:`) });
const dialog = (page: Page, number: number) => page.getByRole('dialog', { name: `Feld ${number}` });
const text = (page: Page) => page.getByRole('dialog').getByLabel('Aufgabe', { exact: true });
const boardAlert = (page: Page) => page.getByRole('alert').filter({ visible: true });

/**
 * Hält die Antwort auf die nächste Änderung an einer Aufgabe fest; gespeichert ist sie da schon. Mit `lost` reißt am
 * Ende die Verbindung ab, und nichts ist gespeichert. `release` gibt sie frei und wartet, bis die Seite sie verarbeitet hat.
 */
async function holdAnswer(page: Page, { lost = false } = {}) {
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  let arrived = () => {};
  const sent = new Promise<void>((resolve) => (arrived = resolve));
  let done = () => {};
  const answered = new Promise<void>((resolve) => (done = resolve));
  let first = true;
  await page.route(/\/rest\/v1\/tasks/, async (route) => {
    if (!first || route.request().method() === 'GET') return route.fallback();
    first = false;
    const response = lost ? null : await route.fetch();
    arrived();
    await held;
    await (response ? route.fulfill({ response }) : route.abort('connectionfailed'));
    done();
  });
  return {
    sent,
    release: async () => {
      answer();
      await answered;
      await page.waitForTimeout(500);
    },
  };
}

/** Tom schreibt eine Aufgabe in ein Feld und tippt auf diesen Knopf. */
async function fill(page: Page, number: number, task: string, tap = 'Speichern') {
  await cell(page, number).click();
  await text(page).fill(task);
  await button(page, tap).click();
}

/** Tom schließt Feld 2, öffnet ein anderes und schreibt dort, während die Antwort für Feld 2 noch aussteht. */
async function typeInOther(page: Page, number = 3) {
  await button(page, 'Abbrechen').click();
  await cell(page, number).click();
  await text(page).fill('Kopfstand mit Skiern');
}

async function expectOtherUntouched(page: Page, number = 3) {
  await expect(dialog(page, number)).toBeVisible();
  await expect(text(page)).toHaveValue('Kopfstand mit Skiern');
  await expect(page.getByRole('dialog').getByRole('alert')).toHaveCount(0);
}

/** Was auf einem Feld gespeichert ist. */
async function stored(gameId: string, row: number, column: number): Promise<string[]> {
  const { data, error } = await adminClient()
    .from('tasks')
    .select('text')
    .match({ game_id: gameId, row_index: row, column_index: column });
  if (error) throw error;
  return data.map((task) => (task as { text: string }).text);
}

test.describe('die Antwort für Feld 2 kommt, während ein anderes Feld offen ist: Das bleibt mit seinem Text stehen', () => {
  test('S128, V81 nach „Speichern“', async ({ page }) => {
    const gameId = await openTomsGame(page, GAPS);
    const answer = await holdAnswer(page);
    await fill(page, 2, 'Als Erster am Lift');
    await answer.sent;
    await typeInOther(page);
    await answer.release();
    await expectOtherUntouched(page);
    expect(await stored(gameId, 0, 2)).toEqual([]);

    await button(page, 'Speichern').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(cell(page, 2)).toContainText('Als Erster am Lift');
    await expect(cell(page, 3)).toContainText('Kopfstand mit Skiern');
    expect(await stored(gameId, 0, 1)).toEqual(['Als Erster am Lift']);
    expect(await stored(gameId, 0, 2)).toEqual(['Kopfstand mit Skiern']);
  });

  // Offen ist hier Feld 4: Zu Feld 3 spränge „Speichern und weiter“ ohnehin, der Fehler fiele nicht auf.
  test('S129, V81 nach „Speichern und weiter“, mit Feld 4', async ({ page }) => {
    const gameId = await openTomsGame(page, GAPS);
    const answer = await holdAnswer(page);
    await fill(page, 2, 'Als Erster am Lift', 'Speichern und weiter');
    await answer.sent;
    await typeInOther(page, 4);
    await answer.release();
    await expectOtherUntouched(page, 4);
    await button(page, 'Abbrechen').click();
    await expect(cell(page, 2)).toContainText('Als Erster am Lift');
    await expect(cell(page, 4)).toContainText('Aufgabe 4');
    expect(await stored(gameId, 0, 1)).toEqual(['Als Erster am Lift']);
    expect(await stored(gameId, 1, 0)).toEqual(['Aufgabe 4']);
  });

  test('S129, V81 nach „Feld leeren“', async ({ page }) => {
    const gameId = await openTomsGame(page, FULL);
    const answer = await holdAnswer(page);
    await cell(page, 2).click();
    await button(page, 'Feld leeren').click();
    await answer.sent;
    await typeInOther(page);
    await answer.release();
    await expectOtherUntouched(page);
    await button(page, 'Abbrechen').click();
    await expect(cell(page, 2)).toHaveAccessibleName(/leer/);
    await expect(cell(page, 3)).toContainText('Aufgabe 3');
    expect(await stored(gameId, 0, 1)).toEqual([]);
  });

  test('S128 kein Fenster offen: Es geht auch nach „Speichern und weiter“ keines auf', async ({ page }) => {
    await openTomsGame(page, GAPS);
    const answer = await holdAnswer(page);
    await fill(page, 2, 'Als Erster am Lift', 'Speichern und weiter');
    await answer.sent;
    await button(page, 'Abbrechen').click();
    await answer.release();
    await expect(cell(page, 2)).toContainText('Als Erster am Lift');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('nach dem Start beim Korrigieren: Das Fenster von Feld 4 bleibt offen, Feld 2 ist korrigiert', async ({ page }) => {
    await openTomsGame(page, FULL, true);
    const answer = await holdAnswer(page);
    await cell(page, 2).click();
    await button(page, 'Aufgabe korrigieren').click();
    await text(page).fill('Als Erster am Lift');
    await button(page, 'Speichern und weiter').click();
    await answer.sent;
    await button(page, 'Abbrechen').click();
    await cell(page, 4).click();
    await button(page, 'Aufgabe korrigieren').click();
    await text(page).fill('Kopfstand mit Skiern');
    await answer.release();
    await expectOtherUntouched(page, 4);
    await button(page, 'Abbrechen').click();
    await expect(cell(page, 2)).toContainText('Als Erster am Lift');
  });
});

test('V81 inzwischen getauscht: Die späte Antwort legt die Aufgabe nicht auf ihr altes Feld zurück', async ({ page }) => {
  await openTomsGame(page, FULL);
  const answer = await holdAnswer(page);
  await fill(page, 2, 'Als Erster am Lift');
  await answer.sent;
  await button(page, 'Abbrechen').click();
  await cell(page, 1).click();
  await button(page, 'Tauschen').click();
  await cell(page, 2).click();
  await expect(cell(page, 2)).toContainText('Aufgabe 1');
  await answer.release();
  await expect(cell(page, 1)).toContainText('Als Erster am Lift');
  await expect(cell(page, 2)).toContainText('Aufgabe 1');
});

test.describe('G127 das Speichern von Feld 2 scheitert erst nach „Abbrechen“', () => {
  test('Feld 3 bleibt unberührt; nach dem Schließen steht die Meldung zu Feld 2 am Brett', async ({ page }) => {
    await openTomsGame(page, GAPS);
    const answer = await holdAnswer(page, { lost: true });
    await fill(page, 2, 'Als Erster am Lift');
    await answer.sent;
    await typeInOther(page);
    await answer.release();
    await expectOtherUntouched(page);
    await button(page, 'Abbrechen').click();
    await expect(boardAlert(page)).toHaveText(`Feld 2: ${OFFLINE}`);
    await expect(cell(page, 2)).toHaveAccessibleName(/leer/);
  });

  test('auch wenn Tom Feld 3 speichert, bleibt sie stehen, bis Feld 2 gespeichert ist', async ({ page }) => {
    await openTomsGame(page, GAPS);
    const answer = await holdAnswer(page, { lost: true });
    await fill(page, 2, 'Als Erster am Lift');
    await answer.sent;
    await typeInOther(page);
    await answer.release();
    await button(page, 'Speichern').click();
    await expect(cell(page, 3)).toContainText('Kopfstand mit Skiern');
    await expect(boardAlert(page)).toHaveText(`Feld 2: ${OFFLINE}`);
    await fill(page, 2, 'Als Erster am Lift');
    await expect(cell(page, 2)).toContainText('Als Erster am Lift');
    await expect(boardAlert(page)).toHaveCount(0);
  });

  test('sie bleibt auch nach einer neuen Größe stehen, dann mit der neuen Nummer des Felds', async ({ page }) => {
    await openTomsGame(page, FULL);
    const answer = await holdAnswer(page, { lost: true });
    await fill(page, 4, 'Als Erster am Lift');
    await answer.sent;
    await button(page, 'Abbrechen').click();
    await openSettings(page);
    const saved = page.waitForResponse((response) => response.request().method() === 'PATCH' && response.url().includes('/rest/v1/games'));
    await page.getByLabel('Größe').selectOption('4');
    await saved;
    await answer.release();
    await closeSettings(page);
    await expect(boardAlert(page)).toHaveText(`Feld 5: ${OFFLINE}`);
  });

  test('hat Tom sie gesehen, nimmt die nächste gelungene Änderung am Brett sie weg', async ({ page }) => {
    await openTomsGame(page, FULL);
    const answer = await holdAnswer(page, { lost: true });
    await fill(page, 2, 'Als Erster am Lift');
    await answer.sent;
    await button(page, 'Abbrechen').click();
    await answer.release();
    await expect(boardAlert(page)).toHaveText(`Feld 2: ${OFFLINE}`);
    await fill(page, 3, 'Kopfstand mit Skiern');
    await expect(cell(page, 3)).toContainText('Kopfstand mit Skiern');
    await expect(boardAlert(page)).toHaveCount(0);
  });

  test('auch „Feld leeren“: Die Aufgabe ist noch da, und die Meldung steht am Brett', async ({ page }) => {
    await openTomsGame(page, FULL);
    const answer = await holdAnswer(page, { lost: true });
    await cell(page, 2).click();
    await button(page, 'Feld leeren').click();
    await answer.sent;
    await typeInOther(page);
    await answer.release();
    await expectOtherUntouched(page);
    await button(page, 'Abbrechen').click();
    await expect(boardAlert(page)).toHaveText(`Feld 2: ${OFFLINE}`);
    await expect(cell(page, 2)).toContainText('Aufgabe 2');
  });

  test('nach dem Start beim Korrigieren steht sie ebenso am Brett', async ({ page }) => {
    await openTomsGame(page, FULL, true);
    const answer = await holdAnswer(page, { lost: true });
    await cell(page, 2).click();
    await button(page, 'Aufgabe korrigieren').click();
    await text(page).fill('Als Erster am Lift');
    await button(page, 'Speichern').click();
    await answer.sent;
    await button(page, 'Abbrechen').click();
    await cell(page, 3).click();
    await answer.release();
    await expect(page.getByRole('dialog')).toBeVisible();
    await button(page, 'Schließen').click();
    await expect(boardAlert(page)).toHaveText(`Feld 2: ${OFFLINE}`);
  });

  test('weil das Spiel auf dem iPad gestartet ist: Feld 3 bleibt lesbar, danach das laufende Spiel (Issue 80)', async ({ page }) => {
    const gameId = await openTomsGame(page, FULL);
    await cell(page, 2).click();
    await text(page).fill('Als Erster am Lift');
    await page.getByRole('dialog').getByLabel('Foto', { exact: true }).check();
    await startGame(gameId);
    const answer = await holdAnswer(page);
    await button(page, 'Speichern').click();
    await answer.sent;
    await typeInOther(page);
    await answer.release();
    await expectOtherUntouched(page);
    await button(page, 'Abbrechen').click();
    await expect(page.getByRole('tab', { name: 'Brett' })).toBeVisible();
    await expect(page.getByText(STARTED, { exact: true })).toBeVisible();
  });
});

test.describe('G128 Tom öffnet Feld 2 wieder, bevor die Antwort da ist', () => {
  test('Fenster und neuer Text bleiben; „Speichern“ geht, sobald die Antwort da ist, und der neue Text gilt', async ({ page }) => {
    const gameId = await openTomsGame(page, GAPS);
    const answer = await holdAnswer(page);
    await fill(page, 2, 'Als Erster am Lift');
    await answer.sent;
    await button(page, 'Abbrechen').click();
    await cell(page, 2).click();
    await text(page).fill('Glühwein getrunken');
    await expect(button(page, 'Speichern')).toBeDisabled();
    await answer.release();
    await expect(dialog(page, 2)).toBeVisible();
    await expect(text(page)).toHaveValue('Glühwein getrunken');
    await button(page, 'Speichern').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(cell(page, 2)).toContainText('Glühwein getrunken');
    expect(await stored(gameId, 0, 1)).toEqual(['Glühwein getrunken']);
  });

  test('hat er nichts Neues eingetippt, steht der gespeicherte Text da und geht mit „Speichern“ nicht verloren', async ({ page }) => {
    const gameId = await openTomsGame(page, FULL);
    const answer = await holdAnswer(page);
    await cell(page, 2).click();
    await text(page).fill('Als Erster am Lift');
    await page.getByRole('dialog').getByLabel('Foto', { exact: true }).check();
    await button(page, 'Speichern').click();
    await answer.sent;
    await button(page, 'Abbrechen').click();
    await cell(page, 2).click();
    await answer.release();
    await expect(text(page)).toHaveValue('Als Erster am Lift');
    await expect(page.getByRole('dialog').getByLabel('Foto', { exact: true })).toBeChecked();
    await button(page, 'Speichern').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await stored(gameId, 0, 1)).toEqual(['Als Erster am Lift']);
  });

  test('scheitert das erste Speichern, bleibt der neue Text, und nach dem zweiten ist keine Meldung mehr da', async ({ page }) => {
    const gameId = await openTomsGame(page, GAPS);
    const answer = await holdAnswer(page, { lost: true });
    await fill(page, 2, 'Als Erster am Lift');
    await answer.sent;
    await button(page, 'Abbrechen').click();
    await cell(page, 2).click();
    await text(page).fill('Glühwein getrunken');
    await answer.release();
    await expect(text(page)).toHaveValue('Glühwein getrunken');
    await button(page, 'Speichern').click();
    await expect(cell(page, 2)).toContainText('Glühwein getrunken');
    await expect(boardAlert(page)).toHaveCount(0);
    expect(await stored(gameId, 0, 1)).toEqual(['Glühwein getrunken']);
  });
});
