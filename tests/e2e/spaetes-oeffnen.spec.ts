// „Zurück“, bevor die Antwort da ist: Eine späte Antwort wechselt nicht mehr die Seite
// (Issue #78, Szenarien S139–S141, V86, G137–G139), in iPhone-Größe mit WebKit gegen die lokale Supabase. Tom, Anna und
// alle Adressen sind erfunden.
import { expect, test as base, type Page } from '@playwright/test';
import { adminClient, createAccount, createGameFor, latestMail, uniqueEmail } from '../support/local-supabase';
import { openProfile } from '../support/profile';
import { openSettings } from '../support/settings';

// Ohne Service Worker, weil Playwright Anfragen einer von ihm gesteuerten Seite nicht zuverlässig abfängt.
const test = base.extend({ serviceWorkers: 'block' });

/** Meldet ein neues Konto an, das auf Wunsch schon ein Spiel mit diesem Titel leitet; danach ist „Meine Spiele“ zu sehen. */
async function signIn(page: Page, name: string, existingGame?: string): Promise<string> {
  const email = uniqueEmail(name.toLowerCase());
  const id = await createAccount(email, name);
  if (existingGame) await createGameFor(id, { title: existingGame });
  await page.goto('/');
  await page.getByLabel('Deine Mail-Adresse').fill(email);
  await page.getByRole('button', { name: 'Code schicken' }).click();
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(email)).code);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await expectHome(page, name);
  return id;
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true });
const entry = (page: Page, title: string) => page.getByRole('listitem').filter({ has: page.getByText(title, { exact: true }) });

/** „Meine Spiele“ ist offen und fertig geladen, damit ein Spiel, das danach auftaucht, nicht vom ersten Laden stammt. */
async function expectHome(page: Page, name: string) {
  await expect(heading(page, `Hallo ${name}`)).toBeVisible();
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
}

/**
 * Hält die nächste Änderung unter dieser Adresse fest, bevor sie ankommt. `release` gibt sie frei, mit `lost` reißt
 * stattdessen die Verbindung ab, und wartet, bis die Seite sie verarbeitet hat.
 */
async function hold(page: Page, path: RegExp, { lost = false } = {}) {
  let go = () => {};
  const held = new Promise<void>((resolve) => (go = resolve));
  let arrived = () => {};
  const sent = new Promise<void>((resolve) => (arrived = resolve));
  let done = () => {};
  const answered = new Promise<void>((resolve) => (done = resolve));
  let first = true;
  await page.route(path, async (route) => {
    if (!first || route.request().method() !== 'POST') return route.fallback();
    first = false;
    arrived();
    await held;
    await (lost ? route.abort('connectionfailed') : route.fulfill({ response: await route.fetch() }));
    done();
  });
  return {
    sent,
    release: async () => {
      go();
      await answered;
      // Dass etwas so bleibt, lässt sich nur mit etwas Wartezeit prüfen.
      await page.waitForTimeout(700);
    },
  };
}

const GAMES = /\/rest\/v1\/games/;
const JOIN = /\/rest\/v1\/rpc\/join_game/;
const COPY = /\/rest\/v1\/rpc\/copy_game/;

/** Tom tippt unter „Neues Spiel“ einen Titel ein und dann „Spiel anlegen“. */
async function submitNewGame(page: Page, title: string) {
  await button(page, 'Neues Spiel').click();
  await page.getByLabel('Titel').fill(title);
  await button(page, 'Spiel anlegen').click();
}

/** Ein Spiel von Tom auf einem anderen Gerät; liefert Kennung und Code. */
async function tomsGame() {
  const gameId = await createGameFor(await createAccount(uniqueEmail('tom'), 'Tom'), { title: 'Skiurlaub 2027' });
  const { data } = await adminClient().from('game_invites').select('code').eq('game_id', gameId).single();
  return { gameId, code: (data as { code: string }).code };
}

/** Anna gibt den Code ein und steht auf der Einladungsseite. */
async function openInvite(page: Page, code: string) {
  await button(page, 'Spiel beitreten').click();
  await page.getByLabel('Code', { exact: true }).fill(code);
  await button(page, 'Weiter').click();
  await expect(button(page, 'Beitreten')).toBeVisible();
}

async function titlesOf(userId: string): Promise<string[]> {
  const { data, error } = await adminClient().from('games').select('title').eq('creator_id', userId);
  if (error) throw error;
  return data.map((game) => (game as { title: string }).title).sort();
}

test.describe('Tom tippt „Spiel anlegen“, dann „Zurück“', () => {
  test('S139 „Meine Spiele“ bleibt stehen, und das neue Spiel erscheint in der Liste', async ({ page }) => {
    const tom = await signIn(page, 'Tom');
    const answer = await hold(page, GAMES);
    await submitNewGame(page, 'Skiurlaub 2027');
    await answer.sent;
    await button(page, 'Zurück').click();
    await expectHome(page, 'Tom');
    await expect(entry(page, 'Skiurlaub 2027')).toHaveCount(0);
    await answer.release();
    await expectHome(page, 'Tom');
    await expect(entry(page, 'Skiurlaub 2027')).toBeVisible();
    expect(await titlesOf(tom)).toEqual(['Skiurlaub 2027']);
  });

  test('G137, V86 er öffnet gleich ein anderes Spiel und bleibt dort', async ({ page }) => {
    await signIn(page, 'Tom', 'Hüttenabend');
    const answer = await hold(page, GAMES);
    await submitNewGame(page, 'Skiurlaub 2027');
    await answer.sent;
    await button(page, 'Zurück').click();
    await entry(page, 'Hüttenabend').getByRole('button').click();
    await expect(heading(page, 'Hüttenabend')).toBeVisible();
    await answer.release();
    await expect(heading(page, 'Hüttenabend')).toBeVisible();
    await button(page, 'Zurück').click();
    await expect(entry(page, 'Skiurlaub 2027')).toBeVisible();
  });

  test('V86 er öffnet sein Profil und bleibt dort', async ({ page }) => {
    await signIn(page, 'Tom');
    const answer = await hold(page, GAMES);
    await submitNewGame(page, 'Skiurlaub 2027');
    await answer.sent;
    await button(page, 'Zurück').click();
    await openProfile(page);
    await answer.release();
    await expect(heading(page, 'Profil')).toBeVisible();
  });

  test('G138 das Anlegen scheitert: keine Meldung, kein Spiel in der Liste', async ({ page }) => {
    const tom = await signIn(page, 'Tom');
    const answer = await hold(page, GAMES, { lost: true });
    await submitNewGame(page, 'Skiurlaub 2027');
    await answer.sent;
    await button(page, 'Zurück').click();
    await expectHome(page, 'Tom');
    await answer.release();
    await expectHome(page, 'Tom');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(entry(page, 'Skiurlaub 2027')).toHaveCount(0);
    expect(await titlesOf(tom)).toEqual([]);
  });

  test('G139 er legt gleich noch eins an: Was er dort eintippt, bleibt stehen, und am Ende sind es zwei Spiele', async ({ page }) => {
    const tom = await signIn(page, 'Tom');
    const answer = await hold(page, GAMES);
    await submitNewGame(page, 'Skiurlaub 2027');
    await answer.sent;
    await button(page, 'Zurück').click();
    await button(page, 'Neues Spiel').click();
    await page.getByLabel('Titel').fill('Hüttenabend');
    await answer.release();
    await expect(heading(page, 'Neues Spiel')).toBeVisible();
    await expect(page.getByLabel('Titel')).toHaveValue('Hüttenabend');
    await button(page, 'Spiel anlegen').click();
    await expect(heading(page, 'Hüttenabend')).toBeVisible();
    expect(await titlesOf(tom)).toEqual(['Hüttenabend', 'Skiurlaub 2027']);
  });
});

test.describe('Anna tippt „Beitreten“, dann „Zurück“', () => {
  test('S140 über den Code: Sie bleibt, wo sie ist, und das Spiel steht in „Meine Spiele“', async ({ page }) => {
    const { code } = await tomsGame();
    await signIn(page, 'Anna');
    await openInvite(page, code);
    const answer = await hold(page, JOIN);
    await button(page, 'Beitreten').click();
    await answer.sent;
    await button(page, 'Zurück').click();
    await expect(heading(page, 'Spiel beitreten')).toBeVisible();
    await button(page, 'Zurück').click();
    await expectHome(page, 'Anna');
    await expect(entry(page, 'Skiurlaub 2027')).toHaveCount(0);
    await answer.release();
    await expectHome(page, 'Anna');
    await expect(entry(page, 'Skiurlaub 2027')).toBeVisible();
  });

  test('S140 über den Link: „Meine Spiele“ bleibt stehen, das Spiel erscheint, und sie kann austreten', async ({ page }) => {
    const { gameId, code } = await tomsGame();
    const anna = await signIn(page, 'Anna');
    await page.goto(`/einladung/${code}`);
    const answer = await hold(page, JOIN);
    await button(page, 'Beitreten').click();
    await answer.sent;
    await button(page, 'Zurück').click();
    await expectHome(page, 'Anna');
    await answer.release();
    await expectHome(page, 'Anna');
    await entry(page, 'Skiurlaub 2027').getByRole('button').click();
    await openSettings(page);
    await expect(button(page, 'Austreten')).toBeVisible();
    const { data } = await adminClient().from('players').select('user_id').match({ game_id: gameId, user_id: anna });
    expect(data).toHaveLength(1);
  });
});

test.describe('wer auf der Seite wartet, landet wie bisher im Spiel', () => {
  test('S141 nach „Spiel anlegen“', async ({ page }) => {
    await signIn(page, 'Tom');
    const answer = await hold(page, GAMES);
    await submitNewGame(page, 'Skiurlaub 2027');
    await answer.sent;
    await answer.release();
    await expect(heading(page, 'Skiurlaub 2027')).toBeVisible();
  });

  test('S141 nach „Beitreten“', async ({ page }) => {
    const { code } = await tomsGame();
    await signIn(page, 'Anna');
    await openInvite(page, code);
    const answer = await hold(page, JOIN);
    await button(page, 'Beitreten').click();
    await answer.sent;
    await answer.release();
    await expect(heading(page, 'Skiurlaub 2027')).toBeVisible();
  });
});

test('V86 nach „Als Vorlage kopieren“ und einem Tipp auf eine Mitteilung bleibt deren Spiel offen', async ({ page }) => {
  const tom = await signIn(page, 'Tom', 'Skiurlaub 2027');
  const other = await createGameFor(tom, { title: 'Hüttenabend' });
  await entry(page, 'Skiurlaub 2027').getByRole('button').click();
  await openSettings(page);
  const answer = await hold(page, COPY);
  await button(page, 'Als Vorlage kopieren').click();
  await button(page, 'Kopieren').click();
  await answer.sent;
  await page.evaluate((open) => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { open } })), `/spiel/${other}`);
  await expect(heading(page, 'Hüttenabend')).toBeVisible();
  await answer.release();
  await expect(heading(page, 'Hüttenabend')).toBeVisible();
  expect(await titlesOf(tom)).toHaveLength(3);
});

test('V86 auch nach „Name ändern“ und „Abbrechen“ springt nichts zurück ins Profil; der neue Name gilt', async ({ page }) => {
  await signIn(page, 'Tom');
  await openProfile(page);
  await button(page, 'Name ändern').click();
  await page.getByRole('textbox').fill('Tomte');
  const answer = await hold(page, /\/rest\/v1\/profiles/);
  await button(page, 'Speichern').click();
  await answer.sent;
  await button(page, 'Abbrechen').click();
  await button(page, 'Zurück').click();
  await expectHome(page, 'Tom');
  await answer.release();
  await expectHome(page, 'Tomte');
});
