// Karte eines Felds mit der Aufgabe als Überschrift, Anfragen und Gewinner in ganzen Sätzen (Issue #136, Szenarien
// S116–S119, V75, G110–G114), in iPhone-Größe mit WebKit gegen die lokale Supabase. Tom (Ersteller), Anna, Ben, Carla, alle
// Adressen und Aufgaben sind erfunden.
import { expect, test, type Page } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { requestsLine, unfoldRequests } from '../support/folds';
import {
  addPlayer,
  addTasks,
  adminClient,
  createAccount,
  createGameFor,
  endGame,
  fullBoard,
  latestMail,
  signedInClient,
  startGame,
  uniqueEmail,
} from '../support/local-supabase';
import { openTab } from '../support/tabs';

const LIFT = 'Als Erster am Lift';
const REQUEST = `Anna sagt: ‚${LIFT}‘ geschafft. Stimmt das?`;
/** Genau 120 Zeichen, die längste erlaubte Aufgabe, mit einem sehr langen Wort. */
const LONG = 'Mit der ganzen Gruppe an der Skischulsammelplatzbeschilderung ein Lied singen, bis jemand Fremdes laut mitsingt und ruft';
const NAMES = ['Tom', 'Anna', 'Ben', 'Carla'] as const;
type Name = (typeof NAMES)[number];
type Game = { gameId: string; ids: Record<Name, string>; clients: Partial<Record<Name, SupabaseClient>> };

const board = (page: Page) => page.getByTestId('brett');
const cell = (page: Page, number: number) => board(page).getByRole('button', { name: new RegExp(`^Feld ${number}:`) });
const card = (page: Page) => page.getByRole('dialog');
const requests = (page: Page) => page.getByRole('region', { name: 'Bitte bestätigen' }).getByRole('listitem');
const result = (page: Page, text: string) => page.getByText(text, { exact: true });
const returnToApp = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

/**
 * Laufendes 3×3-Spiel von Tom mit Anna, Ben und Carla: Feld 7 verlangt eine Bestätigung, Feld 8 ein Foto, Feld 9 hat eine
 * Aufgabe mit 120 Zeichen; mit `started: false` noch in Vorbereitung. In der App angemeldet ist `me`, die anderen handeln über die Schnittstelle.
 */
async function runningGame(page: Page, me: Name, { freeCell = false, started = true } = {}): Promise<Game> {
  const ids = {} as Game['ids'];
  const clients: Game['clients'] = {};
  let myEmail = '';
  for (const name of NAMES) {
    const email = uniqueEmail(name.toLowerCase());
    ids[name] = await createAccount(email, name);
    if (name === me) myEmail = email;
    else clients[name] = await signedInClient(email);
  }
  const gameId = await createGameFor(ids.Tom, { size: 3, shuffle_per_player: false, free_cell: freeCell, tasks_visible_before_start: true });
  const special: Record<number, object> = {
    7: { text: LIFT, proof_types: ['confirmation'] },
    8: { proof_types: ['photo'] },
    9: { text: LONG },
  };
  const tasks = fullBoard(3, { freeCell });
  await addTasks(gameId, tasks.map((task) => ({ ...task, ...special[task.row_index! * 3 + task.column_index! + 1] })));
  for (const name of ['Anna', 'Ben', 'Carla'] as const) await addPlayer(gameId, ids[name]);
  if (started) await startGame(gameId);
  await page.goto('/');
  await page.getByLabel('Deine Mail-Adresse').fill(myEmail);
  await page.getByRole('button', { name: 'Code schicken' }).click();
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(myEmail)).code);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await expect(page.getByRole('button', { name: /^Skiurlaub 2027/ })).toBeVisible();
  return { gameId, ids, clients };
}

async function openGame(page: Page) {
  await page.reload();
  await page.getByRole('button', { name: /^Skiurlaub 2027/ }).click();
  await expect(board(page)).toBeVisible();
}

async function openBoardOf(page: Page, name: Name) {
  await openTab(page, 'Rangliste');
  await page.getByRole('list', { name: 'Rangliste' }).getByRole('button', { name }).click();
  await expect(page.getByRole('heading', { name: `Brett von ${name}` })).toBeVisible();
}

/** Anna bittet um Bestätigung für „Als Erster am Lift“ und nennt Ben als Zeugen. */
async function annaAsks({ gameId, ids, clients }: Game): Promise<string> {
  const { data: task } = await adminClient().from('tasks').select('id').eq('game_id', gameId).eq('text', LIFT).single();
  const { data, error } = await clients.Anna!.rpc('request_confirmation', { task: (task as { id: string }).id, witness: ids.Ben });
  if (error) throw error;
  return data as string;
}

/** Hakt für jemanden die oberste Reihe ab, als wäre es gerade angekommen; das ist ein Bingo. */
async function bingoFor({ gameId, ids }: Game, name: Name) {
  const now = new Date().toISOString();
  const { error } = await adminClient()
    .from('board_cells')
    .update({ checked_at: now, arrived_at: now })
    .eq('game_id', gameId)
    .eq('user_id', ids[name])
    .eq('row_index', 0);
  if (error) throw error;
}

test.describe('Karte eines Felds', () => {
  test('S116, G114 groß steht die Aufgabe, klein „Feld 7“, auch auf Bens Brett; vorgelesen wird zuerst die Aufgabe', async ({ page }) => {
    await runningGame(page, 'Anna');
    await openGame(page);
    for (const place of ['eigenes Brett', 'Brett von Ben']) {
      if (place === 'Brett von Ben') await openBoardOf(page, 'Ben');
      await cell(page, 7).click();
      const title = card(page).getByRole('heading', { name: LIFT, exact: true });
      const number = card(page).getByText('Feld 7', { exact: true });
      await expect(title, place).toBeVisible();
      await expect(number, place).toBeVisible();
      await expect(card(page).getByText(LIFT, { exact: true }), place).toHaveCount(1);
      await expect(card(page), place).toHaveAccessibleName(`${LIFT} Feld 7`);
      const fontSize = (element: Element) => parseFloat(getComputedStyle(element).fontSize);
      expect(await title.evaluate(fontSize), place).toBeGreaterThan(1.4 * (await number.evaluate(fontSize)));
      await card(page).getByRole('button', { name: 'Schließen' }).click();
    }
  });

  test('G112 ohne Nachweis fehlt die Zeile „Nachweis: keiner“; verlangt das Feld ein Foto, steht er da', async ({ page }) => {
    await runningGame(page, 'Anna');
    await openGame(page);
    await cell(page, 1).click();
    await expect(card(page).getByRole('button', { name: 'Erledigt' })).toBeVisible();
    await expect(card(page)).not.toContainText('Nachweis');
    await card(page).getByRole('button', { name: 'Schließen' }).click();
    await cell(page, 8).click();
    await expect(card(page).getByText('Nachweis: Foto', { exact: true })).toBeVisible();
    await card(page).getByRole('button', { name: 'Schließen' }).click();
    // Auf fremden Brettern hakt man nichts ab; dort steht wie bisher nie, was verlangt ist (Prüfung zu Issue 136, G1).
    await openBoardOf(page, 'Ben');
    await cell(page, 8).click();
    await expect(card(page).getByRole('heading', { name: 'Aufgabe 8', exact: true })).toBeVisible();
    await expect(card(page)).not.toContainText('Nachweis');
  });

  test('S116, G112 auch vor dem Start: Mitspieler lesen groß die Aufgabe, ohne „Nachweis: keiner“', async ({ page }) => {
    await runningGame(page, 'Anna', { started: false });
    await page.reload();
    await page.getByRole('button', { name: /^Skiurlaub 2027/ }).click();
    await page.getByRole('button', { name: /^Feld 1:/ }).click();
    await expect(card(page)).toHaveAccessibleName('Aufgabe 1 Feld 1');
    await expect(card(page).getByRole('heading', { name: 'Aufgabe 1', exact: true })).toBeVisible();
    await expect(card(page)).not.toContainText('Nachweis');
    await card(page).getByRole('button', { name: 'Schließen' }).click();
    await page.getByRole('button', { name: /^Feld 8:/ }).click();
    await expect(card(page).getByText('Nachweis: Foto', { exact: true })).toBeVisible();
  });

  test('G113 Freifeld: „Freifeld“ als Überschrift, „Feld 5“ klein, der bisherige Satz bleibt', async ({ page }) => {
    await runningGame(page, 'Anna', { freeCell: true });
    await openGame(page);
    await cell(page, 5).click();
    await expect(card(page).getByRole('heading', { name: 'Freifeld', exact: true })).toBeVisible();
    await expect(card(page)).toHaveAccessibleName('Freifeld Feld 5');
    await expect(card(page).getByText('Freifeld – von Anfang an erledigt.')).toBeVisible();
  });

  test('G111 iPhone SE: 120 Zeichen sind bei jeder Schriftgröße ganz lesbar, „Schließen“ ist erreichbar', async ({ page }) => {
    expect(LONG).toHaveLength(120);
    await page.setViewportSize({ width: 320, height: 568 });
    await runningGame(page, 'Anna');
    await openGame(page);
    for (const size of ['14px', '17px', '34px', '53px']) {
      await page.evaluate((value) => (document.documentElement.style.fontSize = value), size);
      await cell(page, 9).click();
      const title = card(page).getByRole('heading', { name: LONG });
      await expect(title).toBeVisible();
      // Beim Öffnen beginnt die Karte mit der Aufgabe, nicht mittendrin; den Fokus hat sie selbst, kein Knopf weiter unten.
      await expect(card(page), size).toBeFocused();
      expect(await card(page).evaluate((element) => element.scrollTop), size).toBe(0);
      const cut = await card(page).evaluate((element) => {
        const box = element.getBoundingClientRect();
        const parts = [element, ...element.querySelectorAll('*')];
        const outside = parts.filter((part) => part.getBoundingClientRect().right > box.right + 1 || part.scrollWidth > part.clientWidth + 1);
        // Keine Zeile der Aufgabe wird abgeschnitten oder mit „…“ gekürzt.
        const shortened = [...element.querySelectorAll('h2')].filter((part) => getComputedStyle(part).overflow !== 'visible');
        return [...outside, ...shortened, ...(box.top < 0 || box.bottom > window.innerHeight ? [element] : [])].map((part) => part.tagName);
      });
      expect(cut, size).toEqual([]);
      const close = card(page).getByRole('button', { name: 'Schließen' });
      await close.scrollIntoViewIfNeeded();
      await expect(close, size).toBeInViewport({ ratio: 1 });
      await close.click();
      await expect(card(page)).toHaveCount(0);
    }
  });
});

test.describe('Anfrage als ganzer Satz', () => {
  test('S117 Ben liest den Satz und „Du warst dabei“, auf der Startseite zusätzlich den Titel, und bestätigt', async ({ page }) => {
    const game = await runningGame(page, 'Ben');
    await annaAsks(game);
    await page.reload();
    await expect(requests(page).getByText(REQUEST, { exact: true })).toBeVisible();
    await expect(requests(page).getByText('Skiurlaub 2027 · Du warst dabei', { exact: true })).toBeVisible();
    await openGame(page);
    await unfoldRequests(page);
    await expect(requests(page).getByText(REQUEST, { exact: true })).toBeVisible();
    await expect(requests(page).getByText('Du warst dabei', { exact: true })).toBeVisible();
    await expect(requests(page)).not.toContainText('Skiurlaub 2027');
    await requests(page).getByRole('button', { name: 'Bestätigen' }).click();
    await expect(requestsLine(page)).toHaveCount(0);
  });

  test('S117, V75 Carla sieht nur den Satz, nicht den Zeugen; nach einer Ablehnung auch auf Annas Brett keinen Grund', async ({ page }) => {
    const game = await runningGame(page, 'Carla');
    const request = await annaAsks(game);
    await openGame(page);
    await unfoldRequests(page);
    await expect(requests(page).locator('p')).toHaveText([REQUEST]);
    await expect(requests(page)).not.toContainText('Ben');
    const { error } = await game.clients.Ben!.rpc('answer_request', { request, confirm: false, rejection_reason: 'zweiter am Lift' });
    expect(error).toBeNull();
    await returnToApp(page);
    await expect(requests(page)).toHaveCount(0);
    await openBoardOf(page, 'Anna');
    await cell(page, 7).click();
    await expect(card(page).getByRole('heading', { name: LIFT, exact: true })).toBeVisible();
    await expect(card(page)).not.toContainText(/abgelehnt|zweiter/);
  });
});

test.describe('Gewinner', () => {
  test('S118, G110 im laufenden Spiel „… hat das erste Bingo!“; fällt es weg, rückt Ben nach, ohne Bingo fehlt die Zeile', async ({ page }) => {
    const game = await runningGame(page, 'Anna');
    await bingoFor(game, 'Anna');
    await bingoFor(game, 'Ben');
    await openGame(page);
    await expect(result(page, 'Anna hat das erste Bingo! Das Spiel läuft weiter.')).toBeVisible();
    await cell(page, 2).click();
    await card(page).getByRole('button', { name: 'Doch nicht erledigt' }).click();
    await card(page).getByRole('button', { name: 'Zurücknehmen' }).click();
    await expect(result(page, 'Ben hat das erste Bingo! Das Spiel läuft weiter.')).toBeVisible();
    await expect(page.getByText(/hat gewonnen/)).toHaveCount(0);
    await adminClient().from('board_cells').update({ checked_at: null, arrived_at: null }).eq('game_id', game.gameId).eq('user_id', game.ids.Ben);
    await returnToApp(page);
    await expect(page.getByText(/erste Bingo/)).toHaveCount(0);
  });

  test('S119 nach dem Ende „Tom hat gewonnen!“, erst mit Nachfrist, dann als „Endstand“', async ({ page }) => {
    const game = await runningGame(page, 'Anna');
    await bingoFor(game, 'Tom');
    // Von Hand beendet, weil die Nachfrist dann zu jeder Uhrzeit läuft.
    await adminClient().from('games').update({ ended_at: new Date().toISOString() }).eq('id', game.gameId);
    await openGame(page);
    await expect(result(page, 'Tom hat gewonnen!')).toBeVisible();
    await expect(page.getByText(/^Spiel beendet\. Bis/)).toBeVisible();
    await expect(page.getByText(/erste Bingo|läuft weiter/)).toHaveCount(0);
    await endGame(game.gameId, 2);
    await openGame(page);
    await expect(page.getByRole('heading', { name: 'Endstand' })).toBeVisible();
    await expect(result(page, 'Tom hat gewonnen!')).toBeVisible();
  });
});
