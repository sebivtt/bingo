// Mitteilungen bei Bestätigungsanfragen und Bingos (Issue #118, Szenarien S80–S82, G58, G69, G70, G74): Frage auf der
// Startseite, die drei Schalter und was ein Tipp auf eine Anfrage zeigt. In iPhone-Größe gegen die lokale Supabase; Zustimmung
// und Zustelladresse sind nachgestellt (tests/support/iphone.ts). Tom, Anna, Ben, Carla und alle Adressen sind erfunden.
import { expect, test, type Page } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ownersOf, signIn, stored, useIphone } from '../support/iphone';
import { addPlayer, addTasks, adminClient, createAccount, createGameFor, endGame, fullBoard, signedInClient, startGame, uniqueEmail } from '../support/local-supabase';
import { unfoldRequests } from '../support/folds';
import { closeSettings, openSettings } from '../support/settings';
import { openProfile } from '../support/profile';

const QUESTION = 'Mitteilungen aufs Handy, wenn dich jemand um Bestätigung bittet oder jemand ein Bingo hat?';
const ON = 'Auf diesem Gerät eingeschaltet.';

const question = (page: Page) => page.getByRole('region', { name: QUESTION });
const button = (page: Page, name: 'Einschalten' | 'Später') => question(page).getByRole('button', { name, exact: true });
const section = (page: Page) => page.getByRole('region', { name: 'Meine Mitteilungen' });
const toConfirm = (page: Page) => page.getByRole('region', { name: 'Bitte bestätigen' });
const openGame = (page: Page) => page.getByRole('button', { name: /^Skiurlaub 2027/ }).click();

/** `client` meldet erst beim Aufruf an der App vorbei an: Danach gäbe es eine Minute lang keinen Code per Mail. */
type Person = { id: string; email: string; client: () => Promise<SupabaseClient> };

async function person(name: string): Promise<Person> {
  const email = uniqueEmail(name.toLowerCase());
  return { id: await createAccount(email, name), email, client: () => signedInClient(email) };
}

/** Toms laufendes 3×3-Spiel mit Anna, Ben und Carla; das erste Feld verlangt eine Bestätigung. */
async function runningGame() {
  const [tom, anna, ben, carla] = await Promise.all(['Tom', 'Anna', 'Ben', 'Carla'].map(person)) as [Person, Person, Person, Person];
  const gameId = await createGameFor(tom.id, { size: 3, title: 'Skiurlaub 2027', shuffle_per_player: false });
  const tasks = fullBoard(3);
  tasks[0] = { ...tasks[0]!, text: 'Als Erster am Lift', proof_types: ['confirmation'] };
  await addTasks(gameId, tasks);
  for (const { id } of [anna, ben, carla]) await addPlayer(gameId, id);
  await startGame(gameId);
  return { gameId, tom, anna, ben, carla };
}

/** Anna bittet um Bestätigung; `path` ist, wohin die Mitteilung führt. */
async function ask(gameId: string, anna: Person) {
  const { data: task } = await adminClient().from('tasks').select('id').eq('game_id', gameId).eq('text', 'Als Erster am Lift').single();
  const { data, error } = await (await anna.client()).rpc('request_confirmation', { task: task!.id });
  if (error) throw error;
  return { request: data as string, path: `/spiel/${gameId}/anfrage/${data as string}` };
}

async function openApp(page: Page, { email }: Person, name: string) {
  await page.goto('/');
  await signIn(page, email, name);
}

/** Meldet über den Link aus der Mail an, auch wenn es gerade erst einen Code gab. */
async function openWithLink(page: Page, { email }: Person) {
  const { data } = await adminClient().auth.admin.generateLink({ type: 'magiclink', email });
  await page.goto(`/?token_hash=${data.properties!.hashed_token}`);
}

test.describe('Frage auf der Startseite', () => {
  test('S81 „Einschalten“ fragt das iPhone, trägt das Gerät ein, und die Frage kommt nicht wieder', async ({ page }) => {
    const phone = await useIphone(page);
    const { carla } = await runningGame();
    await openApp(page, carla, 'Carla');
    await expect(question(page)).toBeVisible();
    expect(await stored(page, 'asked')).toBeNull();
    await button(page, 'Einschalten').click();
    await expect(question(page)).toHaveCount(0);
    expect(await stored(page, 'asked')).toBe('1');
    expect(await ownersOf(phone.endpoint)).toEqual([carla.id]);
    await openGame(page);
    await openSettings(page);
    await expect(section(page).getByText(ON)).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Hallo Carla' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Skiurlaub 2027/ })).toBeVisible();
    await expect(question(page)).toHaveCount(0);
  });

  test('G74 „Später“ schließt sie für immer; einschalten geht danach im Spiel', async ({ page }) => {
    const phone = await useIphone(page);
    const { carla } = await runningGame();
    await openApp(page, carla, 'Carla');
    await button(page, 'Später').click();
    await expect(question(page)).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('button', { name: /^Skiurlaub 2027/ })).toBeVisible();
    await expect(question(page)).toHaveCount(0);
    expect(await stored(page, 'asked')).toBeNull();
    expect(await ownersOf(phone.endpoint)).toEqual([]);
    await openGame(page);
    await openSettings(page);
    await section(page).getByRole('button', { name: 'Mitteilungen einschalten' }).click();
    await expect(section(page).getByText(ON)).toBeVisible();
  });

  test('G74 ein „Nein“ im Fenster des iPhones ist auch eine Antwort', async ({ page }) => {
    await useIphone(page, { answer: 'denied' });
    const { carla } = await runningGame();
    await openApp(page, carla, 'Carla');
    await button(page, 'Einschalten').click();
    await expect(question(page)).toHaveCount(0);
  });

  test('G74 ohne Netz bleibt sie mit Meldung stehen und klappt danach', async ({ page, context }) => {
    await useIphone(page);
    const { carla } = await runningGame();
    await openApp(page, carla, 'Carla');
    await expect(question(page)).toBeVisible();
    await context.setOffline(true);
    await button(page, 'Einschalten').click();
    await expect(question(page).getByRole('alert')).toHaveText('Keine Verbindung. Versuch es gleich noch einmal.');
    await context.setOffline(false);
    await button(page, 'Einschalten').click();
    await expect(question(page)).toHaveCount(0);
  });

  test('G74 wer sich danach auf demselben iPhone anmeldet, wird selbst gefragt', async ({ page }) => {
    await useIphone(page);
    const { ben, carla } = await runningGame();
    await openApp(page, carla, 'Carla');
    await button(page, 'Später').click();
    await openProfile(page);
    await page.getByRole('button', { name: 'Abmelden' }).click();
    await signIn(page, ben.email, 'Ben');
    await button(page, 'Später').click();
    // Prüfung, Befund G2: Carla hat schon geantwortet und wird nicht noch einmal gefragt.
    await openWithLink(page, carla);
    await expect(page.getByRole('button', { name: /^Skiurlaub 2027/ })).toBeVisible();
    await expect(question(page)).toHaveCount(0);
  });

  test('G74 ohne Spiel kommt sie nicht', async ({ page }) => {
    await useIphone(page);
    await openApp(page, await person('Dana'), 'Dana');
    await expect(page.getByText('Noch keine Spiele.')).toBeVisible();
    await expect(question(page)).toHaveCount(0);
  });

  test('G74 nur mit einem beendeten Spiel kommt sie nicht', async ({ page }) => {
    await useIphone(page);
    const { gameId, carla } = await runningGame();
    await endGame(gameId, 2);
    await openApp(page, carla, 'Carla');
    await expect(page.getByRole('button', { name: /^Skiurlaub 2027/ })).toBeVisible();
    await expect(question(page)).toHaveCount(0);
  });

  test('G74 in Safari kommt sie nicht, dort steht der Hinweis zum Home-Bildschirm', async ({ page }) => {
    await useIphone(page, { standalone: false });
    const { carla } = await runningGame();
    await openApp(page, carla, 'Carla');
    await expect(page.getByRole('button', { name: /^Skiurlaub 2027/ })).toBeVisible();
    await expect(question(page)).toHaveCount(0);
  });
});

test.describe('ohne Service Worker, damit der Test Antworten austauschen kann', () => {
  test.use({ serviceWorkers: 'block' });

  test('ohne hinterlegten Schlüssel oder bei einer Störung fehlt nur die Frage, nicht die Startseite', async ({ page }) => {
    await useIphone(page);
    const { carla } = await runningGame();
    await page.route('**/rpc/my_notifications', (route) => route.fulfill({ json: [{ public_key: null, on_start: true, on_request: true, on_bingo: true }] }));
    await openApp(page, carla, 'Carla');
    await expect(page.getByRole('button', { name: /^Skiurlaub 2027/ })).toBeVisible();
    await expect(question(page)).toHaveCount(0);
    await page.route('**/rpc/my_notifications', (route) => route.fulfill({ status: 500, json: { code: 'XX000', message: 'gestört' } }));
    await page.reload();
    await expect(page.getByRole('button', { name: /^Skiurlaub 2027/ })).toBeVisible();
    await expect(question(page)).toHaveCount(0);
  });

  test('bleibt nur die Abfrage dazu hängen, stehen die Spiele trotzdem gleich da (Prüfung, Befund M2)', async ({ page }) => {
    await useIphone(page);
    const { carla } = await runningGame();
    await page.route('**/rpc/my_notifications', () => undefined);
    await openApp(page, carla, 'Carla');
    await expect(page.getByRole('button', { name: /^Skiurlaub 2027/ })).toBeVisible({ timeout: 3000 });
    await expect(question(page)).toHaveCount(0);
  });

  test('wer im Spiel eingeschaltet hat, wird auf der Startseite nicht mehr gefragt, und sie fragt auch nicht mehr nach (Prüfung, Befund M2)', async ({ page }) => {
    await useIphone(page);
    await page.addInitScript(() => {
      const registration = Object.create(ServiceWorkerRegistration.prototype) as ServiceWorkerRegistration;
      Object.defineProperty(navigator.serviceWorker, 'getRegistration', { value: async () => registration });
      Object.defineProperty(navigator.serviceWorker, 'ready', { value: Promise.resolve(registration) });
    });
    const { carla } = await runningGame();
    await openApp(page, carla, 'Carla');
    await openGame(page);
    await openSettings(page);
    await section(page).getByRole('button', { name: 'Mitteilungen einschalten' }).click();
    await expect(section(page).getByText(ON)).toBeVisible();
    await closeSettings(page);
    await page.getByRole('button', { name: 'Zurück' }).click();
    await expect(page.getByRole('button', { name: /^Skiurlaub 2027/ })).toBeVisible();
    await expect.poll(() => page.evaluate((id) => Object.entries(localStorage).some((entry) => entry.join().includes('question') && entry.join().includes(id)), carla.id)).toBe(true);
    await expect(question(page)).toHaveCount(0);
  });
});

test('S80 drei Schalter, alle an; „Bingos“ aus bleibt nach dem Neuladen aus, die anderen bleiben an', async ({ page }) => {
  const { carla } = await runningGame();
  await openApp(page, carla, 'Carla');
  await openGame(page);
  await openSettings(page);
  const names = ['Bestätigungsanfragen', 'Bingos', 'Spielstart'];
  const control = (name: string) => section(page).getByRole('switch', { name, exact: true });
  await expect(section(page).getByRole('switch')).toHaveCount(3);
  for (const name of names) await expect(control(name)).toBeChecked();
  await control('Bingos').click();
  await expect(control('Bingos')).not.toBeChecked();
  await expect(control('Bingos')).toBeEnabled();
  await page.reload();
  await openGame(page);
  await openSettings(page);
  await expect(control('Bingos')).not.toBeChecked();
  for (const name of ['Bestätigungsanfragen', 'Spielstart']) await expect(control(name)).toBeChecked();
});

test('G70 „Meine Mitteilungen“ steht nach dem Beenden noch da, nach der Nachfrist nicht mehr', async ({ page }) => {
  const { gameId, tom, carla } = await runningGame();
  expect((await (await tom.client()).rpc('end_game', { game: gameId })).error).toBeNull();
  await openApp(page, carla, 'Carla');
  await openGame(page);
  await openSettings(page);
  await expect(section(page)).toBeVisible();
  await endGame(gameId, 2);
  await page.reload();
  await openGame(page);
  await expect(page.getByText('Endstand')).toBeVisible();
  await openSettings(page);
  await expect(section(page)).toHaveCount(0);
});

test.describe('Tipp auf eine Bestätigungsanfrage', () => {
  /** Ben ist angemeldet; Annas Anfrage wartet. */
  async function benAsked(page: Page) {
    const game = await runningGame();
    const asked = await ask(game.gameId, game.anna);
    await openApp(page, game.ben, 'Ben');
    return { ...game, ...asked };
  }

  /** So meldet es der Service Worker, wenn die App offen ist (public/sw.js). */
  const tapWhileOpen = (page: Page, path: string) =>
    page.evaluate((open) => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { open } })), path);

  test('S82 bei geschlossener App öffnet sie das Spiel mit „Bitte bestätigen“ im Bild; Neuladen führt wieder zur Startseite', async ({ page }) => {
    const { path } = await benAsked(page);
    await page.goto(path);
    await expect(page.getByRole('heading', { name: 'Skiurlaub 2027', exact: true })).toBeVisible();
    await expect(toConfirm(page).getByText('Anna sagt: ‚Als Erster am Lift‘ geschafft. Stimmt das?')).toBeInViewport();
    await expect(toConfirm(page).getByRole('alert')).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Hallo Ben' })).toBeVisible();
  });

  test('S82 abgemeldet geht es nach der Anmeldung dorthin', async ({ page }) => {
    const { gameId, anna, ben } = await runningGame();
    const { path } = await ask(gameId, anna);
    await page.goto(path);
    await page.getByLabel('Deine Mail-Adresse').waitFor();
    await openAppAt(page, ben);
    await expect(toConfirm(page).getByText('Anna sagt: ‚Als Erster am Lift‘ geschafft. Stimmt das?')).toBeVisible();
  });

  test('G58 bei offener App: zurückgezogen steht im selben Abschnitt', async ({ page }) => {
    const { anna, request, path } = await benAsked(page);
    expect((await (await anna.client()).rpc('withdraw_request', { request })).error).toBeNull();
    await tapWhileOpen(page, path);
    await expect(toConfirm(page).getByRole('alert')).toHaveText('Die Anfrage wurde zurückgezogen.');
    await expect(toConfirm(page).getByRole('alert')).toBeInViewport();
  });

  test('G69 Carla war schneller: „Carla hat schon bestätigt.“; ein zweiter Tipp zeigt es wieder', async ({ page }) => {
    const { carla, request, path } = await benAsked(page);
    expect((await (await carla.client()).rpc('answer_request', { request, confirm: true })).error).toBeNull();
    for (let tap = 0; tap < 2; tap += 1) {
      await tapWhileOpen(page, path);
      await expect(toConfirm(page).getByRole('alert')).toHaveText('Carla hat schon bestätigt.');
    }
  });

  test('G69 hat Ben selbst schon bestätigt, steht dort nichts mehr', async ({ page }) => {
    const { ben, request, path } = await benAsked(page);
    expect((await (await ben.client()).rpc('answer_request', { request, confirm: true })).error).toBeNull();
    const answered = page.waitForResponse(/rpc\/check_request/);
    await tapWhileOpen(page, path);
    await answered;
    await expect(page.getByTestId('brett')).toBeVisible();
    await expect(toConfirm(page)).toHaveCount(0);
  });

  test('ohne Netz getippt: Was aus der Anfrage wurde, steht da, sobald das Netz zurück ist (Prüfung, Befund M1)', async ({ page, context }) => {
    const { anna, request, path } = await benAsked(page);
    await openGame(page);
    await unfoldRequests(page);
    await expect(toConfirm(page).getByText('Anna sagt: ‚Als Erster am Lift‘ geschafft. Stimmt das?')).toBeVisible();
    await context.setOffline(true);
    await tapWhileOpen(page, path);
    await expect(toConfirm(page).getByText('Anna sagt: ‚Als Erster am Lift‘ geschafft. Stimmt das?')).toBeVisible();
    expect((await (await anna.client()).rpc('withdraw_request', { request })).error).toBeNull();
    await context.setOffline(false);
    await expect(toConfirm(page).getByRole('alert')).toHaveText('Die Anfrage wurde zurückgezogen.', { timeout: 20_000 });
  });

  test('ohne Netz getippt, und der gespeicherte Stand kennt die Anfrage noch nicht: Danach steht sie im Bild (Prüfung, Befund M1)', async ({ page, context }) => {
    const { gameId, anna, ben } = await runningGame();
    await openApp(page, ben, 'Ben');
    await openGame(page);
    await expect(page.getByTestId('brett')).toBeVisible();
    const { path } = await ask(gameId, anna);
    await context.setOffline(true);
    await tapWhileOpen(page, path);
    await expect(page.getByTestId('brett')).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await context.setOffline(false);
    await expect(toConfirm(page).getByText('Anna sagt: ‚Als Erster am Lift‘ geschafft. Stimmt das?')).toBeInViewport({ timeout: 20_000 });
  });

  /** Wie `openApp`, aber danach steht das Spiel da statt der Startseite. */
  async function openAppAt(page: Page, person: Person) {
    await openWithLink(page, person);
    await expect(page.getByRole('heading', { name: 'Skiurlaub 2027', exact: true })).toBeVisible();
  }
});
