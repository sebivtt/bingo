// Ohne Netz: App öffnen mit letztem Stand (Issue #40, Szenarien S48–S50, V44, V45, G33–G35), in iPhone-Größe mit WebKit
// gegen die lokale Supabase. Tom (Ersteller), Anna, Ben, Carla, alle Adressen, Aufgaben und Fotos sind erfunden.
// Der mit `@chromium` markierte Test läuft zusätzlich mit Chromium in Android-Größe (Issue #90).
import { randomUUID } from 'node:crypto';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { serveApp } from '../support/app-server';
import {
  addPlayer,
  addTasks,
  adminClient,
  createAccount,
  createGameFor,
  fullBoard,
  latestMail,
  localSupabase,
  signedInClient,
  startGame,
  uniqueEmail,
} from '../support/local-supabase';
import { cameraPhoto } from '../support/photo';
import { unfoldRequests } from '../support/folds';
import { openTab } from '../support/tabs';
import { closeSettings, openSettings } from '../support/settings';
import { openProfile } from '../support/profile';

const OFFLINE = 'Keine Verbindung. Versuch es gleich noch einmal.';
const NOTHING_LOADED = 'Ohne Netz · Noch nichts geladen. Öffne die App einmal mit Netz.';
const NO_EVIDENCE = 'Ohne Netz nicht verfügbar';
const REMOVED = 'Du wurdest aus diesem Spiel entfernt.';
const NAMES = ['Tom', 'Anna', 'Ben', 'Carla'] as const;

type Name = (typeof NAMES)[number];
type Person = { id: string; client: SupabaseClient };
type Game = { gameId: string; people: Record<Name, Person> };

/** Der Hinweis oben in der App; auf einem fremden Brett liegt die Spielseite unsichtbar darunter. */
const notice = (page: Page) => page.getByText(/^Ohne Netz · /).filter({ visible: true });
const hello = (page: Page, name: Name) => page.getByRole('heading', { name: `Hallo ${name}`, exact: true });
const entry = (page: Page) => page.getByRole('button', { name: /^Skiurlaub 2027/ });
const board = (page: Page) => page.getByTestId('brett').filter({ visible: true });
const cell = (page: Page, number: number) => board(page).getByRole('button', { name: new RegExp(`^Feld ${number}:`) });
const card = (page: Page) => page.getByRole('dialog');
const feed = (page: Page) => page.getByRole('tabpanel', { name: 'Verlauf' });
const section = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function signIn(page: Page, email: string, name: Name) {
  await page.goto('/');
  await page.getByLabel('Deine Mail-Adresse').fill(email);
  await button(page, 'Code schicken').click();
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(email)).code);
  await button(page, 'Anmelden').click();
  await expect(hello(page, name)).toBeVisible();
}

/**
 * 3×3-Spiel von Tom mit Anna, Ben und Carla; in der App angemeldet ist `me`, die anderen handeln über die Schnittstelle.
 * Feld 1 verlangt ein Foto, Feld 2 ein Video, Feld 3 eine Bestätigung, der Rest nichts.
 */
async function gameWith(page: Page, me: Name, started = true, fields: Record<string, unknown> = {}): Promise<Game> {
  const people = {} as Record<Name, Person>;
  let myEmail = '';
  for (const name of NAMES) {
    const email = uniqueEmail(name.toLowerCase());
    const id = await createAccount(email, name);
    if (name === me) myEmail = email;
    people[name] = { id, client: name === me ? adminClient() : await signedInClient(email) };
  }
  const gameId = await createGameFor(people.Tom.id, { size: 3, shuffle_per_player: false, ...fields });
  const proofs = ['photo', 'video', 'confirmation'];
  await addTasks(gameId, fullBoard(3).map((task, index) => ({ ...task, proof_types: [proofs[index] ?? 'none'] })));
  for (const name of ['Anna', 'Ben', 'Carla'] as const) await addPlayer(gameId, people[name].id);
  if (started) await startGame(gameId);
  await signIn(page, myEmail, me);
  return { gameId, people };
}

async function taskId(gameId: string, number: number): Promise<string> {
  const { data, error } = await adminClient().from('tasks').select('id').eq('game_id', gameId).eq('text', `Aufgabe ${number}`).single();
  if (error) throw error;
  return (data as { id: string }).id;
}

/** Hakt Feld `number` für jemanden ab, der nicht in der App angemeldet ist. */
async function checkAs(person: Person, gameId: string, number: number) {
  const { error } = await person.client.rpc('check_cell', { task: await taskId(gameId, number), phone_time: new Date().toISOString() });
  if (error) throw error;
}

/** Hakt Felder als Verwaltung ab, auch für die Person in der App. */
async function checkFor(gameId: string, userId: string, numbers: number[]) {
  const now = new Date().toISOString();
  for (const number of numbers) {
    const { error } = await adminClient()
      .from('board_cells')
      .update({ checked_at: now, arrived_at: now })
      .eq('user_id', userId)
      .eq('task_id', await taskId(gameId, number));
    if (error) throw error;
  }
}

async function checkedCount(gameId: string, userId: string): Promise<number> {
  const { data } = await adminClient().from('board_cells').select('checked_at').eq('game_id', gameId).eq('user_id', userId);
  return ((data ?? []) as { checked_at: string | null }[]).filter((row) => row.checked_at !== null).length;
}

/** Namen, unter denen auf dem Handy etwas zu Spielen gespeichert ist. */
const savedKeys = (page: Page) =>
  page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('bingo.saved.')).sort());

/** Lädt „Meine Spiele“ neu und wartet, bis das Spiel samt allen vier Brettern und die App selbst gespeichert sind. */
async function loadWithNet(page: Page, gameId: string) {
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) if (key.startsWith('bingo.saved.game.')) localStorage.removeItem(key);
  });
  await page.reload();
  await expect(entry(page)).toBeVisible();
  await expect.poll(async () => (await savedKeys(page)).filter((key) => key.includes(gameId)).length).toBe(4);
  await appSaved(page);
}

/** Wartet, bis die App selbst auf dem Handy liegt. */
async function appSaved(page: Page) {
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await expect.poll(() => page.evaluate(async () => (await caches.match('/')) !== undefined)).toBe(true);
}

/** Schließt die App und öffnet sie ohne Netz neu. */
async function reopenOffline(page: Page, context: BrowserContext): Promise<Page> {
  await context.setOffline(true);
  await page.close();
  const next = await context.newPage();
  await next.goto('/');
  return next;
}

/** Über eine Stunde im Rucksack: Die gespeicherte Anmeldung ist abgelaufen. */
const expireSession = (page: Page) =>
  page.evaluate(() => {
    const key = Object.keys(localStorage).find((name) => /^sb-.*-auth-token$/.test(name))!;
    const session = JSON.parse(localStorage.getItem(key)!) as { expires_at: number };
    localStorage.setItem(key, JSON.stringify({ ...session, expires_at: Math.floor(Date.now() / 1000) - 60 }));
  });

/** Der gespeicherte Stand ist von diesem Zeitpunkt. */
const dateSavedState = (page: Page, time: string) =>
  page.evaluate((savedAt) => {
    for (const key of Object.keys(localStorage)) {
      if (!/^bingo\.saved\.(home|name|game)/.test(key)) continue;
      localStorage.setItem(key, JSON.stringify({ ...(JSON.parse(localStorage.getItem(key)!) as object), savedAt }));
    }
  }, new Date(time).getTime());

const returnToApp = (page: Page) =>
  page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));

test.describe('S48 App ohne Netz öffnen', () => {
  test('letzter Stand: Meine Spiele, eigenes Brett, Rangliste mit allen Mitspielern, Verlauf und Bretter der anderen, oben der Hinweis', { tag: '@chromium' }, async ({
    page: first,
    context,
  }) => {
    const { gameId, people } = await gameWith(first, 'Carla');
    await checkFor(gameId, people.Carla.id, [4, 5]);
    await checkAs(people.Ben, gameId, 7);
    await loadWithNet(first, gameId);
    // Das Spiel und Bens Brett hat Carla mit Netz nie angetippt.
    const page = await reopenOffline(first, context);
    await expect(hello(page, 'Carla')).toBeVisible();
    await expect(notice(page)).toHaveText(/^Ohne Netz · Stand von heute \d\d:\d\d$/);
    await entry(page).click();
    await expect(page.getByText('2 von 9 erledigt')).toBeVisible();
    await expect(notice(page)).toHaveText(/^Ohne Netz · Stand von heute \d\d:\d\d$/);
    await expect(cell(page, 4)).toHaveAccessibleName(/erledigt/);
    await cell(page, 4).click();
    await expect(card(page)).toContainText('Aufgabe 4');
    await button(page, 'Schließen').click();
    await openTab(page, 'Verlauf');
    await expect(feed(page).getByRole('listitem')).toHaveCount(3);
    await openTab(page, 'Rangliste');
    await expect(page.getByRole('list', { name: 'Rangliste' })).toContainText('Carla');
    await expect(page.getByRole('list', { name: 'Rangliste' }).getByRole('listitem')).toHaveCount(4);
    await page.getByRole('list', { name: 'Rangliste' }).getByRole('button', { name: /Ben/ }).click();
    await expect(page.getByRole('heading', { name: 'Brett von Ben' })).toBeVisible();
    await expect(cell(page, 7)).toHaveAccessibleName(/erledigt/);
    await expect(notice(page)).toHaveText(/^Ohne Netz · Stand von heute \d\d:\d\d$/);
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('nach über einer Stunde: Der Stand steht trotzdem gleich da, mit seinem Zeitpunkt', async ({ page: first, context }) => {
    const { gameId } = await gameWith(first, 'Carla');
    await loadWithNet(first, gameId);
    await expireSession(first);
    await dateSavedState(first, '2026-03-06T18:05:00+01:00');
    const page = await reopenOffline(first, context);
    await expect(hello(page, 'Carla')).toBeVisible({ timeout: 3000 });
    await expect(notice(page)).toHaveText('Ohne Netz · Stand von 06.03. 18:05');
    await entry(page).click();
    await expect(notice(page)).toHaveText('Ohne Netz · Stand von 06.03. 18:05');
  });

  test('der eigene letzte Haken ist dabei, auch ohne dass man danach neu geladen hat', async ({ page: first, context }) => {
    const { gameId } = await gameWith(first, 'Carla');
    await loadWithNet(first, gameId);
    await entry(first).click();
    await cell(first, 5).click();
    await button(first, 'Erledigt').click();
    await expect(first.getByText('1 von 9 erledigt')).toBeVisible();
    const savedTick = () => first.evaluate((id) => localStorage.getItem(`bingo.saved.game.${id}`)?.includes('"checkedAt":"'), gameId);
    await expect.poll(savedTick).toBe(true);
    const page = await reopenOffline(first, context);
    await entry(page).click();
    await expect(page.getByText('1 von 9 erledigt')).toBeVisible();
  });

  test('ein Spiel in Vorbereitung: „Tom bereitet das Brett noch vor.“, ohne Meldung', async ({ page: first, context }) => {
    const { gameId } = await gameWith(first, 'Carla', false, { tasks_visible_before_start: false });
    await first.reload();
    await appSaved(first);
    await expect.poll(() => savedKeys(first)).toContain(`bingo.saved.game.${gameId}`);
    const page = await reopenOffline(first, context);
    await entry(page).click();
    await expect(page.getByText('Tom bereitet das Brett noch vor.')).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('geht die App erst später offline, steht der Hinweis auch da', async ({ page, context }) => {
    const { gameId } = await gameWith(page, 'Carla');
    await loadWithNet(page, gameId);
    await expect(notice(page)).toHaveCount(0);
    await context.setOffline(true);
    await expect(notice(page)).toHaveText(/^Ohne Netz · Stand von heute/);
  });
});

test.describe('Funkloch, obwohl das Handy „online“ meldet', () => {
  // Ohne Service Worker, weil Playwright Anfragen einer von ihm gesteuerten Seite nicht zuverlässig abfängt.
  test.use({ serviceWorkers: 'block' });

  for (const [what, hangs] of [['Anfragen reißen ab', false], ['Anfragen bleiben ohne Antwort', true]] as const) {
    test(`S48, S49 ${what}: letzter Stand nach wenigen Sekunden; ist das Netz zurück, lädt die App von selbst neu`, async ({ page }) => {
      test.setTimeout(90_000);
      const { gameId, people } = await gameWith(page, 'Carla');
      await expect.poll(async () => (await savedKeys(page)).filter((key) => key.includes(gameId)).length).toBe(4);
      const { origin } = new URL(localSupabase().API_URL);
      await page.route((url) => url.origin === origin, (route) => (hangs ? undefined : route.abort('connectionreset')));
      // Erst ohne Netz, sonst erneuert die App die Anmeldung manchmal noch schnell (Issue #140, F13).
      await expireSession(page);
      await page.reload();
      // Gewartet wird nur einmal; danach weiß die App, dass kein Netz da ist (Prüfung, Befund 4).
      await expect(hello(page, 'Carla')).toBeVisible({ timeout: 8000 });
      await expect(entry(page)).toBeVisible({ timeout: 1500 });
      await expect(notice(page)).toHaveText(/^Ohne Netz · Stand von heute/);
      await entry(page).click();
      await expect(page.getByText('0 von 9 erledigt')).toBeVisible({ timeout: 1500 });
      await checkFor(gameId, people.Carla.id, [4]);
      await page.unrouteAll();
      await expect(page.getByText('1 von 9 erledigt')).toBeVisible({ timeout: 40_000 });
      await expect(notice(page)).toHaveCount(0);
      await expect(page.getByRole('alert')).toHaveCount(0);
    });
  }

  const api = (path = '') => {
    const { origin } = new URL(localSupabase().API_URL);
    return (url: URL) => url.origin === origin && url.pathname.includes(path);
  };

  test('langsames Netz: Erst der gespeicherte Stand, dann der neue; der Hinweis bleibt weg (Prüfung, Befund 1)', async ({ page }) => {
    test.setTimeout(120_000);
    const { gameId, people } = await gameWith(page, 'Carla');
    await expect.poll(async () => (await savedKeys(page)).filter((key) => key.includes(gameId)).length).toBe(4);
    await checkFor(gameId, people.Carla.id, [4]);
    await adminClient().from('games').update({ title: 'Skiurlaub 2027 neu' }).eq('id', gameId);
    await page.route(api('/rest/'), async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 6500));
      await route.continue().catch(() => undefined);
    });
    await page.reload();
    await expect(notice(page)).toBeVisible({ timeout: 8000 });
    await expect(entry(page)).toContainText('Skiurlaub 2027 neu', { timeout: 20_000 });
    await expect(notice(page)).toHaveCount(0);
    await entry(page).click();
    await expect(page.getByText('1 von 9 erledigt')).toBeVisible({ timeout: 25_000 });
    await expect(notice(page)).toHaveCount(0);
    // Länger als der Abstand, in dem die App nach dem Netz sieht.
    await page.waitForTimeout(17_000);
    await expect(notice(page)).toHaveCount(0);
  });

  test('eine ältere Antwort überschreibt den gespeicherten eigenen Haken nicht (Prüfung, Befund 7)', async ({ page }) => {
    const { gameId, people } = await gameWith(page, 'Carla');
    await expect.poll(async () => (await savedKeys(page)).filter((key) => key.includes(gameId)).length).toBe(4);
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    let first = true;
    await page.route(api('/board_cells'), async (route) => {
      const mine = first && route.request().url().includes(people.Carla.id);
      if (mine) first = false;
      const response = await route.fetch();
      if (mine) await held;
      await route.fulfill({ response });
    });
    await page.reload();
    await expect.poll(() => first).toBe(false);
    await entry(page).click();
    await cell(page, 4).click();
    await button(page, 'Erledigt').click();
    await expect(cell(page, 4)).toHaveAccessibleName(/erledigt/);
    const savedChecks = () =>
      page.evaluate((key) => (localStorage.getItem(key)!.match(/"checkedAt":"/g) ?? []).length, `bingo.saved.game.${gameId}`);
    await expect.poll(savedChecks).toBeGreaterThan(0);
    release();
    await page.waitForTimeout(1500);
    expect(await savedChecks()).toBeGreaterThan(0);
  });

  test('zwei Ladevorgänge zugleich: „Du wurdest aus diesem Spiel entfernt.“ steht nur einmal da (Prüfung, Befund 8)', async ({ page, context }) => {
    const { gameId, people } = await gameWith(page, 'Carla');
    await expect.poll(async () => (await savedKeys(page)).filter((key) => key.includes(gameId)).length).toBe(4);
    await context.setOffline(true);
    await expect(notice(page)).toBeVisible();
    const { error } = await people.Tom.client.rpc('remove_player', { game: gameId, player: people.Carla.id });
    expect(error).toBeNull();
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    let asked = 0;
    await page.route(api('/was_removed'), async (route) => {
      if (route.request().method() === 'POST') asked += 1;
      await held;
      await route.continue();
    });
    await context.setOffline(false);
    await expect.poll(() => asked).toBe(1);
    await returnToApp(page);
    await expect.poll(() => asked).toBe(2);
    release();
    await expect(page.getByText(REMOVED)).toBeVisible();
    await page.waitForTimeout(1000);
    await expect(page.getByText(REMOVED)).toHaveCount(1);
  });
});

test.describe('S49 Netz kommt zurück, App offen', () => {
  test('„Meine Spiele“ lädt von selbst neu, der Hinweis verschwindet', async ({ page: first, context }) => {
    const { gameId } = await gameWith(first, 'Carla');
    await loadWithNet(first, gameId);
    const page = await reopenOffline(first, context);
    await expect(entry(page)).toContainText('Läuft');
    await adminClient().from('games').update({ ended_at: new Date().toISOString() }).eq('id', gameId);
    await context.setOffline(false);
    await expect(entry(page)).toContainText('Beendet');
    await expect(notice(page)).toHaveCount(0);
  });

  test('im Spiel laden Brett, Rangliste, Verlauf und Titel neu', async ({ page: first, context }) => {
    const { gameId, people } = await gameWith(first, 'Carla');
    await loadWithNet(first, gameId);
    const page = await reopenOffline(first, context);
    await entry(page).click();
    await expect(page.getByText('0 von 9 erledigt')).toBeVisible();
    await checkFor(gameId, people.Carla.id, [4]);
    await checkAs(people.Ben, gameId, 5);
    await adminClient().from('players').delete().eq('game_id', gameId).eq('user_id', people.Anna.id);
    await adminClient().from('games').update({ title: 'Skiurlaub 2028' }).eq('id', gameId);
    await context.setOffline(false);
    await expect(page.getByText('1 von 9 erledigt')).toBeVisible();
    await expect(notice(page)).toHaveCount(0);
    await openTab(page, 'Verlauf');
    await expect(feed(page).getByRole('listitem')).toHaveCount(2);
    await openTab(page, 'Rangliste');
    await expect(page.getByRole('list', { name: 'Rangliste' }).getByRole('listitem')).toHaveCount(3);
    await expect(page.getByRole('list', { name: 'Rangliste' })).not.toContainText('Anna');
    await openTab(page, 'Brett');
    await expect(page.getByRole('heading', { name: 'Skiurlaub 2028', exact: true })).toBeVisible();
    // „Wer war dabei?“ kennt den neuen Stand der Mitspieler auch (Prüfung zu #132, Befund G3).
    await cell(page, 3).click();
    const witness = card(page).getByLabel('Wer war dabei? (freiwillig)');
    await expect(witness).toContainText('Ben');
    await expect(witness).not.toContainText('Anna');
  });

  test('auf dem Brett von Ben lädt es ebenfalls neu', async ({ page: first, context }) => {
    const { gameId, people } = await gameWith(first, 'Carla');
    await loadWithNet(first, gameId);
    const page = await reopenOffline(first, context);
    await entry(page).click();
    await openTab(page, 'Rangliste');
    await page.getByRole('list', { name: 'Rangliste' }).getByRole('button', { name: /Ben/ }).click();
    await expect(page.getByText('0 von 9 erledigt').filter({ visible: true })).toBeVisible();
    await checkAs(people.Ben, gameId, 5);
    await context.setOffline(false);
    await expect(page.getByText('1 von 9 erledigt').filter({ visible: true })).toBeVisible();
    await expect(notice(page)).toHaveCount(0);
  });
});

test.describe('Nach dem Zurückkehren (Prüfung, Befunde 2 und 3)', () => {
  test('was beim Zurückkehren ins offene Spiel zu sehen war, ist auch ohne Netz noch da', async ({ page: first, context }) => {
    const { gameId, people } = await gameWith(first, 'Carla');
    await loadWithNet(first, gameId);
    await entry(first).click();
    await expect(first.getByText('0 von 9 erledigt')).toBeVisible();
    await checkAs(people.Ben, gameId, 5);
    await returnToApp(first);
    await openTab(first, 'Verlauf');
    await expect(feed(first).getByRole('listitem')).toHaveCount(1);
    await first.waitForTimeout(1500);
    const page = await reopenOffline(first, context);
    await entry(page).click();
    await openTab(page, 'Verlauf');
    await expect(feed(page).getByRole('listitem')).toHaveCount(1);
  });

  test('Spiel in Vorbereitung: Wer inzwischen beigetreten ist, steht nach dem Funkloch in der Liste', async ({ page: first, context }) => {
    const { gameId } = await gameWith(first, 'Tom', false);
    await entry(first).click();
    const list = first.getByRole('list', { name: 'Mitspieler' }).getByRole('listitem');
    await expect(list).toHaveCount(4);
    await context.setOffline(true);
    await expect(notice(first)).toBeVisible();
    await addPlayer(gameId, await createAccount(uniqueEmail('dora'), 'Dora'));
    await context.setOffline(false);
    await expect(notice(first)).toHaveCount(0);
    await expect(list).toHaveCount(5);
  });
});

test.describe('S50 neue Fassung der App', () => {
  test('das Netz reißt nach der Seite ab: Die gespeicherte Fassung öffnet sich, keine leere Seite (Prüfung, Befund 5)', async ({ page, context }) => {
    const server = await serveApp();
    try {
      await page.goto(server.url);
      await appSaved(page);
      server.publish('Neue Fassung');
      server.stallAssets();
      const next = await context.newPage();
      await next.goto(server.url, { waitUntil: 'commit' });
      await expect(next.getByLabel('Deine Mail-Adresse')).toBeVisible({ timeout: 10_000 });
      await expect(next).toHaveTitle('Pisten-Bingo');
    } finally {
      server.close();
    }
  });

  test('fehlt eine Datei der neuen Fassung, bleibt die alte ganz (Prüfung, Befund 6)', async ({ page, context }) => {
    const server = await serveApp();
    try {
      await page.goto(server.url);
      await appSaved(page);
      server.publish('Neue Fassung');
      server.loseScript();
      await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())!.update());
      await page.waitForTimeout(1500);
      expect(await page.evaluate(async () => (await (await caches.match('/'))!.text()).includes('Neue Fassung'))).toBe(false);
      const next = await context.newPage();
      await next.goto(server.url);
      await expect(next.getByLabel('Deine Mail-Adresse')).toBeVisible({ timeout: 10_000 });
    } finally {
      server.close();
    }
  });

  test('beim nächsten Öffnen mit Netz da, danach auch ohne Netz; keine alte bleibt hängen', async ({ page: first, context }) => {
    const server = await serveApp();
    try {
      await first.goto(server.url);
      await expect(first).toHaveTitle('Pisten-Bingo');
      await appSaved(first);
      server.publish('Neue Fassung');
      await first.close();
      const page = await context.newPage();
      await page.goto(server.url);
      await expect(page).toHaveTitle('Neue Fassung');
      await expect(page.getByLabel('Deine Mail-Adresse')).toBeVisible();
      const savedTitle = () => page.evaluate(async () => (await (await caches.match('/'))?.text())?.includes('Neue Fassung'));
      await expect.poll(savedTitle).toBe(true);
      expect(await page.evaluate(async () => (await caches.keys()).length)).toBe(1);
      await context.setOffline(true);
      await page.reload();
      await expect(page).toHaveTitle('Neue Fassung');
      await expect(page.getByLabel('Deine Mail-Adresse')).toBeVisible();
    } finally {
      server.close();
    }
  });

  test('kommt die Seite bei schwachem Netz nicht an, öffnet sich die gespeicherte Fassung', async ({ page, context }) => {
    const server = await serveApp();
    try {
      await page.goto(server.url);
      await appSaved(page);
      server.slow(30_000);
      const next = await context.newPage();
      await next.goto(server.url);
      await expect(next.getByLabel('Deine Mail-Adresse')).toBeVisible({ timeout: 10_000 });
    } finally {
      server.close();
    }
  });

  test('App lag im Hintergrund: Beim Zurückkehren auf „Meine Spiele“ kommt die neue Fassung', async ({ page }) => {
    const server = await serveApp();
    try {
      const email = uniqueEmail('carla');
      await createAccount(email, 'Carla');
      await page.goto(server.url);
      await appSaved(page);
      await page.getByLabel('Deine Mail-Adresse').fill(email);
      await button(page, 'Code schicken').click();
      await page.getByLabel('Code', { exact: true }).fill((await latestMail(email)).code);
      await button(page, 'Anmelden').click();
      await expect(hello(page, 'Carla')).toBeVisible();
      server.publish('Neue Fassung');
      // Das erste Zurückkehren holt die neue Fassung aufs Handy, das nächste zeigt sie.
      await expect(async () => {
        await returnToApp(page);
        await expect(page).toHaveTitle('Neue Fassung', { timeout: 1000 });
      }).toPass({ timeout: 20_000 });
      await expect(hello(page, 'Carla')).toBeVisible();
    } finally {
      server.close();
    }
  });
});

test.describe('V44 ohne Netz bringt jede Aktion die Meldung, nichts ändert sich', () => {
  // Abhaken, Fotos, Videos und Anfragen warten seit #41 auf dem Handy (warteschlange.spec.ts).
  test('Carla: zurücknehmen, bestätigen, ablehnen, austreten', async ({ page: first, context }) => {
    const { gameId, people } = await gameWith(first, 'Carla');
    await checkFor(gameId, people.Carla.id, [4]);
    const asked = await people.Ben.client.rpc('request_confirmation', {
      task: await taskId(gameId, 3),
      witness: null,
      phone_time: new Date().toISOString(),
    });
    expect(asked.error).toBeNull();
    await loadWithNet(first, gameId);
    const page = await reopenOffline(first, context);
    await entry(page).click();

    await unfoldRequests(page);
    const request = section(page, 'Bitte bestätigen');
    await request.getByRole('button', { name: 'Bestätigen' }).click();
    await expect(request.getByRole('alert')).toHaveText(OFFLINE);
    await request.getByRole('button', { name: 'Ablehnen' }).click();
    await request.getByRole('button', { name: 'Ablehnen' }).click();
    await expect(request.getByRole('alert')).toHaveText(OFFLINE);

    await cell(page, 4).click();
    await button(page, 'Doch nicht erledigt').click();
    await button(page, 'Zurücknehmen').click();
    await expect(card(page).getByRole('alert')).toHaveText(OFFLINE);
    await button(page, 'Schließen').click();
    await expect(page.getByText('1 von 9 erledigt')).toBeVisible();

    await openSettings(page);
    page.once('dialog', (dialog) => void dialog.accept());
    await button(page, 'Austreten').click();
    await expect(page.getByText(OFFLINE).last()).toBeVisible();

    expect(await checkedCount(gameId, people.Carla.id)).toBe(1);
    const { data } = await adminClient().from('confirmation_requests').select('user_id, status').eq('game_id', gameId);
    expect(data).toEqual([{ user_id: people.Ben.id, status: 'open' }]);
    const players = await adminClient().from('players').select('user_id').eq('game_id', gameId);
    expect(players.data).toHaveLength(4);
  });

  test('Tom: Foto ersetzen, Ben entfernen, Spiel beenden, beitreten, anlegen', async ({ page: first, context }) => {
    const { gameId, people } = await gameWith(first, 'Tom');
    const file = { name: 'foto.jpg', mimeType: 'image/jpeg', buffer: await cameraPhoto(first, 'seagreen', 800, 600) };
    await entry(first).click();
    await cell(first, 1).click();
    const [chooser] = await Promise.all([first.waitForEvent('filechooser'), button(first, 'Foto hinzufügen').click()]);
    await chooser.setFiles(file);
    await expect(cell(first, 1)).toHaveAccessibleName(/erledigt/);
    await loadWithNet(first, gameId);
    const evidence = async () => (await adminClient().from('evidence').select('path').eq('game_id', gameId)).data;
    const before = await evidence();
    const page = await reopenOffline(first, context);
    await entry(page).click();
    await cell(page, 1).click();
    const [again] = await Promise.all([page.waitForEvent('filechooser'), button(page, 'Foto ersetzen').click()]);
    await again.setFiles(file);
    await expect(card(page).getByRole('alert')).toHaveText(OFFLINE);
    await button(page, 'Schließen').click();
    page.on('dialog', (dialog) => void dialog.accept());
    await openSettings(page);
    await page.getByRole('button', { name: 'Ben entfernen' }).click();
    await expect(page.getByText(OFFLINE)).toBeVisible();
    await button(page, 'Spiel beenden').click();
    await button(page, 'Beenden').click();
    await expect(card(page).getByRole('alert')).toHaveText(OFFLINE);
    await button(page, 'Abbrechen').click();
    await closeSettings(page);
    await button(page, 'Zurück').click();
    await button(page, 'Spiel beitreten').click();
    await page.getByLabel('Code', { exact: true }).fill('K7M3PX');
    await button(page, 'Weiter').click();
    await expect(page.getByText(OFFLINE)).toBeVisible();
    // Von der Einladungsseite erst zurück zum Code, dann zu „Meine Spiele“.
    await button(page, 'Zurück').click();
    await expect(page.getByLabel('Code', { exact: true })).toBeVisible();
    await button(page, 'Zurück').click();
    await button(page, 'Neues Spiel').click();
    await page.getByLabel('Titel').fill('Ohne Netz angelegt');
    await button(page, 'Spiel anlegen').click();
    await expect(page.getByRole('alert')).toHaveText(OFFLINE);

    expect(await evidence()).toEqual(before);
    const { data: created } = await adminClient().from('games').select('id').eq('creator_id', people.Tom.id);
    expect(created).toEqual([{ id: gameId }]);
    const { data: game } = await adminClient().from('games').select('ended_at').eq('id', gameId).single();
    expect(game).toEqual({ ended_at: null });
    const { data: ben } = await adminClient().from('players').select('user_id').eq('game_id', gameId).eq('user_id', people.Ben.id);
    expect(ben).toHaveLength(1);
  });
});

test.describe('V45 nach dem Abmelden liegt nichts mehr auf dem Handy', () => {
  test('mit Netz abgemeldet, ohne Netz geöffnet: nur die Anmeldung', async ({ page: first, context }) => {
    const { gameId } = await gameWith(first, 'Carla');
    await loadWithNet(first, gameId);
    await openProfile(first);
    await button(first, 'Abmelden').click();
    await expect(first.getByLabel('Deine Mail-Adresse')).toBeVisible();
    expect(await savedKeys(first)).toEqual([]);
    const page = await reopenOffline(first, context);
    await expect(page.getByLabel('Deine Mail-Adresse')).toBeVisible();
    await expect(page.getByText('Skiurlaub')).toHaveCount(0);
    await expect(notice(page)).toHaveText(NOTHING_LOADED);
  });

  test('ohne Netz und mit abgelaufener Anmeldung abgemeldet: sofort weg, auch nach dem Neuöffnen', async ({ page: first, context }) => {
    const { gameId } = await gameWith(first, 'Carla');
    await loadWithNet(first, gameId);
    await expireSession(first);
    const page = await reopenOffline(first, context);
    await openProfile(page);
    await button(page, 'Abmelden').click();
    await expect(page.getByLabel('Deine Mail-Adresse')).toBeVisible({ timeout: 2000 });
    expect(await savedKeys(page)).toEqual([]);
    // Wer die App kurz danach schließt, ist beim nächsten Öffnen trotzdem abgemeldet.
    await page.waitForTimeout(2000);
    const next = await reopenOffline(page, context);
    await expect(next.getByLabel('Deine Mail-Adresse')).toBeVisible();
    await context.setOffline(false);
    await next.reload();
    await expect(next.getByLabel('Deine Mail-Adresse')).toBeVisible();
  });

  test('ein anderes Konto auf demselben Handy sieht nichts vom vorigen', async ({ page: first, context }) => {
    const { gameId } = await gameWith(first, 'Carla');
    await loadWithNet(first, gameId);
    await openProfile(first);
    await button(first, 'Abmelden').click();
    await expect(first.getByLabel('Deine Mail-Adresse')).toBeVisible();
    const email = uniqueEmail('anna');
    await createAccount(email, 'Anna');
    await signIn(first, email, 'Anna');
    await expect(first.getByText(/Noch keine Spiele/)).toBeVisible();
    const page = await reopenOffline(first, context);
    await expect(hello(page, 'Anna')).toBeVisible();
    await expect(page.getByText(/Noch keine Spiele/)).toBeVisible();
    expect((await savedKeys(page)).filter((key) => key.includes(gameId))).toEqual([]);
  });

  test('Konto gelöscht: Beim nächsten Öffnen mit Netz ist der Stand weg', async ({ page, context }) => {
    const { gameId, people } = await gameWith(page, 'Carla');
    await loadWithNet(page, gameId);
    await adminClient().auth.admin.deleteUser(people.Carla.id);
    await expireSession(page);
    const next = await context.newPage();
    await next.goto('/');
    await expect(next.getByLabel('Deine Mail-Adresse')).toBeVisible();
    expect(await savedKeys(next)).toEqual([]);
  });
});

test.describe('G33 noch nie mit Netz geladen', () => {
  test('App liegt auf dem Handy, angemeldet war noch niemand', async ({ page: first, context }) => {
    await first.goto('/');
    await appSaved(first);
    const page = await reopenOffline(first, context);
    await expect(notice(page)).toHaveText(NOTHING_LOADED);
  });

  test('angemeldet, aber ohne gespeicherten Stand; mit Netz geht es von selbst weiter', async ({ page: first, context }) => {
    const { gameId } = await gameWith(first, 'Carla');
    await loadWithNet(first, gameId);
    await first.evaluate(() => {
      for (const key of Object.keys(localStorage)) if (key.startsWith('bingo.saved.')) localStorage.removeItem(key);
    });
    const page = await reopenOffline(first, context);
    await expect(notice(page)).toHaveText(NOTHING_LOADED);
    await context.setOffline(false);
    await expect(entry(page)).toBeVisible({ timeout: 10_000 });
    await expect(notice(page)).toHaveCount(0);
  });
});

test.describe('G34 Fotos und Videos ohne Netz', () => {
  test('graue Fläche „Ohne Netz nicht verfügbar“ im Verlauf und auf der Karte; mit Netz sind sie wieder da', async ({
    page: first,
    context,
  }) => {
    const { gameId, people } = await gameWith(first, 'Carla');
    const jpeg = new Blob([new Uint8Array(await cameraPhoto(first, 'steelblue', 640, 480))], { type: 'image/jpeg' });
    const upload = async (number: number, bucket: string, ending: string, file: Blob) => {
      const path = `${gameId}/${people.Ben.id}/${await taskId(gameId, number)}/${randomUUID()}.${ending}`;
      const { error } = await people.Ben.client.storage.from(bucket).upload(path, file);
      if (error) throw error;
      return path;
    };
    const photo = await upload(1, 'evidence', 'jpg', jpeg);
    const now = new Date().toISOString();
    const added = await people.Ben.client.rpc('add_photo', { task: await taskId(gameId, 1), photo, replaces: null, phone_time: now });
    expect(added.error).toBeNull();
    const video = await upload(2, 'evidence-videos', 'mp4', new Blob([new Uint8Array(64)], { type: 'video/mp4' }));
    const thumbnail = video.replace('.mp4', '.thumb.jpg');
    expect((await people.Ben.client.storage.from('evidence').upload(thumbnail, jpeg)).error).toBeNull();
    const filmed = await people.Ben.client.rpc('add_video', { task: await taskId(gameId, 2), video, seconds: 7, replaces: null, phone_time: now });
    expect(filmed.error).toBeNull();
    await loadWithNet(first, gameId);
    await entry(first).click();
    await openTab(first, 'Verlauf');
    await expect(feed(first).getByRole('img')).toHaveCount(2);

    const page = await reopenOffline(first, context);
    await entry(page).click();
    await openTab(page, 'Verlauf');
    await expect(feed(page).getByText(NO_EVIDENCE)).toHaveCount(2);
    await openTab(page, 'Rangliste');
    await page.getByRole('list', { name: 'Rangliste' }).getByRole('button', { name: /Ben/ }).click();
    await cell(page, 1).click();
    await expect(card(page).getByText(NO_EVIDENCE)).toBeVisible();
    // Auf dem Handy liegen nur die Dateien der App, keine Fotos oder Videos.
    const files = await page.evaluate(async () => {
      const names = await caches.keys();
      const requests = await Promise.all(names.map(async (name) => (await caches.open(name)).keys()));
      return requests.flat().map((request) => new URL(request.url).pathname);
    });
    expect(files.filter((path) => path.includes('storage') || path.includes('evidence'))).toEqual([]);

    await context.setOffline(false);
    await expect(card(page).getByRole('img')).toBeVisible();
  });
});

test.describe('G35 Carla wurde entfernt, während sie offline war', () => {
  const removeCarla = async ({ gameId, people }: Game) => {
    const { error } = await people.Tom.client.rpc('remove_player', { game: gameId, player: people.Carla.id });
    if (error) throw error;
  };

  test('ohne Netz der alte Stand; beim nächsten Öffnen mit Netz die Meldung, einmal, und der Stand ist gelöscht', async ({
    page: first,
    context,
  }) => {
    const game = await gameWith(first, 'Carla');
    await loadWithNet(first, game.gameId);
    const offline = await reopenOffline(first, context);
    await removeCarla(game);
    await expect(entry(offline)).toBeVisible();
    await offline.close();
    await context.setOffline(false);
    const page = await context.newPage();
    await page.goto('/');
    await expect(page.getByRole('alert')).toContainText(REMOVED);
    await expect(page.getByRole('alert')).toContainText('Skiurlaub 2027');
    await expect(entry(page)).toHaveCount(0);
    expect((await savedKeys(page)).filter((key) => key.includes(game.gameId))).toEqual([]);
    await page.reload();
    await expect(page.getByText(/Noch keine Spiele/)).toBeVisible();
    await expect(page.getByText(REMOVED)).toHaveCount(0);
  });

  test('das Spiel ist gerade offen, das Netz kommt zurück: „Meine Spiele“ mit der Meldung', async ({ page: first, context }) => {
    const game = await gameWith(first, 'Carla');
    await loadWithNet(first, game.gameId);
    const page = await reopenOffline(first, context);
    await entry(page).click();
    await expect(page.getByText('0 von 9 erledigt')).toBeVisible();
    await removeCarla(game);
    await context.setOffline(false);
    await expect(page.getByRole('alert').filter({ hasText: REMOVED })).toBeVisible();
    await expect(page.getByText(/Noch keine Spiele/)).toBeVisible();
  });

  test('auf dem zweiten Handy selbst ausgetreten: Der Stand ist weg, ohne die Meldung', async ({ page: first, context }) => {
    const { gameId, people } = await gameWith(first, 'Carla');
    await loadWithNet(first, gameId);
    await adminClient().from('players').delete().eq('game_id', gameId).eq('user_id', people.Carla.id);
    const page = await context.newPage();
    await page.goto('/');
    await expect(page.getByText(/Noch keine Spiele/)).toBeVisible();
    await expect(page.getByText(REMOVED)).toHaveCount(0);
    await expect.poll(async () => (await savedKeys(page)).filter((key) => key.includes(gameId))).toEqual([]);
  });
});
