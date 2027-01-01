// Foto als Nachweis und Verlauf (Issue #9, Szenarien S30–S38, G20, G21, G23, G24, S60), in iPhone-Größe mit WebKit gegen
// die lokale Supabase. Tom (Ersteller), Anna, Ben, Carla, alle Adressen, Aufgaben und Fotos sind erfunden.
// Der mit `@chromium` markierte Test läuft zusätzlich mit Chromium in Android-Größe (Issue #90).
import { randomUUID } from 'node:crypto';
import { test as base, expect, type Page } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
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
import { LOCATION_MARK, cameraPhoto, heicPhoto, shortVideo } from '../support/photo';
import { openTab } from '../support/tabs';
import { closeSettings, openSettings } from '../support/settings';

// Ohne Service Worker, weil Playwright Anfragen einer von ihm gesteuerten Seite nicht zuverlässig abfängt.
const test = base.extend({ serviceWorkers: 'block' });

const OFFLINE = 'Keine Verbindung. Versuch es gleich noch einmal.';
const UPLOAD_FAILED = 'Das Foto konnte nicht hochgeladen werden. Versuch es noch einmal.';
const KOPFSTAND = 'Kopfstand mit Skiern';

type Name = 'Tom' | 'Anna' | 'Ben' | 'Carla';
type Person = { id: string; client: SupabaseClient };
type Game = { gameId: string; people: Record<Name, Person> };

async function signIn(page: Page, email: string, name: string) {
  await page.goto('/');
  await page.getByLabel('Deine Mail-Adresse').fill(email);
  await page.getByRole('button', { name: 'Code schicken' }).click();
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(email)).code);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await expect(page.getByRole('heading', { name: `Hallo ${name}`, exact: true })).toBeVisible();
}

/**
 * Laufendes 3×3-Spiel von Tom mit Anna, Ben und Carla; in der App angemeldet ist `me`, die anderen handeln über die
 * Schnittstelle. Oben links „Kopfstand mit Skiern“ mit Nachweis Foto, daneben Foto und Bestätigung, der Rest ohne.
 */
async function runningGame(page: Page, me: Name): Promise<Game> {
  const people = {} as Record<Name, Person>;
  let myEmail = '';
  for (const name of ['Tom', 'Anna', 'Ben', 'Carla'] as const) {
    const email = uniqueEmail(name.toLowerCase());
    const id = await createAccount(email, name);
    if (name === me) myEmail = email;
    people[name] = { id, client: name === me ? adminClient() : await signedInClient(email) };
  }
  const gameId = await createGameFor(people.Tom.id, { size: 3, shuffle_per_player: false });
  const tasks = fullBoard(3);
  tasks[0] = { ...tasks[0]!, text: KOPFSTAND, proof_types: ['photo'] };
  tasks[1] = { ...tasks[1]!, proof_types: ['photo'] };
  tasks[2] = { ...tasks[2]!, text: 'Als Erster am Lift', proof_types: ['confirmation'] };
  await addTasks(gameId, tasks);
  for (const name of ['Anna', 'Ben', 'Carla'] as const) await addPlayer(gameId, people[name].id);
  await startGame(gameId);
  await signIn(page, myEmail, me);
  return { gameId, people };
}

async function taskId(gameId: string, text = KOPFSTAND): Promise<string> {
  const { data, error } = await adminClient().from('tasks').select('id').eq('game_id', gameId).eq('text', text).single();
  if (error) throw error;
  return (data as { id: string }).id;
}

/** Jemand anderes lädt ein Foto hoch; liefert den Pfad der Datei. */
async function photoFrom(page: Page, person: Person, gameId: string, text = KOPFSTAND, color = 'steelblue'): Promise<string> {
  const task = await taskId(gameId, text);
  const path = `${gameId}/${person.id}/${task}/${randomUUID()}.jpg`;
  const file = new Blob([new Uint8Array(await cameraPhoto(page, color, 900, 1200))], { type: 'image/jpeg' });
  const { error } = await person.client.storage.from('evidence').upload(path, file);
  if (error) throw error;
  const added = await person.client.rpc('add_photo', { task, photo: path });
  if (added.error) throw added.error;
  return path;
}

/** Was im Speicher zu diesem Spiel liegt, über alle Mitspieler und Felder. */
async function filesOf(gameId: string): Promise<string[]> {
  const storage = adminClient().storage.from('evidence');
  const names = async (folder: string) => ((await storage.list(folder)).data ?? []).map((entry) => `${folder}/${entry.name}`);
  const players = await names(gameId);
  const fields = (await Promise.all(players.map(names))).flat();
  return (await Promise.all(fields.map(names))).flat();
}

async function checkedAt(gameId: string, person: Person, text = KOPFSTAND): Promise<string | null> {
  const task = await taskId(gameId, text);
  const { data } = await adminClient().from('board_cells').select('checked_at').eq('user_id', person.id).eq('task_id', task).single();
  return (data as { checked_at: string | null }).checked_at;
}

async function openGame(page: Page) {
  await page.reload();
  await page.getByRole('button', { name: /^Skiurlaub 2027/ }).click();
  await expect(page.getByTestId('brett')).toBeVisible();
}

const cell = (page: Page, text = KOPFSTAND) => page.getByTestId('brett').getByRole('button', { name: new RegExp(text) });
const card = (page: Page) => page.getByRole('dialog');
const cardPhoto = (page: Page) => card(page).getByRole('img', { name: `Foto zu ‚${KOPFSTAND}‘` });
const feed = (page: Page) => page.getByRole('tabpanel', { name: 'Verlauf' });
const entries = (page: Page) => feed(page).getByRole('listitem');

/** Wählt eine Datei über den Knopf, wie das iPhone nach „Foto aufnehmen“ oder „Fotomediathek“. */
async function choose(page: Page, button: string, file: { name: string; mimeType: string; buffer: Buffer }) {
  const chooser = page.waitForEvent('filechooser');
  await card(page).getByRole('button', { name: button }).click();
  await (await chooser).setFiles(file);
}

const jpeg = async (page: Page, color?: string) => ({ name: 'IMG_0001.JPG', mimeType: 'image/jpeg', buffer: await cameraPhoto(page, color) });

/** Zwei Links zum selben Foto aus derselben Sekunde sind gleich; auf dem Handy liegt dazwischen immer mehr Zeit. */
const nextSecond = (page: Page) => page.waitForTimeout(1100);

/** Ob ein Bild geladen ist, und seine wirkliche Größe. */
const pixels = (page: Page, locator = cardPhoto(page)) =>
  locator.evaluate((image: HTMLImageElement) => ({ width: image.naturalWidth, height: image.naturalHeight }));

test.describe('Anna und ihr Foto', () => {
  test('S30, S38 hinzufügen: verkleinert, aufrecht, ohne Ortsangaben; Feld erledigt, im Verlauf mit Foto @chromium', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Anna');
    await openGame(page);
    await openTab(page, 'Verlauf');
    await expect(feed(page).getByText('Noch nichts geschafft. Los geht’s!')).toBeVisible();
    await openTab(page, 'Brett');
    await cell(page).click();
    await expect(card(page).getByText('Nachweis: Foto', { exact: true })).toBeVisible();
    await choose(page, 'Foto hinzufügen', await jpeg(page));
    await expect(card(page)).toHaveCount(0);
    await expect(cell(page)).toHaveAccessibleName(/erledigt/);
    await expect(page.getByText('1 von 9 erledigt')).toBeVisible();
    await openTab(page, 'Verlauf');
    await expect(entries(page)).toHaveCount(1);
    await expect(entries(page).first()).toContainText(`Anna hat ‚${KOPFSTAND}‘ geschafft`);
    await expect(entries(page).first()).toContainText(/heute \d\d:\d\d/);
    await openTab(page, 'Brett');

    const [path] = await filesOf(gameId);
    expect(path).toContain(`${gameId}/${people.Anna.id}/`);
    const { data } = await adminClient().storage.from('evidence').download(path!);
    const stored = Buffer.from(await data!.arrayBuffer());
    expect([stored[0], stored[1]]).toEqual([0xff, 0xd8]);
    expect(stored.includes(LOCATION_MARK)).toBe(false);
    expect(stored.includes('Exif')).toBe(false);

    await cell(page).click();
    await expect(card(page).getByText('Erledigt', { exact: true })).toBeVisible();
    // Quer gespeichert (2400 × 1800), aber hochkant aufgenommen.
    await expect.poll(() => pixels(page)).toEqual({ width: 1200, height: 1600 });
  });

  test('S38 ein Foto im HEIC-Format kommt als JPEG an', async ({ page }) => {
    test.skip(process.platform !== 'darwin', 'HEIC erzeugen und lesen kann nur ein Mac, wie das iPhone');
    const { gameId } = await runningGame(page, 'Anna');
    await openGame(page);
    await cell(page).click();
    await choose(page, 'Foto hinzufügen', { name: 'IMG_0002.HEIC', mimeType: 'image/heic', buffer: heicPhoto(await cameraPhoto(page)) });
    await expect(cell(page)).toHaveAccessibleName(/erledigt/);
    const { data } = await adminClient().storage.from('evidence').download((await filesOf(gameId))[0]!);
    const stored = Buffer.from(await data!.arrayBuffer());
    expect([stored[0], stored[1]]).toEqual([0xff, 0xd8]);
    expect(stored.includes(LOCATION_MARK)).toBe(false);
    expect(stored.includes('Exif')).toBe(false);
    await cell(page).click();
    await expect.poll(() => pixels(page)).toEqual({ width: 1200, height: 1600 });
  });

  test('S30 solange es hochlädt, steht es da; schließt man die Karte, läuft es weiter', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Anna');
    await openGame(page);
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(/\/storage\/v1\/object\/evidence\//, async (route) => {
      await held;
      await route.continue();
    });
    await cell(page).click();
    await choose(page, 'Foto hinzufügen', await jpeg(page));
    await expect(card(page).getByText('Foto wird hochgeladen …')).toBeVisible();
    await expect(card(page).getByRole('button', { name: 'Foto hinzufügen' })).toHaveCount(0);
    expect(await checkedAt(gameId, people.Anna)).toBeNull();
    await card(page).getByRole('button', { name: 'Schließen' }).click();
    await cell(page).click();
    await expect(card(page).getByText('Foto wird hochgeladen …')).toBeVisible();
    release();
    await expect(card(page)).toHaveCount(0);
    await expect(cell(page)).toHaveAccessibleName(/erledigt/);
  });

  test('S32 ersetzen: Zeitpunkt bleibt, nur das neue Foto liegt noch im Speicher', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Anna');
    await openGame(page);
    await cell(page).click();
    await choose(page, 'Foto hinzufügen', await jpeg(page));
    await expect(cell(page)).toHaveAccessibleName(/erledigt/);
    const [old] = await filesOf(gameId);
    const before = await checkedAt(gameId, people.Anna);
    await cell(page).click();
    await choose(page, 'Foto ersetzen', await jpeg(page, 'darkorange'));
    await expect(card(page)).toHaveCount(0);
    await expect.poll(async () => (await filesOf(gameId)).length).toBe(1);
    expect(await filesOf(gameId)).not.toEqual([old]);
    expect(await checkedAt(gameId, people.Anna)).toBe(before);
    await cell(page).click();
    await expect.poll(() => pixels(page)).toEqual({ width: 1200, height: 1600 });
  });

  test('S33 „Doch nicht erledigt“ mit Rückfrage löscht Foto und Haken', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Anna');
    await openGame(page);
    await cell(page).click();
    await choose(page, 'Foto hinzufügen', await jpeg(page));
    await expect(cell(page)).toHaveAccessibleName(/erledigt/);
    await cell(page).click();
    await card(page).getByRole('button', { name: 'Doch nicht erledigt' }).click();
    await expect(card(page).getByText(`Foto löschen und Haken bei ‚${KOPFSTAND}‘ zurücknehmen?`)).toBeVisible();
    await card(page).getByRole('button', { name: 'Löschen' }).click();
    await expect(card(page)).toHaveCount(0);
    await expect(page.getByText('0 von 9 erledigt')).toBeVisible();
    await openTab(page, 'Verlauf');
    await expect(feed(page).getByText('Noch nichts geschafft. Los geht’s!')).toBeVisible();
    expect(await checkedAt(gameId, people.Anna)).toBeNull();
    await expect.poll(() => filesOf(gameId)).toEqual([]);
  });

  test('S34 Tom hat das Foto entfernt: Anna sieht es in der Karte und kann ein neues hinzufügen', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Anna');
    await openGame(page);
    await cell(page).click();
    await choose(page, 'Foto hinzufügen', await jpeg(page));
    await expect(cell(page)).toHaveAccessibleName(/erledigt/);
    const { error } = await people.Tom.client.rpc('remove_photo', { photo: (await filesOf(gameId))[0] });
    expect(error).toBeNull();
    await openGame(page);
    await expect(cell(page)).not.toHaveAccessibleName(/erledigt/);
    await cell(page).click();
    await expect(card(page).getByText('Tom hat dein Foto entfernt.')).toBeVisible();
    await choose(page, 'Foto hinzufügen', await jpeg(page));
    await expect(cell(page)).toHaveAccessibleName(/erledigt/);
    await cell(page).click();
    await expect(card(page).getByText('Tom hat dein Foto entfernt.')).toHaveCount(0);
  });

  test('S35, V35 nach dem Ende: nur noch „Foto löschen“; das Feld bleibt erledigt', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Anna');
    await openGame(page);
    await cell(page).click();
    await choose(page, 'Foto hinzufügen', await jpeg(page));
    await expect(cell(page)).toHaveAccessibleName(/erledigt/);
    await endGame(gameId);
    await openGame(page);
    await cell(page).click();
    await expect(cardPhoto(page)).toBeVisible();
    await expect(card(page).getByRole('button', { name: 'Foto ersetzen' })).toHaveCount(0);
    await expect(card(page).getByRole('button', { name: 'Doch nicht erledigt' })).toHaveCount(0);
    await card(page).getByRole('button', { name: 'Foto löschen' }).click();
    await expect(card(page).getByText('Foto löschen?', { exact: true })).toBeVisible();
    await card(page).getByRole('button', { name: 'Löschen', exact: true }).click();
    await expect(card(page)).toHaveCount(0);
    await expect(cell(page)).toHaveAccessibleName(/erledigt/);
    expect(await checkedAt(gameId, people.Anna)).not.toBeNull();
    await expect.poll(() => filesOf(gameId)).toEqual([]);
    await openTab(page, 'Verlauf');
    await expect(entries(page)).toHaveCount(1);
    await expect(feed(page).getByRole('img')).toHaveCount(0);
  });
});

test.describe('wenn etwas nicht klappt', () => {
  // Ohne Netz wartet ein neues Foto seit #41 auf dem Handy; „Foto ersetzen“ bringt die Meldung (ohne-netz.spec.ts, V44).

  test('G20 der Speicher nimmt das Foto nicht an: eigene Meldung, auch wenn die Karte schon zu ist', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Anna');
    await openGame(page);
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(/\/storage\/v1\/object\/evidence\//, async (route) => {
      await held;
      await route.fulfill({ status: 500, json: { statusCode: '500', error: 'Internal', message: 'kaputt' } });
    });
    await cell(page).click();
    await choose(page, 'Foto hinzufügen', await jpeg(page));
    await card(page).getByRole('button', { name: 'Schließen' }).click();
    release();
    await expect(page.getByRole('alert')).toHaveText(`${KOPFSTAND}: ${UPLOAD_FAILED}`);
    await cell(page).click();
    await expect(card(page).getByRole('alert')).toHaveText(UPLOAD_FAILED);
    expect(await checkedAt(gameId, people.Anna)).toBeNull();
    expect(await filesOf(gameId)).toEqual([]);
  });

  // Zwei feste Fälle: Mit einem Enddatum von gestern hing es von der Uhrzeit ab, ob die Nachfrist noch lief und das Löschen
  // überhaupt geprüft wurde (Issue #140, F15).
  for (const [when, uploaded] of [['in der Nachfrist', true], ['nach der Nachfrist', false]] as const) {
    test(`V35 das Spiel ist inzwischen vorbei, ${when}: „Das Spiel ist vorbei.“, keine Datei bleibt`, async ({ page }) => {
      const { gameId, people } = await runningGame(page, 'Anna');
      await openGame(page);
      const file = await jpeg(page);
      await cell(page).click();
      if (uploaded) expect((await people.Tom.client.rpc('end_game', { game: gameId })).error).toBeNull();
      else await endGame(gameId, 2);
      const upload = page.waitForResponse((response) => response.url().includes('/storage/v1/object/evidence/') && response.request().method() === 'POST');
      await choose(page, 'Foto hinzufügen', file);
      // In der Nachfrist nimmt der Speicher die Datei noch an; die Datenbank lehnt ab, und die App löscht sie wieder.
      expect((await upload).ok()).toBe(uploaded);
      await expect(card(page).getByRole('alert')).toHaveText('Das Spiel ist vorbei.');
      // Die Meldung steht schon da, während die App die Datei noch löscht.
      await expect.poll(() => filesOf(gameId)).toEqual([]);
    });
  }

  test('G21 ein echtes Video, das Safari auch als Bild lesen könnte: „Diese Datei ist kein Foto.“ (Prüfung, Befund 2)', async ({ page }) => {
    const { gameId } = await runningGame(page, 'Anna');
    await openGame(page);
    const video = await shortVideo(page);
    test.skip(!video, 'Dieser Browser kann kein MP4 aufnehmen');
    await cell(page).click();
    await choose(page, 'Foto hinzufügen', { name: 'fahrt.mp4', mimeType: 'video/mp4', buffer: video! });
    await expect(card(page).getByRole('alert')).toHaveText('Diese Datei ist kein Foto.');
    expect(await filesOf(gameId)).toEqual([]);
  });

  test('G21 ein Video oder eine andere Datei: „Diese Datei ist kein Foto.“', async ({ page }) => {
    const { gameId } = await runningGame(page, 'Anna');
    await openGame(page);
    await cell(page).click();
    for (const file of [
      { name: 'fahrt.mov', mimeType: 'video/quicktime', buffer: Buffer.from('kein Bild') },
      { name: 'notiz.txt', mimeType: 'text/plain', buffer: Buffer.from('kein Bild') },
      { name: 'angeblich.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('kein Bild') },
    ]) {
      await choose(page, 'Foto hinzufügen', file);
      await expect(card(page).getByRole('alert')).toHaveText('Diese Datei ist kein Foto.');
    }
    expect(await filesOf(gameId)).toEqual([]);
  });
});

test.describe('die anderen', () => {
  test('S37 Ben öffnet Annas Brett: Die Karte zeigt das Foto, ohne Knöpfe zum Ändern', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Ben');
    await photoFrom(page, people.Anna, gameId);
    await openGame(page);
    await openTab(page, 'Rangliste');
    await page.getByRole('list', { name: 'Rangliste' }).getByRole('button', { name: 'Anna' }).click();
    await expect(page.getByRole('heading', { name: 'Brett von Anna' })).toBeVisible();
    await cell(page).click();
    await expect(cardPhoto(page)).toBeVisible();
    await expect.poll(() => pixels(page)).toEqual({ width: 1200, height: 900 });
    await expect(card(page).getByRole('button')).toHaveText(['Schließen']);
  });

  for (const ended of [false, true]) {
    test(`S34, S35 Tom entfernt Annas Foto ${ended ? 'nach dem Ende: Das Feld bleibt erledigt' : 'im laufenden Spiel: Das Feld ist offen'}`, async ({ page }) => {
      const { gameId, people } = await runningGame(page, 'Tom');
      await photoFrom(page, people.Anna, gameId);
      if (ended) await endGame(gameId);
      await openGame(page);
      await openTab(page, 'Rangliste');
      await page.getByRole('list', { name: 'Rangliste' }).getByRole('button', { name: 'Anna' }).click();
      await cell(page).click();
      await card(page).getByRole('button', { name: 'Foto entfernen' }).click();
      const question = ended ? 'Annas Foto entfernen?' : 'Annas Foto entfernen? Das Feld ist dann wieder offen.';
      await expect(card(page).getByText(question, { exact: true })).toBeVisible();
      await card(page).getByRole('button', { name: 'Entfernen', exact: true }).click();
      await expect(card(page)).toHaveCount(0);
      if (ended) await expect(cell(page)).toHaveAccessibleName(/erledigt/);
      else await expect(cell(page)).not.toHaveAccessibleName(/erledigt/);
      await expect.poll(() => filesOf(gameId)).toEqual([]);
      await page.getByRole('button', { name: 'Zurück' }).click();
      await openTab(page, 'Verlauf');
      await expect(feed(page)).toBeVisible();
      await expect(entries(page)).toHaveCount(ended ? 1 : 0);
      await expect(feed(page).getByRole('img')).toHaveCount(0);
    });
  }

  test('G23 Tom entfernt Anna: Ihre Fotos verschwinden aus Verlauf und Speicher', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Tom');
    await photoFrom(page, people.Anna, gameId);
    await openGame(page);
    await openTab(page, 'Verlauf');
    await expect(entries(page)).toHaveCount(1);
    await openSettings(page);
    page.on('dialog', (dialog) => void dialog.accept());
    await page.getByRole('button', { name: 'Anna entfernen' }).click();
    await closeSettings(page);
    await expect(feed(page)).toBeVisible();
    await expect(entries(page)).toHaveCount(0);
    await expect.poll(() => filesOf(gameId)).toEqual([]);
  });

  test('S60 Fotos aus dem Spiel eines gelöschten Kontos löscht die nächste geöffnete App', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Carla');
    await photoFrom(page, people.Anna, gameId);
    expect((await adminClient().auth.admin.deleteUser(people.Tom.id)).error).toBeNull();
    expect(await filesOf(gameId)).toHaveLength(1);
    await page.reload();
    await expect(page.getByText('Noch keine Spiele.')).toBeVisible();
    await expect.poll(() => filesOf(gameId)).toEqual([]);
  });
});

test.describe('Verlauf', () => {
  test('S36 neueste zuerst; ein Tipp aufs Foto zeigt es bildschirmfüllend', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Tom');
    await photoFrom(page, people.Anna, gameId);
    const { data } = await people.Anna.client.rpc('request_confirmation', { task: await taskId(gameId, 'Als Erster am Lift') });
    await people.Carla.client.rpc('answer_request', { request: data as string, confirm: true });
    for (const number of [7, 8, 9]) await people.Ben.client.rpc('check_cell', { task: await taskId(gameId, `Aufgabe ${number}`) });
    await openGame(page);
    await openTab(page, 'Verlauf');
    await expect(entries(page)).toHaveCount(6);
    await expect(entries(page).nth(0)).toContainText('Ben hat ein Bingo!');
    await expect(entries(page).nth(1)).toContainText('Ben hat ‚Aufgabe 9‘ geschafft');
    await expect(entries(page).nth(4)).toContainText('Anna hat ‚Als Erster am Lift‘ geschafft · bestätigt von Carla');
    await expect(entries(page).nth(5)).toContainText(`Anna hat ‚${KOPFSTAND}‘ geschafft`);
    await entries(page).nth(5).getByRole('button', { name: `Foto zu ‚${KOPFSTAND}‘ groß zeigen` }).click();
    const viewer = page.getByRole('dialog', { name: `Anna hat ‚${KOPFSTAND}‘ geschafft` });
    const box = await viewer.boundingBox();
    expect(box).toMatchObject({ x: 0, y: 0, width: 390 });
    expect(box!.height).toBeGreaterThanOrEqual(page.viewportSize()!.height - 1);
    await expect.poll(() => pixels(page, viewer.getByRole('img'))).toMatchObject({ width: 1200 });
    await viewer.getByRole('button', { name: 'Schließen' }).click();
    await expect(viewer).toHaveCount(0);
  });

  test('G24 mehr als 20 Einträge: „Mehr laden“ zeigt den Rest und verschwindet', async ({ page, context }) => {
    const { gameId, people } = await runningGame(page, 'Tom');
    const now = new Date().toISOString();
    for (const name of ['Anna', 'Ben'] as const) {
      await adminClient().from('board_cells').update({ checked_at: now, arrived_at: now }).eq('game_id', gameId).eq('user_id', people[name].id);
    }
    await openGame(page);
    await openTab(page, 'Verlauf');
    await expect(entries(page)).toHaveCount(20);
    const more = feed(page).getByRole('button', { name: 'Mehr laden' });
    await context.setOffline(true);
    await more.click();
    await expect(feed(page).getByRole('alert')).toHaveText(OFFLINE);
    await expect(entries(page)).toHaveCount(20);
    await context.setOffline(false);
    await more.click();
    // Je Person 9 Felder und 8 Bingos.
    await expect(entries(page)).toHaveCount(34);
    await expect(more).toHaveCount(0);
  });

  for (const [what, address, message] of [
    // Reißt schon die Abfrage nach dem Link ab, gilt das als „kein Netz“ (#40, G34).
    ['der Link ließ sich nicht holen', /\/storage\/v1\/object\/sign\/evidence$/, 'Ohne Netz nicht verfügbar'],
    ['das Bild brach beim Laden ab', /\/storage\/v1\/object\/sign\/evidence\/.+token=/, 'Das Foto lädt gerade nicht.'],
  ] as const) {
    test(`${what}: Nach dem Zurückkehren in die App ist das Foto da (Prüfung, Befund 1)`, async ({ page }) => {
      const { gameId, people } = await runningGame(page, 'Tom');
      await photoFrom(page, people.Anna, gameId);
      await page.route(address, (route) => route.abort());
      await openGame(page);
      await openTab(page, 'Verlauf');
      await expect(entries(page).first()).toContainText(message);
      await page.unrouteAll();
      await nextSecond(page);
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await expect.poll(() => feed(page).getByRole('img').evaluateAll((all) => all.map((image) => (image as HTMLImageElement).naturalWidth))).toEqual([1200]);
    });
  }

  test('nach zwei Stunden holt die App beim Zurückkehren neue Links (Prüfung, Befund 1)', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Tom');
    await photoFrom(page, people.Anna, gameId);
    await openGame(page);
    await openTab(page, 'Verlauf');
    const image = feed(page).getByRole('img');
    const old = (await image.getAttribute('src'))!;
    await nextSecond(page);
    await page.evaluate(() => {
      const now = Date.now;
      Date.now = () => now() + 2 * 3600_000;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect(image).not.toHaveAttribute('src', old);
  });

  for (const first of ['Neuladen', 'Mehr laden'] as const) {
    test(`„Mehr laden“ während der Verlauf neu lädt, zuerst antwortet „${first}“: nichts fehlt (Prüfung, Befund 5)`, async ({ page }) => {
      const { gameId, people } = await runningGame(page, 'Tom');
      const now = new Date(Date.now() - 60_000).toISOString();
      for (const name of ['Anna', 'Ben'] as const) {
        await adminClient().from('board_cells').update({ checked_at: now, arrived_at: now }).eq('game_id', gameId).eq('user_id', people[name].id);
      }
      await openGame(page);
      await openTab(page, 'Verlauf');
      await expect(entries(page)).toHaveCount(20);
      await openTab(page, 'Brett');
      const held = { Neuladen: () => {}, 'Mehr laden': () => {} };
      const waiting = { Neuladen: new Promise<void>((go) => (held.Neuladen = go)), 'Mehr laden': new Promise<void>((go) => (held['Mehr laden'] = go)) };
      const answered: string[] = [];
      await page.route(/\/rpc\/game_feed/, async (route) => {
        const kind = (route.request().postDataJSON() as { before_key: string | null }).before_key ? 'Mehr laden' : 'Neuladen';
        await waiting[kind];
        await route.continue();
        answered.push(kind);
      });
      await cell(page, 'Aufgabe 9').click();
      await card(page).getByRole('button', { name: 'Erledigt' }).click();
      await expect(card(page)).toHaveCount(0);
      await openTab(page, 'Verlauf');
      await feed(page).getByRole('button', { name: 'Mehr laden' }).click();
      held[first]();
      await expect.poll(() => answered).toContain(first);
      await page.waitForTimeout(300);
      held.Neuladen();
      held['Mehr laden']();
      // Je Person 9 Felder und 8 Bingos, dazu Toms Haken ganz oben.
      await expect(entries(page)).toHaveCount(35);
      await expect(entries(page).first()).toContainText('Tom hat ‚Aufgabe 9‘ geschafft');
    });
  }

  test('lädt der Speicher kein Foto, bleibt der Verlauf lesbar und das Brett bespielbar', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Tom');
    await photoFrom(page, people.Anna, gameId);
    await page.route(/\/storage\/v1\/object\/sign\//, (route) => route.fulfill({ status: 500, json: { message: 'kaputt' } }));
    await openGame(page);
    await openTab(page, 'Verlauf');
    await expect(entries(page).first()).toContainText(`Anna hat ‚${KOPFSTAND}‘ geschafft`);
    await expect(entries(page).first()).toContainText('Das Foto lädt gerade nicht.');
    await openTab(page, 'Brett');
    await cell(page, 'Aufgabe 9').click();
    await card(page).getByRole('button', { name: 'Erledigt' }).click();
    await expect(page.getByText('1 von 9 erledigt')).toBeVisible();
  });
});
