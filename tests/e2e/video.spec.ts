// Video als Nachweis (Issue #10, Szenarien S39–S47, V40, G25–G30, S62), in iPhone-Größe mit WebKit gegen die lokale
// Supabase. Tom (Ersteller), Ben, Carla, alle Adressen, Aufgaben, Orte und Videos sind erfunden, auch die Kamera.
// Die mit `@chromium` markierten Tests laufen zusätzlich mit Chromium: Auf GitHub kann nur er aufnehmen und abspielen
// (tests/support/video-support.ts). Alles andere mit echten Videos prüft nur ein Lauf auf dem Mac.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test as base, expect, type Page } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { askedFor, cameraRuns, expectCameraOff, fakeCamera, interruptCamera } from '../support/camera';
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
import { LOCATION_MARK, cameraPhoto } from '../support/photo';
import { needsLibraryVideo, needsRecording } from '../support/video-support';
import { openTab } from '../support/tabs';

// Ohne Service Worker, weil Playwright Anfragen einer von ihm gesteuerten Seite nicht zuverlässig abfängt.
const test = base.extend({ serviceWorkers: 'block' });

const RUECKWAERTS = 'Rückwärts fahren';
const UPLOAD_FAILED = 'Das Video konnte nicht hochgeladen werden. Versuch es noch einmal.';
// Videos gehen seit #74 über das fortsetzbare Hochladen hinaus; in einem Stück nur, wenn der Speicher das ablehnt.
const VIDEO_UPLOAD = /\/storage\/v1\/(object\/evidence-videos|upload\/resumable)/;

type Name = 'Tom' | 'Ben' | 'Carla';
type Person = { id: string; client: SupabaseClient };
type Game = { gameId: string; people: Record<Name, Person> };

const library = (name: string) => ({ name: 'IMG_0007.MOV', mimeType: 'video/quicktime', buffer: readFileSync(new URL(`../support/videos/${name}`, import.meta.url)) });

async function signIn(page: Page, email: string, name: string) {
  await page.goto('/');
  await page.getByLabel('Deine Mail-Adresse').fill(email);
  await page.getByRole('button', { name: 'Code schicken' }).click();
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(email)).code);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await expect(page.getByRole('heading', { name: `Hallo ${name}`, exact: true })).toBeVisible();
}

/** Laufendes 3×3-Spiel von Tom mit Ben und Carla; oben links „Rückwärts fahren“ mit Nachweis Video. */
async function runningGame(page: Page, me: Name): Promise<Game> {
  const people = {} as Record<Name, Person>;
  let myEmail = '';
  for (const name of ['Tom', 'Ben', 'Carla'] as const) {
    const email = uniqueEmail(name.toLowerCase());
    const id = await createAccount(email, name);
    if (name === me) myEmail = email;
    people[name] = { id, client: name === me ? adminClient() : await signedInClient(email) };
  }
  const gameId = await createGameFor(people.Tom.id, { size: 3, shuffle_per_player: false });
  const tasks = fullBoard(3);
  tasks[0] = { ...tasks[0]!, text: RUECKWAERTS, proof_types: ['video'] };
  await addTasks(gameId, tasks);
  for (const name of ['Ben', 'Carla'] as const) await addPlayer(gameId, people[name].id);
  await startGame(gameId);
  await signIn(page, myEmail, me);
  return { gameId, people };
}

async function taskId(gameId: string): Promise<string> {
  const { data, error } = await adminClient().from('tasks').select('id').eq('game_id', gameId).eq('text', RUECKWAERTS).single();
  if (error) throw error;
  return (data as { id: string }).id;
}

/** Jemand anderes lädt ein Video von 25 Sekunden hoch; liefert den Pfad der Datei. */
async function videoFrom(page: Page, person: Person, gameId: string): Promise<string> {
  const task = await taskId(gameId);
  const path = `${gameId}/${person.id}/${task}/${randomUUID()}.mov`;
  const thumb = new Blob([new Uint8Array(await cameraPhoto(page, 'steelblue', 640, 480))], { type: 'image/jpeg' });
  const film = new Blob([new Uint8Array(library('fahrt-25s.mov').buffer)], { type: 'video/quicktime' });
  for (const { error } of [
    await person.client.storage.from('evidence').upload(path.replace('.mov', '.thumb.jpg'), thumb),
    await person.client.storage.from('evidence-videos').upload(path, film),
    await person.client.rpc('add_video', { task, video: path, seconds: 25 }),
  ]) {
    if (error) throw error;
  }
  return path;
}

/** Was in beiden Speichern zu diesem Spiel liegt. */
async function filesOf(gameId: string): Promise<string[]> {
  const inBucket = async (bucket: string) => {
    const storage = adminClient().storage.from(bucket);
    const names = async (folder: string) => ((await storage.list(folder)).data ?? []).map((entry) => `${folder}/${entry.name}`);
    const fields = (await Promise.all((await names(gameId)).map(names))).flat();
    return (await Promise.all(fields.map(names))).flat();
  };
  return [...(await inBucket('evidence-videos')), ...(await inBucket('evidence'))];
}

async function checkedAt(gameId: string, person: Person): Promise<string | null> {
  const { data } = await adminClient().from('board_cells').select('checked_at').eq('user_id', person.id).eq('task_id', await taskId(gameId)).single();
  return (data as { checked_at: string | null }).checked_at;
}

async function openGame(page: Page) {
  await page.reload();
  await page.getByRole('button', { name: /^Skiurlaub 2027/ }).click();
  await expect(page.getByTestId('brett')).toBeVisible();
}

const cell = (page: Page) => page.getByTestId('brett').getByRole('button', { name: new RegExp(RUECKWAERTS) });
const card = (page: Page) => page.getByRole('dialog', { name: 'Feld 1' });
const recorder = (page: Page) => page.getByRole('dialog', { name: 'Video aufnehmen' });
const viewer = (page: Page) => page.getByRole('dialog').filter({ has: page.locator('video') });
const thumb = (page: Page) => card(page).getByRole('button', { name: `Video zu ‚${RUECKWAERTS}‘ abspielen` });
const feed = (page: Page) => page.getByRole('tabpanel', { name: 'Verlauf' });

async function choose(page: Page, file: { name: string; mimeType: string; buffer: Buffer }, button = 'Aus Mediathek wählen') {
  const chooser = page.waitForEvent('filechooser');
  await card(page).getByRole('button', { name: button }).click();
  await (await chooser).setFiles(file);
}

/** Nimmt etwa so lange auf und stoppt; danach zeigt das Fenster das Video. */
async function record(page: Page, milliseconds = 1500) {
  await recorder(page).getByRole('button', { name: 'Aufnahme starten' }).click();
  await page.waitForTimeout(milliseconds);
  await recorder(page).getByRole('button', { name: 'Aufnahme stoppen' }).click();
  await expect(recorder(page).getByRole('button', { name: 'Verwenden' })).toBeVisible();
}

async function startRecorder(page: Page) {
  await cell(page).click();
  await card(page).getByRole('button', { name: 'Video aufnehmen' }).click();
  await expect(recorder(page).getByText('0:00 / 0:30')).toBeVisible();
}

/** Mitte des Vorschaubilds; Weiß oder Schwarz hieße: kein Bild aus dem Video. */
const middle = (page: Page) =>
  thumb(page).getByRole('img').evaluate(async (shown: HTMLImageElement) => {
    const image = await createImageBitmap(await (await fetch(shown.src)).blob());
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    return { width: image.width, height: image.height, color: [...context.getImageData(image.width / 2, image.height / 2, 1, 1).data] };
  });

test.describe('Ben nimmt in der App auf', () => {
  test.beforeEach(({ page }) => needsRecording(page));

  test('S39 aufnehmen, verwenden: Feld erledigt, Vorschaubild mit Länge, im Verlauf @chromium', async ({ page }) => {
    await fakeCamera(page);
    const { gameId } = await runningGame(page, 'Ben');
    await openGame(page);
    await startRecorder(page);
    const box = await recorder(page).boundingBox();
    expect(box).toMatchObject({ x: 0, y: 0, width: page.viewportSize()!.width });
    await record(page, 2500);
    await expectCameraOff(page);
    expect(await filesOf(gameId)).toEqual([]);
    await recorder(page).getByRole('button', { name: 'Verwenden' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(cell(page)).toHaveAccessibleName(/erledigt/);
    await openTab(page, 'Verlauf');
    await expect(feed(page).getByRole('listitem').first()).toContainText(`Ben hat ‚${RUECKWAERTS}‘ geschafft`);
    await expect(feed(page).getByRole('listitem').first()).toContainText(/0:0[23]/);
    await openTab(page, 'Brett');
    expect(await filesOf(gameId)).toHaveLength(2);
    await cell(page).click();
    await expect(card(page).getByText('Erledigt', { exact: true })).toBeVisible();
    await expect(thumb(page)).toContainText(/0:0[23]/);
    const { width, height, color } = await middle(page);
    expect([width, height]).toEqual([360, 640]);
    // „seagreen“ und „darkorange“ haben beide deutlich mehr Grün als Blau oder umgekehrt Rot; Weiß und Schwarz nicht.
    expect(Math.max(...color.slice(0, 3)) - Math.min(...color.slice(0, 3))).toBeGreaterThan(60);
    await thumb(page).click();
    await expect.poll(() => viewer(page).locator('video').evaluate((video: HTMLVideoElement) => video.currentTime)).toBeGreaterThan(0.3);
  });

  test('S39 beim Hochladen steht der Fortschritt da; bis dahin ist das Feld offen @chromium', async ({ page }) => {
    await fakeCamera(page);
    const { gameId, people } = await runningGame(page, 'Ben');
    await openGame(page);
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(VIDEO_UPLOAD, async (route) => {
      await held;
      await route.continue();
    });
    await startRecorder(page);
    await record(page);
    await recorder(page).getByRole('button', { name: 'Verwenden' }).click();
    await expect(card(page).getByText(/^Video wird hochgeladen … \d+ %$/)).toBeVisible();
    await expect(card(page).getByRole('button', { name: 'Video aufnehmen' })).toHaveCount(0);
    expect(await checkedAt(gameId, people.Ben)).toBeNull();
    release();
    await expect(cell(page)).toHaveAccessibleName(/erledigt/);
  });

  test('S40 bei 0:30 stoppt die Aufnahme von selbst @chromium', async ({ page }) => {
    test.setTimeout(90_000);
    await fakeCamera(page);
    await runningGame(page, 'Ben');
    await openGame(page);
    await startRecorder(page);
    await recorder(page).getByRole('button', { name: 'Aufnahme starten' }).click();
    await expect(recorder(page).getByText('0:02 / 0:30')).toBeVisible();
    await expect(recorder(page).getByRole('button', { name: 'Verwenden' })).toBeVisible({ timeout: 40_000 });
    await recorder(page).getByRole('button', { name: 'Verwenden' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await openTab(page, 'Verlauf');
    await expect(feed(page).getByRole('listitem').first()).toContainText('0:30');
  });

  test('S41 „Neu aufnehmen“ und „Abbrechen“: Die erste Aufnahme wird nie hochgeladen, die Kamera geht aus @chromium', async ({ page }) => {
    await fakeCamera(page);
    const { gameId } = await runningGame(page, 'Ben');
    await openGame(page);
    const uploads: string[] = [];
    page.on('request', (request) => void (VIDEO_UPLOAD.test(request.url()) && request.method() === 'POST' && uploads.push(request.url())));
    await startRecorder(page);
    await record(page);
    await recorder(page).getByRole('button', { name: 'Neu aufnehmen' }).click();
    await expect(recorder(page).getByText('0:00 / 0:30')).toBeVisible();
    await record(page);
    expect(uploads).toEqual([]);
    await recorder(page).getByRole('button', { name: 'Verwenden' }).click();
    await expect(cell(page)).toHaveAccessibleName(/erledigt/);
    expect(uploads).toHaveLength(1);
    expect(await filesOf(gameId)).toHaveLength(2);
  });

  test('„Abbrechen“ schaltet die Kamera aus und ändert nichts @chromium', async ({ page }) => {
    await fakeCamera(page);
    const { gameId } = await runningGame(page, 'Ben');
    await openGame(page);
    await startRecorder(page);
    expect(await cameraRuns(page)).toBe(true);
    await recorder(page).getByRole('button', { name: 'Abbrechen' }).click();
    await expect(recorder(page)).toHaveCount(0);
    await expectCameraOff(page);
    await expect(card(page).getByRole('button', { name: 'Video aufnehmen' })).toBeVisible();
    expect(await filesOf(gameId)).toEqual([]);
  });

  test('Rückkamera zuerst, mit Ton und in 720p; „Kamera wechseln“ nimmt die Frontkamera @chromium', async ({ page }) => {
    await fakeCamera(page);
    await runningGame(page, 'Ben');
    await openGame(page);
    await startRecorder(page);
    await recorder(page).getByRole('button', { name: 'Kamera wechseln' }).click();
    await expect.poll(async () => (await askedFor(page)).length).toBe(2);
    const [first, second] = (await askedFor(page)).map((asked) => JSON.parse(asked) as { audio: boolean; video: { facingMode: string } });
    expect(first).toMatchObject({ audio: true, video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } });
    expect(second).toMatchObject({ audio: true, video: { facingMode: 'user' } });
  });

  test('G29 ein Anruf unterbricht: Das Bisherige lässt sich verwenden @chromium', async ({ page }) => {
    await fakeCamera(page);
    await runningGame(page, 'Ben');
    await openGame(page);
    await startRecorder(page);
    await recorder(page).getByRole('button', { name: 'Aufnahme starten' }).click();
    await page.waitForTimeout(1500);
    await interruptCamera(page);
    await expect(recorder(page).getByRole('button', { name: 'Neu aufnehmen' })).toBeVisible();
    await recorder(page).getByRole('button', { name: 'Verwenden' }).click();
    await expect(cell(page)).toHaveAccessibleName(/erledigt/);
  });

  test('G29 App verlassen während der Aufnahme: Sie stoppt @chromium', async ({ page }) => {
    await fakeCamera(page);
    await runningGame(page, 'Ben');
    await openGame(page);
    await startRecorder(page);
    await recorder(page).getByRole('button', { name: 'Aufnahme starten' }).click();
    await page.waitForTimeout(1500);
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect(recorder(page).getByRole('button', { name: 'Verwenden' })).toBeVisible();
  });

  test('G28 Kamera verweigert: Meldung; die Mediathek geht weiterhin', async ({ page }) => {
    await needsLibraryVideo(page);
    await fakeCamera(page, { denied: true });
    await runningGame(page, 'Ben');
    await openGame(page);
    await cell(page).click();
    await card(page).getByRole('button', { name: 'Video aufnehmen' }).click();
    await expect(card(page).getByRole('alert')).toHaveText('Bitte erlaube den Zugriff auf Kamera und Mikrofon in den Einstellungen.');
    await expect(recorder(page)).toHaveCount(0);
    await choose(page, library('fahrt-25s.mov'));
    await expect(cell(page)).toHaveAccessibleName(/erledigt/);
  });
});

test.describe('Ben wählt aus der Mediathek', () => {
  test.beforeEach(({ page }) => needsLibraryVideo(page));

  test('S42 25 Sekunden: gleich groß, ohne Ortsangaben, spielbar', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Ben');
    await openGame(page);
    await cell(page).click();
    await expect(card(page).getByText('Nachweis: Video', { exact: true })).toBeVisible();
    const before = Date.now();
    await choose(page, library('fahrt-25s.mov'));
    await expect(cell(page)).toHaveAccessibleName(/erledigt/);
    expect(Date.parse((await checkedAt(gameId, people.Ben))!)).toBeGreaterThan(before - 1000);
    const path = (await filesOf(gameId)).find((file) => file.endsWith('.mov'))!;
    const { data } = await adminClient().storage.from('evidence-videos').download(path);
    const stored = Buffer.from(await data!.arrayBuffer());
    expect(stored).toHaveLength(library('fahrt-25s.mov').buffer.length);
    expect(stored.includes(LOCATION_MARK)).toBe(false);
    await cell(page).click();
    await expect(thumb(page)).toContainText('0:25');
    // Quer gespeichert, aber hochkant aufgenommen.
    expect(await middle(page)).toMatchObject({ width: 240, height: 320 });
    await thumb(page).click();
    await expect.poll(() => viewer(page).locator('video').evaluate((video: HTMLVideoElement) => video.currentTime)).toBeGreaterThan(0.3);
  });

  test('G25, G26, G27 zu lang, zu groß, kein Video: je eigene Meldung, nichts im Speicher', async ({ page }) => {
    const { gameId } = await runningGame(page, 'Ben');
    await openGame(page);
    await cell(page).click();
    const padding = Buffer.alloc(26 * 1024 * 1024);
    padding.writeUInt32BE(padding.length, 0);
    padding.write('free', 4, 'latin1');
    const short = library('fahrt-25s.mov');
    for (const [file, message] of [
      [library('fahrt-45s.mov'), 'Das Video ist länger als 30 Sekunden. Kürze es in der Fotos-App oder nimm es hier auf.'],
      [{ ...short, buffer: Buffer.concat([short.buffer, padding]) }, 'Das Video ist zu groß (höchstens 25 MB). Nimm es hier auf.'],
      [{ name: 'IMG_0001.JPG', mimeType: 'image/jpeg', buffer: await cameraPhoto(page) }, 'Diese Datei ist kein Video.'],
      [{ name: 'angeblich.mp4', mimeType: 'video/mp4', buffer: Buffer.from('kein Video') }, 'Diese Datei ist kein Video.'],
    ] as const) {
      await choose(page, file);
      await expect(card(page).getByRole('alert')).toHaveText(message);
    }
    expect(await filesOf(gameId)).toEqual([]);
  });

  test('S43 ersetzen: Zeitpunkt bleibt, nur das neue Video mit Vorschaubild liegt noch im Speicher', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Ben');
    await openGame(page);
    await cell(page).click();
    await choose(page, library('fahrt-25s.mov'));
    await expect(cell(page)).toHaveAccessibleName(/erledigt/);
    const old = await filesOf(gameId);
    const before = await checkedAt(gameId, people.Ben);
    await cell(page).click();
    await card(page).getByRole('button', { name: 'Video ersetzen' }).click();
    await choose(page, library('fahrt-25s.mov'));
    await expect(card(page)).toHaveCount(0);
    await expect.poll(async () => (await filesOf(gameId)).filter((file) => old.includes(file))).toEqual([]);
    expect(await filesOf(gameId)).toHaveLength(2);
    expect(await checkedAt(gameId, people.Ben)).toBe(before);
  });

  test('S44 „Doch nicht erledigt“ mit Rückfrage löscht Video, Vorschaubild und Haken', async ({ page }) => {
    const { gameId } = await runningGame(page, 'Ben');
    await openGame(page);
    await cell(page).click();
    await choose(page, library('fahrt-25s.mov'));
    await expect(cell(page)).toHaveAccessibleName(/erledigt/);
    await cell(page).click();
    await card(page).getByRole('button', { name: 'Doch nicht erledigt' }).click();
    await expect(card(page).getByText(`Video löschen und Haken bei ‚${RUECKWAERTS}‘ zurücknehmen?`)).toBeVisible();
    await card(page).getByRole('button', { name: 'Löschen' }).click();
    await expect(page.getByText('0 von 9 erledigt')).toBeVisible();
    await openTab(page, 'Verlauf');
    await expect(feed(page).getByText('Noch nichts geschafft. Los geht’s!')).toBeVisible();
    await expect.poll(() => filesOf(gameId)).toEqual([]);
  });

  test('S45 Tom hat das Video entfernt: Ben sieht es in der Karte', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Ben');
    await openGame(page);
    await cell(page).click();
    await choose(page, library('fahrt-25s.mov'));
    await expect(cell(page)).toHaveAccessibleName(/erledigt/);
    const video = (await filesOf(gameId)).find((file) => file.endsWith('.mov'));
    expect((await people.Tom.client.rpc('remove_photo', { photo: video })).error).toBeNull();
    await openGame(page);
    await cell(page).click();
    await expect(card(page).getByText('Tom hat dein Video entfernt.')).toBeVisible();
    await expect(card(page).getByRole('button', { name: 'Video aufnehmen' })).toBeVisible();
  });

  test('S46, V40 nach dem Ende: nur noch „Video löschen“; das Feld bleibt erledigt', async ({ page }) => {
    const { gameId } = await runningGame(page, 'Ben');
    await openGame(page);
    await cell(page).click();
    await choose(page, library('fahrt-25s.mov'));
    await expect(cell(page)).toHaveAccessibleName(/erledigt/);
    await endGame(gameId);
    await openGame(page);
    await cell(page).click();
    await expect(thumb(page)).toBeVisible();
    await expect(card(page).getByRole('button', { name: /ersetzen|aufnehmen|Mediathek|Doch nicht/ })).toHaveCount(0);
    await card(page).getByRole('button', { name: 'Video löschen' }).click();
    await expect(card(page).getByText('Video löschen?', { exact: true })).toBeVisible();
    await card(page).getByRole('button', { name: 'Löschen', exact: true }).click();
    await expect(cell(page)).toHaveAccessibleName(/erledigt/);
    await expect.poll(() => filesOf(gameId)).toEqual([]);
  });
});

test.describe('wenn etwas nicht klappt', () => {
  test('G30 ohne Netz ein Video aus der Mediathek: Es wartet, nichts im Speicher; mit Netz kommt es an (#41)', async ({ page, context }) => {
    await needsLibraryVideo(page);
    const { gameId, people } = await runningGame(page, 'Ben');
    await openGame(page);
    await cell(page).click();
    await context.setOffline(true);
    await choose(page, library('fahrt-25s.mov'));
    await expect(cell(page)).toHaveAccessibleName(/, erledigt, wartet auf Netz/);
    expect(await filesOf(gameId)).toEqual([]);
    expect(await checkedAt(gameId, people.Ben)).toBeNull();
    await context.setOffline(false);
    await expect(cell(page)).toHaveAccessibleName(/, erledigt(?!, wartet)/, { timeout: 15_000 });
    expect(await filesOf(gameId)).toHaveLength(2);
  });

  test('G30 die Aufnahme geht nicht verloren: „Nochmal hochladen“ auch nach dem Schließen der Karte (Prüfung, Befund 1) @chromium', async ({ page }) => {
    await needsRecording(page);
    await fakeCamera(page);
    const { gameId } = await runningGame(page, 'Ben');
    await openGame(page);
    // Reißt nur das Netz ab, wartet das Video seit #41 auf dem Handy; hier ist der Speicher gestört.
    await page.route(VIDEO_UPLOAD, (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, json: { message: 'kaputt' } })
        : route.continue(),
    );
    await startRecorder(page);
    await record(page);
    await recorder(page).getByRole('button', { name: 'Verwenden' }).click();
    await expect(card(page).getByRole('alert')).toBeVisible();
    await expect(card(page).getByRole('button', { name: 'Nochmal hochladen' })).toBeVisible();
    await card(page).getByRole('button', { name: 'Schließen' }).click();
    await page.unrouteAll();
    await cell(page).click();
    await card(page).getByRole('button', { name: 'Nochmal hochladen' }).click();
    await expect(cell(page)).toHaveAccessibleName(/erledigt/);
    expect(await askedFor(page)).toHaveLength(1);
    await expect.poll(() => filesOf(gameId)).toHaveLength(2);
    await cell(page).click();
    await expect(thumb(page)).toBeVisible();
    await expect(card(page).getByRole('button', { name: 'Nochmal hochladen' })).toHaveCount(0);
  });

  test('Auswahl abgebrochen oder Escape bei der Aufnahme: Die Karte bleibt offen (Prüfung, Befund 2)', async ({ page }) => {
    await needsRecording(page);
    await fakeCamera(page);
    await runningGame(page, 'Ben');
    await openGame(page);
    await cell(page).click();
    // So meldet der Browser, dass man die Auswahl ohne Datei schließt.
    await card(page).locator('input[type=file]').evaluate((input) => input.dispatchEvent(new Event('cancel', { bubbles: true })));
    await expect(card(page).getByRole('button', { name: 'Video aufnehmen' })).toBeVisible();
    await card(page).getByRole('button', { name: 'Video aufnehmen' }).click();
    await expect(recorder(page).getByRole('button', { name: 'Aufnahme starten' })).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect(recorder(page)).toHaveCount(0);
    await expect(card(page)).toBeVisible();
    await expectCameraOff(page);
  });

  test('G30 der Upload bricht ab: Meldung, Feld offen, auch das Vorschaubild bleibt nicht liegen', async ({ page }) => {
    await needsLibraryVideo(page);
    const { gameId, people } = await runningGame(page, 'Ben');
    await openGame(page);
    await page.route(VIDEO_UPLOAD, (route) => (route.request().method() === 'POST' ? route.fulfill({ status: 500, json: { message: 'kaputt' } }) : route.continue()));
    await cell(page).click();
    await choose(page, library('fahrt-25s.mov'));
    await expect(card(page).getByRole('alert')).toHaveText(UPLOAD_FAILED);
    expect(await checkedAt(gameId, people.Ben)).toBeNull();
    await expect.poll(() => filesOf(gameId)).toEqual([]);
  });

  // Zwei feste Fälle, damit es nicht von der Uhrzeit abhängt, ob das Löschen geprüft wird (wie V35 beim Foto, Issue #140, F15).
  for (const [when, inGrace] of [['in der Nachfrist', true], ['nach der Nachfrist', false]] as const) {
    test(`V40 das Spiel ist inzwischen vorbei, ${when}: „Das Spiel ist vorbei.“, keine Datei bleibt`, async ({ page }) => {
      await needsLibraryVideo(page);
      const { gameId, people } = await runningGame(page, 'Ben');
      await openGame(page);
      await cell(page).click();
      if (inGrace) expect((await people.Tom.client.rpc('end_game', { game: gameId })).error).toBeNull();
      else await endGame(gameId, 2);
      // Das Vorschaubild geht zuerst hinaus. Lehnt der Speicher schon das ab, schickt die App das Video gar nicht erst.
      const path = inGrace ? VIDEO_UPLOAD : /\/storage\/v1\/object\/evidence\//;
      const upload = page.waitForResponse((response) => path.test(response.url()) && response.request().method() === 'POST');
      await choose(page, library('fahrt-25s.mov'));
      expect((await upload).ok()).toBe(inGrace);
      await expect(card(page).getByRole('alert')).toHaveText('Das Spiel ist vorbei.');
      await expect.poll(() => filesOf(gameId)).toEqual([]);
    });
  }
});

test.describe('die anderen', () => {
  test('S47 Carla tippt im Verlauf aufs Vorschaubild: bildschirmfüllend, mit Ton; vorher spielt nichts', async ({ page }) => {
    await needsLibraryVideo(page);
    const { gameId, people } = await runningGame(page, 'Carla');
    await videoFrom(page, people.Ben, gameId);
    const loaded: string[] = [];
    page.on('request', (request) => void (request.url().includes('/object/sign/evidence-videos/') && loaded.push(request.url())));
    await openGame(page);
    await openTab(page, 'Verlauf');
    const button = feed(page).getByRole('button', { name: `Video zu ‚${RUECKWAERTS}‘ abspielen` });
    await expect(button).toContainText('0:25');
    await expect(page.locator('video')).toHaveCount(0);
    expect(loaded).toEqual([]);
    await button.click();
    const dialog = page.getByRole('dialog', { name: `Ben hat ‚${RUECKWAERTS}‘ geschafft` });
    expect(await dialog.boundingBox()).toMatchObject({ x: 0, y: 0, width: 390 });
    const video = dialog.locator('video');
    await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.currentTime)).toBeGreaterThan(0.3);
    expect(await video.evaluate((element: HTMLVideoElement) => element.muted)).toBe(false);
    await dialog.getByRole('button', { name: 'Schließen' }).click();
    await expect(page.locator('video')).toHaveCount(0);
  });

  test('S47 Carla öffnet Bens Brett: Die Karte zeigt das Video, ohne Knöpfe zum Ändern', async ({ page }) => {
    await needsLibraryVideo(page);
    const { gameId, people } = await runningGame(page, 'Carla');
    await videoFrom(page, people.Ben, gameId);
    await openGame(page);
    await openTab(page, 'Rangliste');
    await page.getByRole('list', { name: 'Rangliste' }).getByRole('button', { name: 'Ben' }).click();
    await cell(page).click();
    await expect(card(page).getByRole('button')).toHaveCount(2);
    await thumb(page).click();
    await expect.poll(() => viewer(page).locator('video').evaluate((element: HTMLVideoElement) => element.currentTime)).toBeGreaterThan(0.3);
    await page.getByRole('dialog', { name: `Video zu ‚${RUECKWAERTS}‘` }).getByRole('button', { name: 'Schließen' }).click();
    await expect(card(page)).toBeVisible();
  });

  for (const ended of [false, true]) {
    test(`S45, S46 Tom entfernt Bens Video ${ended ? 'nach dem Ende: Das Feld bleibt erledigt' : 'im laufenden Spiel: Das Feld ist offen'}`, async ({ page }) => {
      const { gameId, people } = await runningGame(page, 'Tom');
      await videoFrom(page, people.Ben, gameId);
      if (ended) await endGame(gameId);
      await openGame(page);
      await openTab(page, 'Rangliste');
      await page.getByRole('list', { name: 'Rangliste' }).getByRole('button', { name: 'Ben' }).click();
      await cell(page).click();
      await card(page).getByRole('button', { name: 'Video entfernen' }).click();
      await expect(card(page).getByText(ended ? 'Bens Video entfernen?' : 'Bens Video entfernen? Das Feld ist dann wieder offen.', { exact: true })).toBeVisible();
      await card(page).getByRole('button', { name: 'Entfernen', exact: true }).click();
      await expect(card(page)).toHaveCount(0);
      if (ended) await expect(cell(page)).toHaveAccessibleName(/erledigt/);
      else await expect(cell(page)).not.toHaveAccessibleName(/erledigt/);
      await expect.poll(() => filesOf(gameId)).toEqual([]);
    });
  }

  test('S62 Videos aus dem Spiel eines gelöschten Kontos löscht die nächste geöffnete App', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Carla');
    await videoFrom(page, people.Ben, gameId);
    expect((await adminClient().auth.admin.deleteUser(people.Tom.id)).error).toBeNull();
    // Nicht nachzählen: Jede gleichzeitig laufende Test-App darf hier schon aufgeräumt haben.
    await page.reload();
    await expect(page.getByText('Noch keine Spiele.')).toBeVisible();
    await expect.poll(() => filesOf(gameId)).toEqual([]);
  });
});
