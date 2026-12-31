// Ohne Netz: Haken, Fotos, Videos und Anfragen warten auf dem Handy (Issue #41, Szenarien S51–S59, V46, V47, G36–G43,
// M19, M20), in iPhone-Größe mit WebKit gegen die lokale Supabase. Tom (Ersteller), Ben, Carla, alle Adressen, Aufgaben,
// Fotos und Videos sind erfunden, auch die Kamera. Die mit `@chromium` markierten Tests laufen zusätzlich mit Chromium.
// Was der Server annimmt und was nicht, prüft tests/db/nachfrist.test.ts.
import { expect, test, type BrowserContext, type Page, type Route } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fakeCamera } from '../support/camera';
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
import { needsRecording } from '../support/video-support';
import {
  answerPersist,
  cancelSharing,
  fakeShareMenu,
  fillPhone,
  persistAsked,
  sharedFiles,
  waitingOnPhone,
} from '../support/waiting';
import { openTab } from '../support/tabs';
import { openProfile } from '../support/profile';

const RUECKWAERTS = 'Rückwärts fahren';
const KOPFSTAND = 'Kopfstand mit Skiern';
const WAITS = 'Wartet auf Netz. Wird automatisch gesendet, sobald du Empfang hast und die App offen ist.';
/** Erledigt und gesendet; dahinter nennt die Vorlesefunktion noch den Nachweis. */
const DONE = /, erledigt(?!, wartet)/;
const PHOTO = 1;
const VIDEO = 2;
const REQUEST = 3;
const PHOTO_OR_REQUEST = 7;

type Person = { id: string; client: SupabaseClient };
type Game = { gameId: string; tom: Person; ben: Person; carla: Person };

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const board = (page: Page) => page.getByTestId('brett').filter({ visible: true });
const cell = (page: Page, number: number) => board(page).getByRole('button', { name: new RegExp(`^Feld ${number}:`) });
const card = (page: Page) => page.getByRole('dialog');
const gameEntry = (page: Page) => page.getByRole('button', { name: /^Skiurlaub 2027/ });
/** Der Streifen oben, der sagt, was wartet und was gerade gesendet wird. */
const queue = (page: Page) => page.getByTestId('warteschlange').filter({ visible: true });
/** Die Meldungen zu Einträgen, die nicht angenommen wurden oder nicht hinausgehen. */
const news = (page: Page) => page.getByTestId('warteschlange-meldung').filter({ visible: true });

async function account(name: string): Promise<Person> {
  const email = uniqueEmail(name.toLowerCase());
  const id = await createAccount(email, name);
  return { id, client: await signedInClient(email) };
}

/**
 * 3×3-Spiel von Tom mit Ben und Carla, vor einer Stunde gestartet, geöffnet und samt Stand auf Carlas Handy. Feld 1 verlangt ein Foto,
 * 2 ein Video, 3 eine Bestätigung, 7 Foto oder Bestätigung, der Rest nichts; Feld 4 heißt „Rückwärts fahren“.
 */
async function carlaInGame(page: Page, { started = true } = {}): Promise<Game> {
  const email = uniqueEmail('carla');
  const [tom, ben, carlaId] = await Promise.all([account('Tom'), account('Ben'), createAccount(email, 'Carla')]);
  const gameId = await createGameFor(tom.id, { size: 3, shuffle_per_player: false });
  const proofs: Record<number, string[]> = { 1: ['photo'], 2: ['video'], 3: ['confirmation'], 7: ['photo', 'confirmation'] };
  const texts: Record<number, string> = { 1: KOPFSTAND, 4: RUECKWAERTS };
  await addTasks(
    gameId,
    fullBoard(3).map((task, index) => ({ ...task, text: texts[index + 1] ?? task.text, proof_types: proofs[index + 1] ?? ['none'] })),
  );
  for (const id of [ben.id, carlaId]) await addPlayer(gameId, id);
  if (started) {
    await startGame(gameId);
    await adminClient().from('games').update({ started_at: minutesAgo(60) }).eq('id', gameId);
  }
  await page.goto('/');
  await page.getByLabel('Deine Mail-Adresse').fill(email);
  await button(page, 'Code schicken').click();
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(email)).code);
  await button(page, 'Anmelden').click();
  await expect(gameEntry(page)).toBeVisible();
  // Erst nach der Anmeldung in der App: Zwei Codes in einer Sekunde lehnt der Server ab.
  const carla = { id: carlaId, client: await signedInClient(email) };
  await expect.poll(() => page.evaluate((id) => localStorage.getItem(`bingo.saved.game.${id}`) !== null, gameId)).toBe(true);
  await gameEntry(page).click();
  if (started) await expect(page.getByText('0 von 9 erledigt')).toBeVisible();
  return { gameId, tom, ben, carla };
}

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

async function taskId(gameId: string, number: number): Promise<string> {
  const { data, error } = await adminClient()
    .from('tasks')
    .select('id')
    .eq('game_id', gameId)
    .eq('row_index', Math.floor((number - 1) / 3))
    .eq('column_index', (number - 1) % 3)
    .single();
  if (error) throw error;
  return (data as { id: string }).id;
}

/** Seit wann ein Feld auf dem Server erledigt ist. */
async function checkedAt({ gameId, carla }: Game, number: number, person = carla): Promise<string | null> {
  const { data } = await adminClient().from('board_cells').select('checked_at').eq('user_id', person.id).eq('task_id', await taskId(gameId, number)).single();
  return (data as { checked_at: string | null }).checked_at;
}

async function requestsOf(gameId: string): Promise<{ status: string; requested_at: string }[]> {
  const { data } = await adminClient().from('confirmation_requests').select('status, requested_at').eq('game_id', gameId);
  return (data ?? []) as { status: string; requested_at: string }[];
}

/** Carlas Dateien im Speicher, Vorschaubilder eingeschlossen. */
async function filesOf({ gameId, carla }: Game): Promise<string[]> {
  const inBucket = async (bucket: string) => {
    const storage = adminClient().storage.from(bucket);
    const folder = `${gameId}/${carla.id}`;
    const tasks = (await storage.list(folder)).data ?? [];
    return (await Promise.all(tasks.map(async ({ name }) => ((await storage.list(`${folder}/${name}`)).data ?? []).map((file) => `${name}/${file.name}`)))).flat();
  };
  return [...(await inBucket('evidence')), ...(await inBucket('evidence-videos'))];
}

const check = async (page: Page, number: number) => {
  await cell(page, number).click();
  await button(page, 'Erledigt').click();
  await expect(card(page)).toHaveCount(0);
};

const photoFile = async (page: Page, color = 'seagreen') => ({ name: 'foto.jpg', mimeType: 'image/jpeg', buffer: await cameraPhoto(page, color, 800, 600) });

/** Wählt auf der offenen Karte ein Foto aus. */
async function choosePhoto(page: Page, label = 'Foto hinzufügen', color?: string) {
  const file = await photoFile(page, color);
  const chooser = page.waitForEvent('filechooser');
  await button(page, label).click();
  await (await chooser).setFiles(file);
}

const addPhoto = async (page: Page, number = PHOTO) => {
  await cell(page, number).click();
  await choosePhoto(page);
  await expect(card(page)).toHaveCount(0);
};

const ask = async (page: Page, number = REQUEST) => {
  await cell(page, number).click();
  await button(page, 'Um Bestätigung bitten').click();
  await expect(card(page)).toHaveCount(0);
};

/** Wartet, bis die App selbst auf dem Handy liegt; dann lässt sie sich ohne Netz neu öffnen. */
async function appSaved(page: Page) {
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await expect.poll(() => page.evaluate(async () => (await caches.match('/')) !== undefined)).toBe(true);
}

/** Schließt die App und öffnet sie neu, mit oder ohne Netz. */
async function reopen(page: Page, context: BrowserContext, net: boolean): Promise<Page> {
  await page.close();
  await context.setOffline(!net);
  const next = await context.newPage();
  await next.goto('/');
  return next;
}

const goOffline = async (page: Page, context: BrowserContext) => {
  await context.setOffline(true);
  await expect(page.getByText(/^Ohne Netz · /).filter({ visible: true })).toBeVisible();
};

const returnToApp = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));

test.describe('wartet auf dem Handy und wird später gesendet', () => {
  test('S51, S52 Foto ohne Netz, App geschlossen, an der Hütte geöffnet: gesendet, mit dem Zeitpunkt vom Gletscher', { tag: '@chromium' }, async ({
    page: first,
    context,
  }) => {
    const game = await carlaInGame(first);
    await appSaved(first);
    await goOffline(first, context);
    const before = Date.now();
    await addPhoto(first);
    const after = Date.now();
    await expect(cell(first, PHOTO)).toHaveAccessibleName(/, erledigt, wartet auf Netz/);
    await expect(cell(first, PHOTO).locator('.cell-cloud')).toBeVisible();
    await expect(first.getByText('1 von 9 erledigt')).toBeVisible();
    await expect(queue(first)).toHaveText('1 Eintrag wartet auf Netz');
    const offline = await reopen(first, context, false);
    await expect(queue(offline)).toHaveText('1 Eintrag wartet auf Netz');
    await gameEntry(offline).click();
    await expect(cell(offline, PHOTO)).toHaveAccessibleName(/, erledigt, wartet auf Netz/);
    expect(await checkedAt(game, PHOTO)).toBeNull();

    const page = await reopen(offline, context, true);
    await expect(queue(page)).toHaveText('Alles gesendet.', { timeout: 15_000 });
    await expect(queue(page)).toBeHidden({ timeout: 10_000 });
    const at = Date.parse((await checkedAt(game, PHOTO))!);
    expect(at).toBeGreaterThanOrEqual(before);
    expect(at).toBeLessThanOrEqual(after);
    await gameEntry(page).click();
    await expect(cell(page, PHOTO)).toHaveAccessibleName(DONE);
    await openTab(page, 'Verlauf');
    await expect(page.getByRole('tabpanel', { name: 'Verlauf' }).getByRole('img')).toHaveCount(1);
    expect(await waitingOnPhone(page)).toEqual({ kinds: [], files: 0 });
    expect(await filesOf(game)).toHaveLength(1);
  });

  test('S51, S52 Video in der App aufgenommen: wartet samt Vorschaubild und kommt an', { tag: '@chromium' }, async ({ page, context }) => {
    await page.goto('/');
    await needsRecording(page);
    await fakeCamera(page);
    const game = await carlaInGame(page);
    await cell(page, VIDEO).click();
    await context.setOffline(true);
    await button(page, 'Video aufnehmen').click();
    await button(page, 'Aufnahme starten').click();
    await page.waitForTimeout(1200);
    await button(page, 'Aufnahme stoppen').click();
    await button(page, 'Verwenden').click();
    await expect(cell(page, VIDEO)).toHaveAccessibleName(/, erledigt, wartet auf Netz/);
    expect(await waitingOnPhone(page)).toEqual({ kinds: ['video'], files: 1 });
    await cell(page, VIDEO).click();
    await expect(card(page).getByText(WAITS)).toBeVisible();
    await expect(card(page).getByRole('img', { name: 'Video zu ‚Aufgabe 2‘' })).toBeVisible();
    await expect(button(page, 'Video ersetzen')).toBeVisible();
    await button(page, 'Schließen').click();
    await context.setOffline(false);
    await expect(cell(page, VIDEO)).toHaveAccessibleName(DONE, { timeout: 15_000 });
    expect(await filesOf(game)).toHaveLength(2);
    expect(await waitingOnPhone(page)).toEqual({ kinds: [], files: 0 });
  });

  test('S53 Haken ohne Nachweis: wartet, die Karte sagt es, und er zählt mit dem Zeitpunkt vom Handy', async ({ page, context }) => {
    const game = await carlaInGame(page);
    await goOffline(page, context);
    const before = Date.now();
    await check(page, 4);
    const after = Date.now();
    await cell(page, 4).click();
    await expect(card(page).getByText(WAITS)).toBeVisible();
    await expect(card(page).getByRole('button')).toHaveText(['Nicht senden', 'Schließen']);
    await button(page, 'Schließen').click();
    await page.waitForTimeout(1500);
    await context.setOffline(false);
    await expect(cell(page, 4)).toHaveAccessibleName(DONE);
    const at = Date.parse((await checkedAt(game, 4))!);
    expect(at).toBeGreaterThanOrEqual(before);
    expect(at).toBeLessThanOrEqual(after);
  });

  test('S54 Bestätigungsanfrage: „Anfrage wartet auf Netz“, danach sehen die anderen sie; es zählt der Zeitpunkt der Anfrage', async ({ page, context }) => {
    const game = await carlaInGame(page);
    await cell(page, REQUEST).click();
    await page.getByLabel('Wer war dabei? (freiwillig)').selectOption('Ben');
    await context.setOffline(true);
    const before = Date.now();
    await button(page, 'Um Bestätigung bitten').click();
    await expect(card(page)).toHaveCount(0);
    const after = Date.now();
    await expect(cell(page, REQUEST)).toHaveAccessibleName(/, Anfrage wartet auf Netz/);
    await expect(page.getByText('0 von 9 erledigt')).toBeVisible();
    await cell(page, REQUEST).click();
    await expect(card(page).getByText('Anfrage wartet auf Netz', { exact: true })).toBeVisible();
    await expect(card(page).getByRole('button')).toHaveText(['Nicht senden', 'Schließen']);
    expect(await requestsOf(game.gameId)).toEqual([]);
    await context.setOffline(false);
    await expect(card(page).getByText('Wartet auf Bestätigung · Ben war dabei')).toBeVisible();
    const [request] = await requestsOf(game.gameId);
    expect(Date.parse(request!.requested_at)).toBeGreaterThanOrEqual(before);
    expect(Date.parse(request!.requested_at)).toBeLessThanOrEqual(after);
  });

  test('S55 der wartende Haken schließt eine Reihe: „Bingo!“ auf dem eigenen Brett, die Rangliste erst nach dem Senden', async ({ page, context }) => {
    await carlaInGame(page);
    for (const number of [4, 5]) await check(page, number);
    const ranking = page.getByRole('list', { name: 'Rangliste' });
    await openTab(page, 'Rangliste');
    await expect(ranking).toContainText('0 Bingos · 2 Felder');
    await openTab(page, 'Brett');
    await goOffline(page, context);
    await check(page, 6);
    await expect(page.getByText('Bingo!', { exact: true })).toBeVisible();
    await expect(cell(page, 6)).toHaveAccessibleName(/, erledigt, wartet auf Netz, Bingo/);
    await expect(page.getByText('Carla hat das erste Bingo! Das Spiel läuft weiter.')).toHaveCount(0);
    await openTab(page, 'Rangliste');
    await expect(ranking).toContainText('0 Bingos · 2 Felder');
    await context.setOffline(false);
    await expect(ranking).toContainText('1 Bingo · 3 Felder');
    await openTab(page, 'Brett');
    await expect(page.getByText('Carla hat das erste Bingo! Das Spiel läuft weiter.').first()).toBeVisible();
  });

  test('mehrere Einträge: „3 Einträge warten auf Netz“, das Älteste zuerst, „Wird gesendet … 2 von 3“', async ({ page, context }) => {
    const game = await carlaInGame(page);
    await goOffline(page, context);
    await check(page, 5);
    await ask(page);
    await check(page, 4);
    await expect(queue(page)).toHaveText('3 Einträge warten auf Netz');
    const seen = await page.evaluateHandle(() => {
      const texts: string[] = [];
      new MutationObserver(() => {
        const text = document.querySelector('[data-testid="warteschlange"]')?.textContent ?? '';
        if (text !== '' && texts.at(-1) !== text) texts.push(text);
      }).observe(document.body, { subtree: true, childList: true, characterData: true });
      return texts;
    });
    await context.setOffline(false);
    await expect(queue(page)).toHaveText('Alles gesendet.', { timeout: 15_000 });
    expect((await seen.jsonValue()).slice(-4)).toEqual([
      'Wird gesendet … 1 von 3',
      'Wird gesendet … 2 von 3',
      'Wird gesendet … 3 von 3',
      'Alles gesendet.',
    ]);
    const arrivals = await Promise.all(
      [5, 4].map(async (number) => {
        const { data } = await adminClient().from('board_cells').select('arrived_at').eq('user_id', game.carla.id).eq('task_id', await taskId(game.gameId, number)).single();
        return Date.parse((data as { arrived_at: string }).arrived_at);
      }),
    );
    expect(arrivals[0]).toBeLessThan(arrivals[1]!);
  });

  test('gleich nach dem Senden wieder ohne Netz: Das Feld bleibt erledigt, auch nach dem Neuöffnen', async ({ page: first, context }) => {
    await carlaInGame(first);
    await appSaved(first);
    await goOffline(first, context);
    await check(first, 4);
    await context.setOffline(false);
    await expect(queue(first)).toHaveText('Alles gesendet.');
    const page = await reopen(first, context, false);
    await gameEntry(page).click();
    await expect(cell(page, 4)).toHaveAccessibleName(DONE);
  });

  test('S58 Tom hat inzwischen beendet, Carla sendet in der Nachfrist: Es zählt, und die vorläufige Rangliste passt sich an', async ({ page, context }) => {
    const game = await carlaInGame(page);
    await goOffline(page, context);
    const before = Date.now();
    await addPhoto(page);
    for (const number of [4, 5, 6]) await check(page, number);
    const after = Date.now();
    expect((await game.tom.client.rpc('end_game', { game: game.gameId })).error).toBeNull();
    await context.setOffline(false);
    const ranking = page.getByRole('list', { name: 'Rangliste' });
    // Das Ende bringt die Seite einmal zurück zu „Brett“; erst danach bleibt die Rangliste offen.
    await expect(page.getByText(/vorläufig/i).filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 });
    await openTab(page, 'Rangliste');
    await expect(ranking).toContainText('1 Bingo · 4 Felder', { timeout: 15_000 });
    await openTab(page, 'Brett');
    await expect(page.getByText(/vorläufig/i).filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText('4 von 9 erledigt')).toBeVisible();
    await expect(news(page)).toHaveCount(0);
    for (const number of [PHOTO, 4, 5, 6]) {
      const at = Date.parse((await checkedAt(game, number))!);
      expect(at).toBeGreaterThanOrEqual(before);
      expect(at).toBeLessThanOrEqual(after);
    }
    expect(await waitingOnPhone(page)).toEqual({ kinds: [], files: 0 });
  });

  test('G42 das Spiel startete, während Carla ohne Netz war: noch „nicht gestartet“, abhaken erst mit Netz', async ({ page, context }) => {
    const { gameId } = await carlaInGame(page, { started: false });
    await goOffline(page, context);
    await startGame(gameId);
    await expect(page.getByText(/von 9 erledigt/)).toHaveCount(0);
    await context.setOffline(false);
    await expect(page.getByText('0 von 9 erledigt')).toBeVisible();
  });
});

test.describe('ersetzen und nicht senden', () => {
  test('S56 wartendes Foto ersetzt: Es wartet nur das neue, der Zeitpunkt bleibt der erste', async ({ page, context }) => {
    const game = await carlaInGame(page);
    await goOffline(page, context);
    await addPhoto(page);
    const taken = Date.now();
    await page.waitForTimeout(1500);
    await cell(page, PHOTO).click();
    await expect(card(page).getByRole('img', { name: `Foto zu ‚${KOPFSTAND}‘` })).toBeVisible();
    await expect(card(page).getByRole('button')).toHaveText(['Foto ersetzen', 'Nicht senden', 'Schließen']);
    await choosePhoto(page, 'Foto ersetzen', 'darkorange');
    await expect(card(page)).toHaveCount(0);
    expect(await waitingOnPhone(page)).toEqual({ kinds: ['photo'], files: 1 });
    await expect(queue(page)).toHaveText('1 Eintrag wartet auf Netz');
    await context.setOffline(false);
    await expect(cell(page, PHOTO)).toHaveAccessibleName(DONE);
    expect(Date.parse((await checkedAt(game, PHOTO))!)).toBeLessThanOrEqual(taken);
    expect(await filesOf(game)).toHaveLength(1);
  });

  test('S57 „Nicht senden“ mit Rückfrage: Das Feld ist wieder offen, nichts wird gesendet', async ({ page, context }) => {
    const game = await carlaInGame(page);
    await goOffline(page, context);
    await check(page, 4);
    await addPhoto(page);
    await cell(page, 4).click();
    await button(page, 'Nicht senden').click();
    await expect(card(page).getByText(`‚${RUECKWAERTS}‘ nicht senden? Das Feld ist dann wieder offen.`, { exact: true })).toBeVisible();
    await button(page, 'Abbrechen').click();
    await expect(cell(page, 4)).toHaveAccessibleName(/wartet auf Netz/);
    await button(page, 'Nicht senden').click();
    await card(page).getByRole('button', { name: 'Nicht senden' }).click();
    await expect(cell(page, 4)).toHaveAccessibleName(new RegExp(`${RUECKWAERTS}$`));
    await expect(card(page)).toHaveCount(0);
    await cell(page, PHOTO).click();
    await button(page, 'Nicht senden').click();
    await expect(card(page).getByText(/Das Foto wird gelöscht\.$/)).toBeVisible();
    await card(page).getByRole('button', { name: 'Nicht senden' }).click();
    await expect(page.getByText('0 von 9 erledigt')).toBeVisible();
    await expect(queue(page)).toBeHidden();
    expect(await waitingOnPhone(page)).toEqual({ kinds: [], files: 0 });
    await context.setOffline(false);
    await page.waitForTimeout(1500);
    expect(await checkedAt(game, 4)).toBeNull();
    expect(await filesOf(game)).toEqual([]);
  });

  test('S57 bei einem Foto ist die Karte hoch: Die Rückfrage samt Knöpfen ist trotzdem gleich zu sehen', async ({ page, context }) => {
    await carlaInGame(page);
    await goOffline(page, context);
    await addPhoto(page);
    await cell(page, PHOTO).click();
    await expect(card(page).getByRole('img')).toBeVisible();
    await button(page, 'Nicht senden').click();
    await expect(card(page).getByText(/Das Foto wird gelöscht\.$/)).toBeInViewport({ ratio: 1 });
    await expect(button(page, 'Nicht senden')).toBeInViewport({ ratio: 1 });
    await expect(button(page, 'Abbrechen')).toBeInViewport({ ratio: 1 });
  });

  test('M19 Anfrage ohne Netz, dann ein Foto: Es wartet nur noch das Foto, mit seinem eigenen Zeitpunkt', async ({ page, context }) => {
    const game = await carlaInGame(page);
    await goOffline(page, context);
    await ask(page, PHOTO_OR_REQUEST);
    await page.waitForTimeout(1200);
    const before = Date.now();
    await cell(page, PHOTO_OR_REQUEST).click();
    await expect(card(page).getByRole('button')).toHaveText(['Foto hinzufügen', 'Nicht senden', 'Schließen']);
    await choosePhoto(page);
    await expect(card(page)).toHaveCount(0);
    expect(await waitingOnPhone(page)).toEqual({ kinds: ['photo'], files: 1 });
    await context.setOffline(false);
    await expect(cell(page, PHOTO_OR_REQUEST)).toHaveAccessibleName(DONE);
    expect(Date.parse((await checkedAt(game, PHOTO_OR_REQUEST))!)).toBeGreaterThanOrEqual(before);
    expect(await requestsOf(game.gameId)).toEqual([]);
  });
});

test.describe('nicht mehr angenommen', () => {
  /** Ein Foto und ein Haken warten; erst wenn `change` durch ist, kommt das Netz zurück. */
  async function waitThen(page: Page, context: BrowserContext, change: (game: Game) => PromiseLike<unknown>): Promise<Game> {
    await fakeShareMenu(page);
    const game = await carlaInGame(page);
    await goOffline(page, context);
    await addPhoto(page);
    await check(page, 4);
    await change(game);
    await context.setOffline(false);
    return game;
  }

  test('V46 zu spät: Meldung, Feld wieder offen; „In Fotos sichern“ gibt das Foto an das Gerät, dann ist es weg', async ({ page, context }) => {
    const game = await waitThen(page, context, ({ gameId }) =>
      adminClient().from('games').update({ started_at: minutesAgo(5 * 24 * 60), ended_at: minutesAgo(3 * 24 * 60) }).eq('id', gameId),
    );
    const photo = news(page).filter({ hasText: `‚${KOPFSTAND}‘ kam zu spät an und zählt nicht.` });
    const tick = news(page).filter({ hasText: `‚${RUECKWAERTS}‘ kam zu spät an und zählt nicht.` });
    await expect(photo).toBeVisible();
    await expect(tick).toBeVisible();
    await expect(page.getByText('0 von 9 erledigt')).toBeVisible();
    await expect(queue(page)).toBeHidden();
    expect(await filesOf(game)).toEqual([]);
    // Ein Haken hat nichts zu sichern; man liest es und ist fertig.
    await expect(tick.getByRole('button')).toHaveText(['Verstanden']);
    await tick.getByRole('button').click();
    await expect(tick).toHaveCount(0);
    // Auch nach dem Neuladen ist das Foto noch da.
    await page.reload();
    await expect(photo.getByRole('button')).toHaveText(['In Fotos sichern', 'Verwerfen']);
    // Schließt man das Menü des Geräts, ohne zu sichern, bleibt es.
    await cancelSharing(page, true);
    await photo.getByRole('button', { name: 'In Fotos sichern' }).click();
    await expect(photo).toBeVisible();
    await cancelSharing(page, false);
    await photo.getByRole('button', { name: 'In Fotos sichern' }).click();
    await expect(photo).toHaveCount(0);
    expect(await sharedFiles(page)).toEqual([{ name: 'pisten-bingo.jpg', type: 'image/jpeg', size: expect.any(Number) as unknown }]);
    expect(await waitingOnPhone(page)).toEqual({ kinds: [], files: 0 });
  });

  test('V47 inzwischen entfernt: Meldung auf „Meine Spiele“, der Server nimmt nichts an; „Verwerfen“ löscht', async ({ page, context }) => {
    const game = await waitThen(page, context, async ({ gameId, tom, carla }) => {
      const { error } = await tom.client.rpc('remove_player', { game: gameId, player: carla.id });
      expect(error).toBeNull();
    });
    const photo = news(page).filter({ hasText: `Du wurdest aus diesem Spiel entfernt. ‚${KOPFSTAND}‘ wurde nicht gesendet.` });
    await expect(photo).toBeVisible();
    await expect(news(page)).toHaveCount(2);
    await expect(page.getByText(/Noch keine Spiele/)).toBeVisible();
    expect(await filesOf(game)).toEqual([]);
    await photo.getByRole('button', { name: 'Verwerfen' }).click();
    await expect(photo).toHaveCount(0);
    expect(await waitingOnPhone(page)).toEqual({ kinds: ['check'], files: 0 });
  });

  test('G37 auf dem zweiten Handy schon erledigt: „war schon erledigt“, der erste Zeitpunkt bleibt', async ({ page, context }) => {
    const earlier = minutesAgo(30);
    const game = await waitThen(page, context, async ({ gameId, carla }) => {
      const { error } = await carla.client.rpc('check_cell', { task: await taskId(gameId, 4), phone_time: earlier });
      expect(error).toBeNull();
    });
    await expect(news(page)).toContainText(`‚${RUECKWAERTS}‘ war schon erledigt.`);
    await expect(news(page)).toHaveCount(1);
    await expect(page.getByText('2 von 9 erledigt')).toBeVisible();
    expect(Date.parse((await checkedAt(game, 4))!)).toBe(Date.parse(earlier));
  });

  test('M20 die Anfrage ist schon bestätigt, das Foto wartete noch: Es bleibt bei der Bestätigung', async ({ page, context }) => {
    const { gameId, ben } = await carlaInGame(page);
    await ask(page, PHOTO_OR_REQUEST);
    await expect(cell(page, PHOTO_OR_REQUEST)).toHaveAccessibleName(/wartet auf Bestätigung/);
    await goOffline(page, context);
    await addPhoto(page, PHOTO_OR_REQUEST);
    const { data } = await adminClient().from('confirmation_requests').select('id').eq('game_id', gameId).single();
    expect((await ben.client.rpc('answer_request', { request: (data as { id: string }).id, confirm: true })).error).toBeNull();
    await context.setOffline(false);
    await expect(news(page)).toContainText('‚Aufgabe 7‘ war schon erledigt.');
    await expect(news(page).getByRole('button')).toHaveText(['In Fotos sichern', 'Verwerfen']);
    await cell(page, PHOTO_OR_REQUEST).click();
    await expect(card(page).getByText('Bestätigt von Ben')).toBeVisible();
  });

  test('der genannte Zeuge spielt nicht mehr mit: Die Anfrage geht ohne ihn hinaus', async ({ page, context }) => {
    const { gameId, tom, ben } = await carlaInGame(page);
    await cell(page, REQUEST).click();
    await page.getByLabel('Wer war dabei? (freiwillig)').selectOption('Ben');
    await context.setOffline(true);
    await button(page, 'Um Bestätigung bitten').click();
    await expect(card(page)).toHaveCount(0);
    expect((await tom.client.rpc('remove_player', { game: gameId, player: ben.id })).error).toBeNull();
    await context.setOffline(false);
    await expect.poll(() => requestsOf(gameId)).toMatchObject([{ status: 'open' }]);
    await expect(news(page)).toHaveCount(0);
  });
});

test.describe('Abmelden', () => {
  test('G39 mit 3 wartenden Einträgen nur nach Rückfrage; danach ist die Warteschlange gelöscht', async ({ page, context }) => {
    const game = await carlaInGame(page);
    await goOffline(page, context);
    for (const number of [4, 5]) await check(page, number);
    await addPhoto(page);
    await button(page, 'Zurück').click();
    await openProfile(page);
    await button(page, 'Abmelden').click();
    await expect(card(page)).toContainText('Abmelden? 3 Einträge warten noch auf Netz und gehen dann verloren.');
    await button(page, 'Abbrechen').click();
    await expect(queue(page)).toHaveText('3 Einträge warten auf Netz');
    await button(page, 'Abmelden').click();
    await card(page).getByRole('button', { name: 'Abmelden' }).click();
    await expect(page.getByLabel('Deine Mail-Adresse')).toBeVisible();
    expect(await waitingOnPhone(page)).toEqual({ kinds: [], files: 0 });
    await context.setOffline(false);
    await page.waitForTimeout(1500);
    expect(await checkedAt(game, 4)).toBeNull();
  });

  test('die Anmeldung ist ohne Zutun weg, und jemand anderes meldet sich an: Nichts von Carla bleibt auf dem Handy oder geht hinaus', async ({ page, context }) => {
    const game = await carlaInGame(page);
    await goOffline(page, context);
    await addPhoto(page);
    await page.evaluate(() => {
      for (const key of Object.keys(localStorage)) if (key.startsWith('sb-')) localStorage.removeItem(key);
    });
    await context.setOffline(false);
    await page.goto('/');
    const email = uniqueEmail('dora');
    await createAccount(email, 'Dora');
    await page.getByLabel('Deine Mail-Adresse').fill(email);
    await button(page, 'Code schicken').click();
    await page.getByLabel('Code', { exact: true }).fill((await latestMail(email)).code);
    await button(page, 'Anmelden').click();
    await expect(page.getByRole('heading', { name: 'Hallo Dora' })).toBeVisible();
    await expect.poll(() => waitingOnPhone(page)).toEqual({ kinds: [], files: 0 });
    await expect(queue(page)).toBeHidden();
    await expect(news(page)).toHaveCount(0);
    expect(await filesOf(game)).toEqual([]);
  });

  test('abgemeldet, während ein Foto noch gespeichert wird: Danach liegt es nicht auf dem Handy (Prüfung, Befund 4)', async ({ page, context }) => {
    await carlaInGame(page);
    await goOffline(page, context);
    // Ein langsames Handy: Das Speichern dauert.
    await page.evaluate(() => {
      const read = Blob.prototype.arrayBuffer;
      Object.assign(window, { stored: 0 });
      Blob.prototype.arrayBuffer = async function (this: Blob) {
        await new Promise((resolve) => setTimeout(resolve, 3000));
        (window as unknown as { stored: number }).stored += 1;
        return read.call(this);
      };
    });
    await cell(page, PHOTO).click();
    await choosePhoto(page);
    await button(page, 'Schließen').click();
    await button(page, 'Zurück').click();
    await openProfile(page);
    await button(page, 'Abmelden').click();
    await expect(page.getByLabel('Deine Mail-Adresse')).toBeVisible();
    await expect.poll(() => page.evaluate(() => (window as unknown as { stored: number }).stored), { timeout: 15_000 }).toBeGreaterThan(0);
    await page.waitForTimeout(3500);
    expect(await waitingOnPhone(page)).toEqual({ kinds: [], files: 0 });
  });

  test('ohne wartende Einträge ohne Rückfrage', async ({ page }) => {
    await carlaInGame(page);
    await button(page, 'Zurück').click();
    await openProfile(page);
    await button(page, 'Abmelden').click();
    await expect(page.getByLabel('Deine Mail-Adresse')).toBeVisible();
  });
});

test.describe('Platz auf dem Handy', () => {
  test('G40 kein Platz: Meldung, das Feld bleibt offen', async ({ page, context }) => {
    await carlaInGame(page);
    await goOffline(page, context);
    await fillPhone(page);
    await cell(page, PHOTO).click();
    await choosePhoto(page);
    await expect(card(page).getByRole('alert')).toHaveText('Auf dem Handy ist nicht genug Platz. Das Foto konnte nicht gespeichert werden.');
    await button(page, 'Schließen').click();
    await cell(page, 4).click();
    await button(page, 'Erledigt').click();
    await expect(card(page).getByRole('alert')).toHaveText('Auf dem Handy ist nicht genug Platz. Der Haken konnte nicht gespeichert werden.');
    await expect(page.getByText('0 von 9 erledigt')).toBeVisible();
    await expect(queue(page)).toBeHidden();
  });

  test('kein Platz, aber Netz: Das Foto geht trotzdem hinaus', async ({ page }) => {
    await carlaInGame(page);
    await fillPhone(page);
    await addPhoto(page);
    await expect(cell(page, PHOTO)).toHaveAccessibleName(DONE);
  });

  test('S59 das Gerät stimmt zu, die Warteschlange zu behalten: Es wurde gefragt, Carla sieht nichts davon', async ({ page, context }) => {
    await answerPersist(page, 'ja');
    await carlaInGame(page);
    expect(await persistAsked(page)).toBe(0);
    await goOffline(page, context);
    await addPhoto(page);
    await expect(queue(page)).toHaveText('1 Eintrag wartet auf Netz');
    expect(await persistAsked(page)).toBeGreaterThan(0);
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  for (const how of ['nein', 'unbekannt', 'Fehler'] as const) {
    test(`G43 das Gerät antwortet „${how}“: Das Foto wartet trotzdem und kommt an, ohne Meldung`, async ({ page, context }) => {
      await answerPersist(page, how);
      const game = await carlaInGame(page);
      await goOffline(page, context);
      await addPhoto(page);
      await expect(queue(page)).toHaveText('1 Eintrag wartet auf Netz');
      await context.setOffline(false);
      await expect(cell(page, PHOTO)).toHaveAccessibleName(DONE);
      await expect(page.getByRole('alert')).toHaveCount(0);
      expect(await checkedAt(game, PHOTO)).not.toBeNull();
    });
  }
});

test.describe('Funkloch, obwohl das Handy „online“ meldet', () => {
  // Ohne Service Worker, weil Playwright Anfragen einer von ihm gesteuerten Seite nicht zuverlässig abfängt.
  test.use({ serviceWorkers: 'block' });

  const PHOTO_UPLOAD = /\/storage\/v1\/object\/evidence\//;
  const server = (path = '') => {
    const { origin } = new URL(localSupabase().API_URL);
    return (url: URL) => url.origin === origin && url.pathname.includes(path);
  };
  /** Kommt beim Server an, aber die Antwort geht verloren. */
  const loseAnswer = async (route: Route) => {
    if (route.request().method() === 'POST') await route.fetch();
    await route.abort('connectionreset');
  };
  /** Ab jetzt kommt alles an; wartet, bis eine gerade verlorene Antwort zu Ende verloren ist. */
  const endLoss = (page: Page) => page.unrouteAll({ behavior: 'wait' });

  test('G36 das Hochladen reißt mittendrin ab: Das Foto wartet und geht später hinaus; ein Eintrag, keine halbe Datei', async ({ page }) => {
    const game = await carlaInGame(page);
    await page.route(server(), (route) => route.abort('connectionreset'));
    await addPhoto(page);
    await expect(queue(page)).toHaveText('1 Eintrag wartet auf Netz');
    expect(await filesOf(game)).toEqual([]);
    await page.unrouteAll();
    await returnToApp(page);
    await expect(cell(page, PHOTO)).toHaveAccessibleName(DONE);
    expect(await filesOf(game)).toHaveLength(1);
  });

  for (const [what, path] of [['nach dem Hochladen', PHOTO_UPLOAD], ['nach dem Eintragen', /\/rpc\/add_photo/]] as const) {
    test(`G36 die Antwort geht ${what} verloren: Danach gibt es das Foto trotzdem nur einmal, ohne Meldung`, async ({ page }) => {
      const game = await carlaInGame(page);
      await page.route(path, loseAnswer);
      await addPhoto(page);
      await expect(cell(page, PHOTO)).toHaveAccessibleName(/, erledigt/);
      await endLoss(page);
      await returnToApp(page);
      await expect.poll(() => waitingOnPhone(page), { timeout: 20_000 }).toEqual({ kinds: [], files: 0 });
      await expect(news(page)).toHaveCount(0);
      expect(await filesOf(game)).toHaveLength(1);
      const { data } = await adminClient().from('evidence').select('path').eq('game_id', game.gameId);
      expect(data).toHaveLength(1);
    });
  }

  test('S56 das ersetzte Foto war doch schon angekommen, nur die Antwort ging verloren: Es gilt das neue, mit dem ersten Zeitpunkt (Prüfung, Befund 2)', async ({ page }) => {
    const game = await carlaInGame(page);
    // Das Netz ist genau mit dieser Antwort weg; käme noch etwas durch, wüsste die App schon, dass das Foto angekommen ist.
    let gone = false;
    await page.route(server(), (route) => (gone ? route.abort('connectionreset') : route.fallback()));
    await page.route(/\/rpc\/add_photo/, async (route) => {
      if (gone || route.request().method() !== 'POST') return route.fallback();
      await route.fetch();
      gone = true;
      return route.abort('connectionreset');
    });
    await addPhoto(page);
    const first = await checkedAt(game, PHOTO);
    expect(first).not.toBeNull();
    const files = async () => (await adminClient().from('evidence').select('path').eq('game_id', game.gameId)).data as { path: string }[];
    const [old] = await files();
    await cell(page, PHOTO).click();
    await choosePhoto(page, 'Foto ersetzen', 'darkorange');
    await expect(card(page)).toHaveCount(0);
    expect(await waitingOnPhone(page)).toEqual({ kinds: ['photo'], files: 1 });
    await endLoss(page);
    await returnToApp(page);
    await expect.poll(() => waitingOnPhone(page), { timeout: 20_000 }).toEqual({ kinds: [], files: 0 });
    await expect(news(page)).toHaveCount(0);
    const now = await files();
    expect(now).toHaveLength(1);
    expect(now[0]!.path).not.toBe(old!.path);
    expect(await checkedAt(game, PHOTO)).toBe(first);
    await expect.poll(() => filesOf(game)).toHaveLength(1);
  });

  test('während ein Foto noch hochlädt, reißt das Netz ab, und Carla fragt auch noch: Es wartet nur das Foto (Prüfung, Befund 5)', async ({ page, context }) => {
    await carlaInGame(page);
    let stop: (() => Promise<void>) | undefined;
    await page.route(PHOTO_UPLOAD, (route) => {
      stop = () => route.abort('connectionreset');
    });
    await cell(page, PHOTO_OR_REQUEST).click();
    await choosePhoto(page);
    await expect(card(page).getByText('Foto wird hochgeladen …')).toBeVisible();
    await expect.poll(() => stop).toBeDefined();
    await goOffline(page, context);
    await button(page, 'Um Bestätigung bitten').click();
    await expect(cell(page, PHOTO_OR_REQUEST)).toHaveAccessibleName(/, Anfrage wartet auf Netz/);
    await stop!();
    await expect(cell(page, PHOTO_OR_REQUEST)).toHaveAccessibleName(/, erledigt, wartet auf Netz/);
    await expect(queue(page)).toHaveText('1 Eintrag wartet auf Netz');
    await expect.poll(() => waitingOnPhone(page)).toEqual({ kinds: ['photo'], files: 1 });
  });

  test('G36 ein Haken, dessen Antwort verloren ging: wartet, kommt noch einmal und zählt einmal, ohne Meldung', async ({ page }) => {
    const game = await carlaInGame(page);
    await page.route(/\/rpc\/check_cell/, loseAnswer);
    await check(page, 4);
    const first = await checkedAt(game, 4);
    expect(first).not.toBeNull();
    await endLoss(page);
    await returnToApp(page);
    await expect.poll(() => waitingOnPhone(page), { timeout: 20_000 }).toEqual({ kinds: [], files: 0 });
    await expect(news(page)).toHaveCount(0);
    expect(await checkedAt(game, 4)).toBe(first);
  });

  test('kommt auf „Erledigt“ keine Antwort, wartet der Haken nach wenigen Sekunden', async ({ page }) => {
    // Von selbst sieht die App nur alle 15 bzw. 30 Sekunden wieder nach.
    test.setTimeout(90_000);
    const game = await carlaInGame(page);
    await page.route(server(), () => undefined);
    await cell(page, 4).click();
    await button(page, 'Erledigt').click();
    await expect(cell(page, 4)).toHaveAccessibleName(/, erledigt, wartet auf Netz/, { timeout: 8000 });
    await expect(card(page)).toHaveCount(0);
    await page.unrouteAll();
    await expect(cell(page, 4)).toHaveAccessibleName(DONE, { timeout: 40_000 });
    expect(await checkedAt(game, 4)).not.toBeNull();
  });

  test('die App wird mitten im Hochladen geschlossen: Beim nächsten Öffnen geht das Foto hinaus', async ({ page: first, context }) => {
    const game = await carlaInGame(first);
    await first.route(PHOTO_UPLOAD, () => undefined);
    await cell(first, PHOTO).click();
    await choosePhoto(first);
    await expect(card(first).getByText('Foto wird hochgeladen …')).toBeVisible();
    await expect.poll(() => waitingOnPhone(first)).toEqual({ kinds: ['photo'], files: 1 });
    await expect(queue(first)).toBeHidden();
    const page = await reopen(first, context, true);
    await expect.poll(() => checkedAt(game, PHOTO), { timeout: 15_000 }).not.toBeNull();
    await expect.poll(() => waitingOnPhone(page)).toEqual({ kinds: [], files: 0 });
  });

  test('während ein Foto aus der Warteschlange hinausgeht, hat seine Karte keine Knöpfe; danach zeigt sie das gesendete', async ({ page, context }) => {
    const game = await carlaInGame(page);
    await goOffline(page, context);
    await addPhoto(page);
    await cell(page, PHOTO).click();
    let go = () => {};
    const held = new Promise<void>((resolve) => {
      go = resolve;
    });
    await page.route(PHOTO_UPLOAD, async (route) => {
      await held;
      await route.continue();
    });
    await context.setOffline(false);
    await expect(card(page).getByText('Wird gesendet …')).toBeVisible();
    await expect(card(page).getByRole('button')).toHaveText(['Schließen']);
    go();
    await expect(card(page).getByRole('button')).toHaveText(['Foto ersetzen', 'Doch nicht erledigt', 'Schließen']);
    await expect(card(page).getByRole('img', { name: `Foto zu ‚${KOPFSTAND}‘` })).toBeVisible();
    expect(await filesOf(game)).toHaveLength(1);
  });

  test('G41 der Server ist gestört: Nach mehreren Versuchen die Meldung, der Rest geht hinaus, und die App versucht es weiter', async ({ page, context }) => {
    // Von selbst sieht die App nur alle 15 bzw. 30 Sekunden wieder nach.
    test.setTimeout(90_000);
    const game = await carlaInGame(page);
    await goOffline(page, context);
    await addPhoto(page);
    await check(page, 4);
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    await page.route(/\/rpc\/add_photo/, (route) =>
      route.request().method() === 'OPTIONS'
        ? route.fulfill({ status: 204, headers: cors })
        : route.fulfill({ status: 500, headers: cors, json: { code: 'XX000', message: 'kaputt' } }),
    );
    await context.setOffline(false);
    await expect(cell(page, 4)).toHaveAccessibleName(DONE);
    await expect(news(page)).toHaveCount(0);
    await expect(async () => {
      await returnToApp(page);
      await expect(news(page)).toHaveText(`‚${KOPFSTAND}‘ konnte noch nicht gesendet werden. Die App versucht es weiter.`, { timeout: 1000 });
    }).toPass({ timeout: 15_000 });
    await expect(cell(page, PHOTO)).toHaveAccessibleName(/, erledigt, wartet auf Netz/);
    expect(await checkedAt(game, PHOTO)).toBeNull();
    await page.unrouteAll();
    // Ohne Zutun: Die App sieht von selbst wieder nach.
    await expect(cell(page, PHOTO)).toHaveAccessibleName(DONE, { timeout: 45_000 });
    await expect(news(page)).toHaveCount(0);
  });
});
