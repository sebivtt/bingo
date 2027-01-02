// Knöpfe sind immer als Knöpfe erkennbar (Issue #112, Szenarien S87–S93, V69, G80–G84), in iPhone-Größe mit WebKit gegen
// die lokale Supabase. Tom (Ersteller), Anna, Ben, Carla, alle Adressen, Aufgaben und Fotos sind erfunden, auch die
// Kamera. Die mit `@chromium` markierten Tests laufen zusätzlich mit Chromium. Welche Farbe wofür: tests/support/buttons.ts.
import { randomUUID } from 'node:crypto';
import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { NO_BUTTONS, lookOf, lookProblems, pressAway, pressDown, pressStyle, visibleButtons } from '../support/buttons';
import { fakeCamera } from '../support/camera';
import { contrastProblems } from '../support/contrast';
import { unfoldInstallHint, unfoldMoreSettings, unfoldRequests } from '../support/folds';
import { useIphone } from '../support/iphone';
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
import { cameraPhoto } from '../support/photo';
import { openProfile } from '../support/profile';
import { closeSettings, openSettings } from '../support/settings';
import { openTab } from '../support/tabs';
import { tapProblems } from '../support/tap-targets';
import { needsRecording } from '../support/video-support';
import { fakeShareMenu } from '../support/waiting';

const SE = { width: 320, height: 568 };
const NAME_QUESTION = 'Wie sollen dich die anderen nennen?';
const [PHOTO, VIDEO, REQUEST, PLAIN] = [1, 2, 3, 4];

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const dialog = (page: Page) => page.getByRole('dialog');
const cell = (page: Page, number: number) => page.getByTestId('brett').filter({ visible: true }).getByRole('button', { name: new RegExp(`^Feld ${number}:`) });
const gameEntry = (page: Page) => page.getByRole('button', { name: /^Skiurlaub 2027/ });

/**
 * Hält fest, dass auf der Seite jeder Knopf aussieht wie in der Tabelle und gut lesbar ist (S92) und dass sich alles gut
 * antippen lässt (Issue #87, S191, G208).
 */
async function check(page: Page, where: string) {
  expect(await lookProblems(page), where).toEqual([]);
  expect(await contrastProblems(page), where).toEqual([]);
  expect(await tapProblems(page), where).toEqual([]);
}

async function signIn(page: Page, email: string, name: string) {
  await page.goto('/');
  await page.getByLabel('Deine Mail-Adresse').fill(email);
  await button(page, 'Code schicken').click();
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(email)).code);
  await button(page, 'Anmelden').click();
  await expect(page.getByRole('heading', { name: `Hallo ${name}`, exact: true })).toBeVisible();
}

/** 3×3-Spiel von Tom, vor dem Start ganz gefüllt; angemeldet ist Tom. */
async function tomBeforeStart(page: Page, { missing = 0 } = {}) {
  const email = uniqueEmail('tom');
  const tom = await createAccount(email, 'Tom');
  const gameId = await createGameFor(tom, { size: 3, ends_on: '2099-03-12' });
  await addTasks(gameId, [...fullBoard(3).slice(missing), { row_index: null, column_index: null, text: 'Übrig' }]);
  await signIn(page, email, 'Tom');
  await gameEntry(page).click();
  await expect(page.getByTestId('brett')).toBeVisible();
  return { gameId, tom };
}

/** Laufendes 3×3-Spiel von Tom mit Anna, Ben und Carla: Feld 1 verlangt ein Foto, 2 ein Video, 3 eine Bestätigung. */
async function runningGame() {
  const person = async (name: string) => {
    const email = uniqueEmail(name.toLowerCase());
    return { email, id: await createAccount(email, name) };
  };
  const [tom, anna, ben, carla] = [await person('Tom'), await person('Anna'), await person('Ben'), await person('Carla')];
  const gameId = await createGameFor(tom.id, { size: 3, shuffle_per_player: false });
  const proofs: Record<number, string[]> = { [PHOTO]: ['photo'], [VIDEO]: ['video'], [REQUEST]: ['confirmation'], 5: ['photo'] };
  await addTasks(gameId, fullBoard(3).map((task, index) => ({ ...task, proof_types: proofs[index + 1] ?? ['none'] })));
  for (const { id } of [anna, ben, carla]) await addPlayer(gameId, id);
  await startGame(gameId);
  const { data } = await adminClient().from('tasks').select('id').eq('game_id', gameId).order('row_index').order('column_index');
  const taskIds = (data as { id: string }[]).map(({ id }) => id);
  return { gameId, tom, anna, ben, carla, taskId: (number: number) => taskIds[number - 1]! };
}

type Game = Awaited<ReturnType<typeof runningGame>>;

/** Trägt für jemanden ein erfundenes Foto ein, als hätte die App es hochgeladen. */
async function photoFrom(page: Page, { gameId, taskId }: Game, userId: string, number = PHOTO) {
  const own = { game_id: gameId, user_id: userId, task_id: taskId(number) };
  const path = `${gameId}/${userId}/${own.task_id}/${randomUUID()}.jpg`;
  const now = new Date().toISOString();
  const admin = adminClient();
  const photo = new Uint8Array(await cameraPhoto(page, 'steelblue', 640, 480));
  for (const { error } of [
    await admin.storage.from('evidence').upload(path, photo, { contentType: 'image/jpeg' }),
    await admin.from('board_cells').update({ checked_at: now, arrived_at: now }).match(own),
    await admin.from('evidence').insert({ ...own, path }),
  ]) {
    if (error) throw error;
  }
}

async function requestFrom({ taskId }: Game, email: string, witness: string, number = REQUEST) {
  const { error } = await (await signedInClient(email)).rpc('request_confirmation', { task: taskId(number), witness });
  if (error) throw error;
}

const goOffline = async (page: Page, context: BrowserContext) => {
  await context.setOffline(true);
  await expect(page.getByText(/^Ohne Netz · /).filter({ visible: true })).toBeVisible();
};

async function openCell(page: Page, number: number) {
  await cell(page, number).click();
  await expect(dialog(page)).toBeVisible();
}

/** Tippt auf „Abbrechen“ in der Rückfrage auf der Karte oder im Fenster. */
const cancel = (page: Page) => dialog(page).getByRole('button', { name: 'Abbrechen', exact: true }).click();

/** Zwei Knöpfe, die sonst nebeneinander stehen, stehen untereinander. */
async function expectBelow(page: Page, first: string, second: string) {
  const [upper, lower] = [(await button(page, first).boundingBox())!, (await button(page, second).boundingBox())!];
  expect(lower.y, second).toBeGreaterThanOrEqual(upper.y + upper.height);
}

test.describe('erlaubt', () => {
  test('S87 „Speichern“ ist grün, „Abbrechen“ rot umrandet; beim Antippen hebt sich „Abbrechen“ hervor, dann schließt sich das Fenster @chromium', async ({ page }) => {
    await tomBeforeStart(page);
    await openCell(page, 2);
    expect(await lookOf(page, 'Speichern')).toBe('übernehmen');
    expect(await lookOf(page, 'Abbrechen')).toBe('weg hier');
    const target = button(page, 'Abbrechen');
    const before = await pressStyle(target);
    await pressDown(page, target);
    await expect.poll(async () => (await pressStyle(target)).transform).not.toBe(before.transform);
    expect((await pressStyle(target)).boxShadow).not.toBe(before.boxShadow);
    await page.mouse.up();
    await expect(dialog(page)).toHaveCount(0);
  });

  test('S88 in der Rückfrage zum Beenden ist „Beenden“ rot gefüllt, „Abbrechen“ nur rot umrandet @chromium', async ({ page }) => {
    const { tom } = await runningGame();
    await signIn(page, tom.email, 'Tom');
    await gameEntry(page).click();
    await openSettings(page);
    await button(page, 'Spiel beenden').click();
    expect(await lookOf(page, 'Beenden')).toBe('endgültig');
    expect(await lookOf(page, 'Abbrechen')).toBe('weg hier');
  });

  test('S89 „Spiel starten“ und „Starten“ sind blauviolett, „Abbrechen“ rot umrandet', async ({ page }) => {
    await tomBeforeStart(page);
    expect(await lookOf(page, 'Spiel starten')).toBe('hauptknopf');
    await button(page, 'Spiel starten').click();
    expect(await lookOf(page, 'Starten')).toBe('hauptknopf');
    expect(await lookOf(page, 'Abbrechen')).toBe('weg hier');
  });

  test('S90 bei einer Anfrage ist „Bestätigen“ grün, „Ablehnen“ neutral', async ({ page }) => {
    const game = await runningGame();
    await requestFrom(game, game.ben.email, game.anna.id);
    await signIn(page, game.anna.email, 'Anna');
    await expect(button(page, 'Bestätigen')).toBeVisible();
    expect(await lookOf(page, 'Bestätigen')).toBe('übernehmen');
    expect(await lookOf(page, 'Ablehnen')).toBe('neutral');
  });

  test('S91 „Zurück“ hat eine graue Fläche mit Rahmen und steht klein oben links', async ({ page }) => {
    await tomBeforeStart(page);
    const expectSmallBack = async (where: string) => {
      expect(await lookOf(page, 'Zurück'), where).toBe('neutral');
      const box = (await button(page, 'Zurück').boundingBox())!;
      expect(box.x, where).toBeLessThan(30);
      expect(box.width, where).toBeLessThan(130);
      expect(box.y, where).toBeLessThan(200);
    };
    await expectSmallBack('Spiel');
    await openSettings(page);
    await expectSmallBack('Einstellungen');
    await closeSettings(page);
    await button(page, 'Zurück').click();
    for (const name of ['Neues Spiel', 'Spiel beitreten', 'Profil']) {
      await button(page, name).click();
      await expectSmallBack(name);
      await button(page, 'Zurück').click();
    }
  });

  test('S93 auf der Karte ist „Erledigt“ grün, „Schließen“ grau mit Rahmen; „Schließen“ hebt sich hervor und schließt die Karte', async ({ page }) => {
    const { anna } = await runningGame();
    await signIn(page, anna.email, 'Anna');
    await gameEntry(page).click();
    await openCell(page, PLAIN);
    expect(await lookOf(page, 'Erledigt')).toBe('übernehmen');
    expect(await lookOf(page, 'Schließen')).toBe('neutral');
    const before = await pressStyle(button(page, 'Schließen'));
    await pressDown(page, button(page, 'Schließen'));
    await expect.poll(async () => (await pressStyle(button(page, 'Schließen'))).transform).not.toBe(before.transform);
    await page.mouse.up();
    await expect(dialog(page)).toHaveCount(0);
  });
});

/** Von der Startseite ohne Anmeldung über Code und Namen bis zu Profil, Einladung und „Neues Spiel“. */
async function visitAccountPages(page: Page) {
  const tom = await createAccount(uniqueEmail('tom'), 'Tom');
  const gameId = await createGameFor(tom);
  await addPlayer(gameId, await createAccount(uniqueEmail('anna'), 'Anna'));
  const { data } = await adminClient().from('game_invites').select('code').eq('game_id', gameId).single();
  const invitation = `/einladung/${(data as { code: string }).code}`;
  await page.goto(invitation);
  await expect(button(page, 'Anmelden')).toBeVisible();
  await check(page, 'Einladung ohne Anmeldung');
  const email = uniqueEmail('anna');
  await createAccount(email);
  // Die App merkt sich die Einladung und zeigte sie nach der Anmeldung gleich wieder.
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.goto('/');
  await check(page, 'Startseite');
  await page.getByLabel('Deine Mail-Adresse').fill(email);
  await button(page, 'Code schicken').click();
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(email)).code);
  await check(page, 'Code');
  await button(page, 'Anmelden').click();
  await page.getByLabel(NAME_QUESTION).fill('Anna');
  await check(page, 'Dein Name');
  await button(page, 'Weiter').click();
  await expect(page.getByRole('heading', { name: 'Hallo Anna', exact: true })).toBeVisible();
  await check(page, 'Startseite nach der Anmeldung');
  await openProfile(page);
  await check(page, 'Profil');
  await button(page, 'Name ändern').click();
  await expect(button(page, 'Abbrechen')).toBeVisible();
  await check(page, 'Name ändern');
  await button(page, 'Abbrechen').click();
  await button(page, 'Zurück').click();
  await button(page, 'Spiel beitreten').click();
  await check(page, 'Spiel beitreten');
  await button(page, 'Zurück').click();
  await button(page, 'Neues Spiel').click();
  await unfoldMoreSettings(page);
  await check(page, 'Neues Spiel');
  await page.goto(invitation);
  await expect(button(page, 'Beitreten')).toBeVisible();
  await check(page, 'Einladung');
  await button(page, 'Beitreten').click();
  await expect(button(page, 'So lassen')).toBeVisible();
  await check(page, 'Einladung, Name schon vergeben');
}

/** Was Tom vor dem Start sieht: Brett, Fenster zum Füllen, Tauschen, Rückfragen und Einstellungen. */
async function visitBeforeStart(page: Page) {
  await tomBeforeStart(page, { missing: 1 });
  await check(page, 'Brett mit übriger Aufgabe');
  await openCell(page, 2);
  await check(page, 'Feld füllen');
  await button(page, 'Tauschen').click();
  await expect(button(page, 'Abbrechen')).toBeVisible();
  await check(page, 'Tauschen');
  await button(page, 'Abbrechen').click();
  await button(page, 'Zurückholen').click();
  await button(page, 'Spiel starten').click();
  await check(page, 'Rückfrage zum Starten');
  await cancel(page);
  await openSettings(page);
  await check(page, 'Einstellungen vor dem Start');
  await button(page, 'Als Vorlage kopieren').click();
  await check(page, 'Rückfrage zum Kopieren');
}

/** Was Carla im laufenden Spiel sieht: Anfragen, alle Karten mit ihren Rückfragen, Verlauf und Einstellungen. */
async function visitRunning(page: Page) {
  await fakeShareMenu(page);
  const game = await runningGame();
  await requestFrom(game, game.ben.email, game.carla.id);
  await page.goto('/');
  await photoFrom(page, game, game.carla.id);
  await signIn(page, game.carla.email, 'Carla');
  await expect(button(page, 'Einschalten')).toBeVisible();
  await check(page, 'Startseite mit Anfrage und Frage nach Mitteilungen');
  await gameEntry(page).click();
  await unfoldRequests(page);
  await button(page, 'Ablehnen').click();
  await expect(button(page, 'Abbrechen')).toBeVisible();
  await check(page, 'Anfrage mit offenem Grund');

  await openCell(page, PHOTO);
  await check(page, 'Karte mit Foto');
  await button(page, 'Doch nicht erledigt').click();
  await check(page, 'Rückfrage zum Löschen des Fotos');
  await cancel(page);
  await button(page, 'Schließen').click();

  await openCell(page, VIDEO);
  await check(page, 'Karte für ein Video');
  await button(page, 'Schließen').click();

  await openCell(page, REQUEST);
  await check(page, 'Karte zum Anfragen');
  await button(page, 'Um Bestätigung bitten').click();
  await expect(dialog(page)).toHaveCount(0);
  await openCell(page, REQUEST);
  await expect(button(page, 'Anfrage zurückziehen')).toBeVisible();
  await check(page, 'Karte mit wartender Anfrage');
  await button(page, 'Schließen').click();

  await openCell(page, PLAIN);
  await check(page, 'Karte ohne Nachweis');
  await button(page, 'Erledigt').click();
  await expect(dialog(page)).toHaveCount(0);
  await openCell(page, PLAIN);
  await button(page, 'Doch nicht erledigt').click();
  await check(page, 'Rückfrage zum Zurücknehmen');
  await cancel(page);
  await button(page, 'Schließen').click();

  await openTab(page, 'Rangliste');
  await check(page, 'Rangliste');
  await openTab(page, 'Verlauf');
  await button(page, 'Meine Fotos und Videos sichern').click();
  await check(page, 'Verlauf mit Paketen');
  await page.getByRole('button', { name: /groß zeigen$/ }).click();
  await check(page, 'Foto bildschirmfüllend');
  await button(page, 'Schließen').click();
  await openSettings(page);
  await check(page, 'Einstellungen einer Mitspielerin');
}

/** Was nur der Ersteller sieht, solange das Spiel läuft und danach. */
async function visitCreator(page: Page) {
  const game = await runningGame();
  await page.goto('/');
  await photoFrom(page, game, game.anna.id);
  await photoFrom(page, game, game.tom.id);
  await signIn(page, game.tom.email, 'Tom');
  await unfoldInstallHint(page);
  await check(page, 'Hinweis zum Home-Bildschirm');
  await gameEntry(page).click();
  await openCell(page, PLAIN);
  await button(page, 'Aufgabe korrigieren').click();
  await expect(button(page, 'Speichern')).toBeVisible();
  await check(page, 'Aufgabe korrigieren');
  await cancel(page);
  await openTab(page, 'Rangliste');
  await button(page, 'Anna').click();
  await openCell(page, PHOTO);
  await check(page, 'Foto auf fremdem Brett');
  await button(page, 'Foto entfernen').click();
  await check(page, 'Rückfrage zum Entfernen');
  await cancel(page);
  await button(page, 'Schließen').click();
  await check(page, 'Fremdes Brett');
  await button(page, 'Zurück').click();
  await openSettings(page);
  page.once('dialog', (question) => void question.accept());
  await page.locator('.player-list').getByRole('button', { name: /^Ben / }).click();
  await expect(page.locator('.player-list').getByText('Wieder zulassen')).toBeVisible();
  await check(page, 'Einstellungen des Erstellers');
  await button(page, 'Spiel beenden').click();
  await check(page, 'Rückfrage zum Beenden');
  await endGame(game.gameId, 2);
  await page.reload();
  await gameEntry(page).click();
  await openCell(page, PHOTO);
  await button(page, 'Foto löschen').click();
  await check(page, 'Rückfrage zum Löschen nach dem Ende');
}

/** Ohne Netz und danach: wartende Einträge, die Rückfrage beim Abmelden und Einträge, die nicht angenommen wurden. */
async function visitQueue(page: Page, context: BrowserContext) {
  await fakeShareMenu(page);
  const game = await runningGame();
  await signIn(page, game.carla.email, 'Carla');
  await expect.poll(() => page.evaluate((id) => localStorage.getItem(`bingo.saved.game.${id}`) !== null, game.gameId)).toBe(true);
  await gameEntry(page).click();
  await expect(page.getByText('0 von 9 erledigt')).toBeVisible();
  await goOffline(page, context);
  await openCell(page, PLAIN);
  await button(page, 'Erledigt').click();
  await openCell(page, PHOTO);
  const buffer = await cameraPhoto(page, 'seagreen', 800, 600);
  const chooser = page.waitForEvent('filechooser');
  await button(page, 'Foto hinzufügen').click();
  await (await chooser).setFiles({ name: 'foto.jpg', mimeType: 'image/jpeg', buffer });
  await expect(dialog(page)).toHaveCount(0);
  await openCell(page, PHOTO);
  await check(page, 'Karte mit wartendem Foto');
  await button(page, 'Nicht senden').click();
  await check(page, 'Rückfrage zum Nicht-Senden');
  await cancel(page);
  await button(page, 'Schließen').click();
  await button(page, 'Zurück').click();
  await openProfile(page);
  await button(page, 'Abmelden').click();
  await check(page, 'Rückfrage zum Abmelden mit wartenden Einträgen');
  await cancel(page);
  const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60_000).toISOString();
  const { error } = await adminClient().from('games').update({ started_at: daysAgo(5), ended_at: daysAgo(3) }).eq('id', game.gameId);
  if (error) throw error;
  await context.setOffline(false);
  await expect(button(page, 'Verwerfen')).toBeVisible();
  await expect(button(page, 'Verstanden')).toBeVisible();
  await expect(button(page, 'In Fotos sichern')).toBeEnabled();
  await check(page, 'Nicht angenommene Einträge');
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`S92, G81, G84 kein Knopf besteht nur aus Schrift, jeder sieht aus wie in der Tabelle (${colorScheme === 'light' ? 'hell' : 'dunkel'})`, () => {
    test.use({ colorScheme });

    test('Anmeldung, Startseite, Profil und Einladung', async ({ page }) => visitAccountPages(page));
    test('Spiel vor dem Start', async ({ page }) => visitBeforeStart(page));
    test('laufendes Spiel: Karten, Verlauf, Foto auf Nachtblau', async ({ page }) => {
      // Nur ein iPhone, das Mitteilungen kann, sieht die Frage danach.
      await useIphone(page);
      await visitRunning(page);
    });
    test('laufendes und beendetes Spiel beim Ersteller', async ({ page }) => visitCreator(page));
    test('ohne Netz und nicht angenommen', async ({ page, context }) => visitQueue(page, context));
  });
}

// Eigene Tests: WebKit unter Linux kann nicht aufnehmen, dort öffnet sich die Kamera nicht (tests/support/video-support.ts).
test.describe('Kamera', () => {
  const openCamera = async (page: Page) => {
    await fakeCamera(page);
    const { anna } = await runningGame();
    await signIn(page, anna.email, 'Anna');
    await needsRecording(page);
    await gameEntry(page).click();
    await openCell(page, VIDEO);
    await button(page, 'Video aufnehmen').click();
    await expect(button(page, 'Kamera wechseln')).toBeEnabled();
  };

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`S92 Kamera und aufgenommenes Video, auch „Verwenden“ und „Neu aufnehmen“ (${colorScheme === 'light' ? 'hell' : 'dunkel'}) @chromium`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await openCamera(page);
      await check(page, 'Kamera');
      await button(page, 'Aufnahme starten').click();
      await page.waitForTimeout(1500);
      await button(page, 'Aufnahme stoppen').click();
      await expect(button(page, 'Verwenden')).toBeVisible();
      await check(page, 'Aufgenommenes Video');
    });
  }

  test('G82 mit großer Schrift auf dem iPhone SE rutscht „Kamera wechseln“ unter „Abbrechen“ @chromium', async ({ page }) => {
    await page.setViewportSize(SE);
    await openCamera(page);
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    await expectBelow(page, 'Abbrechen', 'Kamera wechseln');
    expect(await sticksOut(page.getByRole('dialog', { name: 'Video aufnehmen' }))).toEqual([]);
  });
});

test.describe('verboten', () => {
  test('V69 ein gesperrter Knopf sieht gesperrt aus, hebt sich nicht hervor und tut nichts @chromium', async ({ page }) => {
    await tomBeforeStart(page);
    await openCell(page, 2);
    await page.getByRole('dialog').getByRole('textbox').first().fill('');
    const save = button(page, 'Speichern');
    await expect(save).toBeDisabled();
    expect(await save.evaluate((element) => Number(getComputedStyle(element).opacity))).toBeLessThan(0.7);
    const before = await pressStyle(save);
    await pressDown(page, save);
    // Länger als die Animation, damit ein verspätetes Hervorheben auffiele.
    await page.waitForTimeout(300);
    expect(await pressStyle(save)).toEqual(before);
    await page.mouse.up();
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page).getByRole('alert')).toHaveCount(0);
  });
});

/** Drückt nacheinander jeden sichtbaren Knopf, ohne ihn auszulösen; liefert die, die sich dabei nicht verändern. */
async function silentButtons(page: Page): Promise<string[]> {
  const silent: string[] = [];
  const buttons = page.locator(`button:enabled:not(:is(${NO_BUTTONS}))`).filter({ visible: true });
  for (const target of await buttons.all()) {
    const before = await pressStyle(target);
    await pressDown(page, target);
    const during = await pressStyle(target);
    await pressAway(page);
    if (during.boxShadow === before.boxShadow) silent.push((await target.textContent())!);
  }
  return silent;
}

/** Ob etwas über seinen Rand oder über den Bildschirm hinausragt. */
const sticksOut = (area: Locator) =>
  area.evaluate((element) =>
    [...element.querySelectorAll('button')]
      .filter((target) => {
        const [box, around] = [target.getBoundingClientRect(), target.parentElement!.getBoundingClientRect()];
        const outside = box.left < around.left - 1 || box.right > around.right + 1 || box.right > document.documentElement.clientWidth;
        return box.width > 0 && (outside || target.scrollWidth > target.clientWidth + 1);
      })
      .map((target) => target.textContent),
  );

test.describe('Grenzfälle', () => {
  test('jeder Knopf hebt sich beim Antippen hervor, auch auf Startseite, Spielseite und in den Einstellungen', async ({ page }) => {
    await tomBeforeStart(page);
    expect(await silentButtons(page)).toEqual([]);
    await openSettings(page);
    expect((await visibleButtons(page)).length).toBeGreaterThan(5);
    expect(await silentButtons(page)).toEqual([]);
    await closeSettings(page);
    await button(page, 'Zurück').click();
    expect(await silentButtons(page)).toEqual([]);
  });

  test('ein Tipp ganz am Rand zählt, obwohl der Knopf dabei schrumpft (unabhängige Prüfung, M1)', async ({ page }) => {
    const { anna } = await runningGame();
    await signIn(page, anna.email, 'Anna');
    await gameEntry(page).click();
    for (const edge of ['links', 'rechts', 'oben', 'unten']) {
      await openCell(page, PLAIN);
      const box = (await button(page, 'Schließen').boundingBox())!;
      const x = { links: box.x + 2, rechts: box.x + box.width - 2 }[edge] ?? box.x + box.width / 2;
      const y = { oben: box.y + 0.5, unten: box.y + box.height - 0.5 }[edge] ?? box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      // Bis der Knopf ganz geschrumpft ist.
      await page.waitForTimeout(200);
      await page.mouse.up();
      await expect(dialog(page), edge).toHaveCount(0);
    }
  });

  test('G80 mit „Bewegung reduzieren“ hebt sich der Knopf ohne Bewegung hervor', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    const target = button(page, 'Code schicken');
    const before = await pressStyle(target);
    await pressDown(page, target);
    const during = await pressStyle(target);
    expect(during.boxShadow).not.toBe(before.boxShadow);
    expect(during.transform).toBe('none');
    // Losgelassen klingt die Hervorhebung auch hier aus, sonst sähe man einen kurzen Tipp kaum (unabhängige Prüfung, G2).
    expect(before.transitionDuration).not.toBe('0s');
    await pressAway(page);
  });

  test('G82 große Schrift auf dem iPhone SE: Knöpfe rutschen untereinander, nichts steht über', async ({ page }) => {
    await page.setViewportSize(SE);
    const game = await runningGame();
    await requestFrom(game, game.ben.email, game.carla.id);
    await signIn(page, game.carla.email, 'Carla');
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    await expectBelow(page, 'Bestätigen', 'Ablehnen');
    expect(await sticksOut(page.locator('main'))).toEqual([]);
    await gameEntry(page).click();
    await expect(page.getByTestId('brett')).toBeVisible();
    expect(await sticksOut(page.locator('main').filter({ visible: true }))).toEqual([]);
  });

  test('G83 unterstrichene Namen in der Rangliste und Links sehen aus wie bisher', async ({ page }) => {
    const { anna } = await runningGame();
    await signIn(page, anna.email, 'Anna');
    await gameEntry(page).click();
    await openTab(page, 'Rangliste');
    const looks = await button(page, 'Tom').evaluate((element) => {
      const { backgroundColor, boxShadow, textDecorationLine } = getComputedStyle(element);
      return { backgroundColor, boxShadow, textDecorationLine };
    });
    expect(looks).toEqual({ backgroundColor: 'rgba(0, 0, 0, 0)', boxShadow: 'none', textDecorationLine: 'underline' });
    await pressDown(page, button(page, 'Tom'));
    expect((await pressStyle(button(page, 'Tom'))).boxShadow).toBe('none');
    await pressAway(page);
  });
});
