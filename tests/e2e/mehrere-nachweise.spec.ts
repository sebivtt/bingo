// Abhaken bei mehreren erlaubten Nachweisen (Issue #50, Szenarien M1–M9, M14–M16, M18), in iPhone-Größe mit WebKit gegen
// die lokale Supabase. Tom (Ersteller), Anna, Ben, Carla, alle Adressen, Aufgaben, Fotos und Videos sind erfunden.
// Die mit `@chromium` markierten Tests laufen zusätzlich mit Chromium: Auf GitHub kann nur er aufnehmen
// (tests/support/video-support.ts).
import { randomUUID } from 'node:crypto';
import { test as base, expect, type Page, type Route } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fakeCamera } from '../support/camera';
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
import { needsRecording } from '../support/video-support';
import { unfoldRequests } from '../support/folds';
import { openTab } from '../support/tabs';

// Ohne Service Worker, weil Playwright Anfragen einer von ihm gesteuerten Seite nicht zuverlässig abfängt.
const test = base.extend({ serviceWorkers: 'block' });

const KOPFSTAND = 'Kopfstand mit Skiern';
const ALL = 'Rückwärts fahren';
const FILM = 'Jodeln am Gipfel';
const EITHER = 'Schneeengel';
const PHOTO_UPLOAD = /\/storage\/v1\/object\/evidence\//;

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
 * Schnittstelle. Oben: Foto oder Bestätigung, alle drei, Video oder Bestätigung; darunter Foto oder Video.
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
  tasks[0] = { ...tasks[0]!, text: KOPFSTAND, proof_types: ['photo', 'confirmation'] };
  tasks[1] = { ...tasks[1]!, text: ALL, proof_types: ['photo', 'video', 'confirmation'] };
  tasks[2] = { ...tasks[2]!, text: FILM, proof_types: ['video', 'confirmation'] };
  tasks[3] = { ...tasks[3]!, text: EITHER, proof_types: ['photo', 'video'] };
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
async function photoFrom(page: Page, person: Person, gameId: string): Promise<string> {
  const task = await taskId(gameId);
  const path = `${gameId}/${person.id}/${task}/${randomUUID()}.jpg`;
  const file = new Blob([new Uint8Array(await cameraPhoto(page, 'steelblue', 900, 1200))], { type: 'image/jpeg' });
  for (const { error } of [
    await person.client.storage.from('evidence').upload(path, file),
    await person.client.rpc('add_photo', { task, photo: path }),
  ]) {
    if (error) throw error;
  }
  return path;
}

async function askAs(person: Person, gameId: string): Promise<string> {
  const { data, error } = await person.client.rpc('request_confirmation', { task: await taskId(gameId) });
  if (error) throw error;
  return data as string;
}

async function requestOf(gameId: string, owner: Person, text = KOPFSTAND) {
  const { data } = await adminClient().from('confirmation_requests').select('id, status, requested_at')
    .eq('user_id', owner.id).eq('task_id', await taskId(gameId, text)).maybeSingle();
  return data as { id: string; status: string; requested_at: string } | null;
}

/** Jemand anderes antwortet auf die Anfrage, die `owner` gerade in der App gestellt hat. */
async function answerAs(person: Person, gameId: string, owner: Person, confirm: boolean, reason?: string) {
  const request = (await requestOf(gameId, owner))!.id;
  const { error } = await person.client.rpc('answer_request', { request, confirm, ...(reason ? { rejection_reason: reason } : {}) });
  if (error) throw error;
}

async function checkedAt(gameId: string, person: Person): Promise<string | null> {
  const { data } = await adminClient().from('board_cells').select('checked_at').eq('user_id', person.id).eq('task_id', await taskId(gameId)).single();
  return (data as { checked_at: string | null }).checked_at;
}

/** Wie viele Fotos zu diesem Feld im Speicher liegen. */
async function filesOf(gameId: string, person: Person): Promise<number> {
  return ((await adminClient().storage.from('evidence').list(`${gameId}/${person.id}/${await taskId(gameId)}`)).data ?? []).length;
}

async function openGame(page: Page) {
  await page.reload();
  await page.getByRole('button', { name: /^Skiurlaub 2027/ }).click();
  await expect(page.getByTestId('brett')).toBeVisible();
}

const cell = (page: Page, text = KOPFSTAND) => page.getByTestId('brett').getByRole('button', { name: new RegExp(text) });
const card = (page: Page) => page.getByRole('dialog');
const button = (page: Page, name: string) => card(page).getByRole('button', { name, exact: true });
const buttons = (page: Page) => card(page).getByRole('button');
const entries = (page: Page) => page.getByRole('tabpanel', { name: 'Verlauf' }).getByRole('listitem');

async function choosePhoto(page: Page, name = 'Foto hinzufügen') {
  const file = { name: 'IMG_0001.JPG', mimeType: 'image/jpeg', buffer: await cameraPhoto(page, 'seagreen', 900, 1200) };
  const chooser = page.waitForEvent('filechooser');
  await button(page, name).click();
  await (await chooser).setFiles(file);
}

/** Nimmt mit der erfundenen Kamera kurz auf und verwendet das Video. */
async function recordVideo(page: Page) {
  await button(page, 'Video aufnehmen').click();
  const recorder = page.getByRole('dialog', { name: 'Video aufnehmen' });
  await recorder.getByRole('button', { name: 'Aufnahme starten' }).click();
  await page.waitForTimeout(1500);
  await recorder.getByRole('button', { name: 'Aufnahme stoppen' }).click();
  await recorder.getByRole('button', { name: 'Verwenden' }).click();
}

/** Bittet in der App um Bestätigung; danach wartet das Feld. */
async function askInApp(page: Page, text = KOPFSTAND) {
  await cell(page, text).click();
  await button(page, 'Um Bestätigung bitten').click();
  await expect(cell(page, text)).toHaveAccessibleName(/wartet/);
}

/** Hält jedes Hochladen an, bis man es freigibt. */
async function holdUpload(page: Page): Promise<() => void> {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(PHOTO_UPLOAD, async (route) => {
    await held;
    await route.continue();
  });
  return () => release();
}

test.describe('Anna wählt den Weg', () => {
  test('M1 die Karte zeigt alle erlaubten Nachweise und Wege, in der Reihenfolge Foto, Video, Bestätigung', async ({ page }) => {
    await runningGame(page, 'Anna');
    await openGame(page);
    for (const [text, proof, ways] of [
      [KOPFSTAND, 'Foto oder Bestätigung', ['Foto hinzufügen', 'Um Bestätigung bitten']],
      [ALL, 'Foto, Video oder Bestätigung', ['Foto hinzufügen', 'Video aufnehmen', 'Video aus Mediathek wählen', 'Um Bestätigung bitten']],
      [FILM, 'Video oder Bestätigung', ['Video aufnehmen', 'Aus Mediathek wählen', 'Um Bestätigung bitten']],
      [EITHER, 'Foto oder Video', ['Foto hinzufügen', 'Video aufnehmen', 'Video aus Mediathek wählen']],
    ] as const) {
      await cell(page, text).click();
      await expect(card(page).getByText(`Nachweis: ${proof}`, { exact: true })).toBeVisible();
      await expect(buttons(page)).toHaveText([...ways, 'Schließen']);
      await button(page, 'Schließen').click();
    }
  });

  test('M3 erst fragen, dann doch ein Foto: erledigt mit dem Zeitpunkt des Fotos, die Anfrage ist weg; M9 Verlauf', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Anna');
    await openGame(page);
    await askInApp(page);
    const asked = (await requestOf(gameId, people.Anna))!.requested_at;
    await cell(page).click();
    await expect(card(page).getByText('Wartet auf Bestätigung', { exact: true })).toBeVisible();
    await expect(buttons(page)).toHaveText(['Foto hinzufügen', 'Anfrage zurückziehen', 'Schließen']);
    await choosePhoto(page);
    await expect(card(page)).toHaveCount(0);
    await expect(cell(page)).toHaveAccessibleName(/, erledigt/);
    expect(await requestOf(gameId, people.Anna)).toBeNull();
    expect(Date.parse((await checkedAt(gameId, people.Anna))!)).toBeGreaterThan(Date.parse(asked));
    await openTab(page, 'Verlauf');
    await expect(entries(page).first()).toContainText(`Anna hat ‚${KOPFSTAND}‘ geschafft`);
    await expect(entries(page).first()).not.toContainText('bestätigt');
    await openTab(page, 'Brett');
    await cell(page).click();
    await expect(card(page).getByText('Erledigt', { exact: true })).toBeVisible();
    await expect(buttons(page)).toHaveText(['Foto ersetzen', 'Doch nicht erledigt', 'Schließen']);
  });

  test('M4 dasselbe mit einem Video @chromium', async ({ page }) => {
    await needsRecording(page);
    await fakeCamera(page);
    const { gameId, people } = await runningGame(page, 'Anna');
    await openGame(page);
    await askInApp(page, FILM);
    await cell(page, FILM).click();
    await expect(buttons(page)).toHaveText(['Video aufnehmen', 'Aus Mediathek wählen', 'Anfrage zurückziehen', 'Schließen']);
    await recordVideo(page);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(cell(page, FILM)).toHaveAccessibleName(/, erledigt/);
    expect(await requestOf(gameId, people.Anna, FILM)).toBeNull();
    await cell(page, FILM).click();
    await expect(button(page, 'Video ersetzen')).toBeVisible();
    await expect(button(page, 'Um Bestätigung bitten')).toHaveCount(0);
  });

  test('M5 Ben lehnt ab: alle Wege stehen da; mit einem Foto sind Ablehnung und Grund weg', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Anna');
    await openGame(page);
    await askInApp(page);
    await answerAs(people.Ben, gameId, people.Anna, false, 'nicht gesehen');
    await openGame(page);
    await cell(page).click();
    await expect(card(page).getByText('Ben hat abgelehnt: nicht gesehen')).toBeVisible();
    await expect(buttons(page)).toHaveText(['Foto hinzufügen', 'Erneut um Bestätigung bitten', 'Schließen']);
    await choosePhoto(page);
    await expect(cell(page)).toHaveAccessibleName(/, erledigt/);
    await cell(page).click();
    await expect(card(page).getByText(/abgelehnt/)).toHaveCount(0);
    expect(await requestOf(gameId, people.Anna)).toBeNull();
  });

  test('M6, M7 „Doch nicht erledigt“: Danach stehen wieder alle Wege offen, nach dem Foto wie nach der Bestätigung', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Anna');
    await openGame(page);
    await cell(page).click();
    await choosePhoto(page);
    await expect(cell(page)).toHaveAccessibleName(/, erledigt/);
    await cell(page).click();
    await button(page, 'Doch nicht erledigt').click();
    await button(page, 'Löschen').click();
    await expect(cell(page)).not.toHaveAccessibleName(/erledigt/);
    await askInApp(page);
    await answerAs(people.Carla, gameId, people.Anna, true);

    await openGame(page);
    await cell(page).click();
    await expect(card(page).getByText('Bestätigt von Carla', { exact: true })).toBeVisible();
    await expect(card(page).getByText('Erledigt', { exact: true })).toHaveCount(0);
    await expect(buttons(page)).toHaveText(['Doch nicht erledigt', 'Schließen']);
    await button(page, 'Doch nicht erledigt').click();
    await button(page, 'Zurücknehmen').click();
    await expect(cell(page)).not.toHaveAccessibleName(/erledigt/);
    await cell(page).click();
    await expect(buttons(page)).toHaveText(['Foto hinzufügen', 'Um Bestätigung bitten', 'Schließen']);
    await choosePhoto(page);
    await expect(cell(page)).toHaveAccessibleName(/, erledigt/);
  });

  test('M8 Tom entfernt das Foto: Hinweis und alle Wege; nach der neuen Anfrage ist der Hinweis weg', async ({ page }) => {
    const { people } = await runningGame(page, 'Anna');
    await openGame(page);
    await askInApp(page);
    await cell(page).click();
    await choosePhoto(page);
    await expect(cell(page)).toHaveAccessibleName(/, erledigt/);
    const { data } = await adminClient().from('evidence').select('path').eq('user_id', people.Anna.id).single();
    expect((await people.Tom.client.rpc('remove_photo', { photo: (data as { path: string }).path })).error).toBeNull();
    await openGame(page);
    await expect(cell(page)).not.toHaveAccessibleName(/wartet|erledigt/);
    await cell(page).click();
    await expect(card(page).getByText('Tom hat dein Foto entfernt.')).toBeVisible();
    await expect(buttons(page)).toHaveText(['Foto hinzufügen', 'Um Bestätigung bitten', 'Schließen']);
    await button(page, 'Um Bestätigung bitten').click();
    for (const reloaded of [false, true]) {
      if (reloaded) await openGame(page);
      await cell(page).click();
      await expect(card(page).getByText('Wartet auf Bestätigung', { exact: true })).toBeVisible();
      await expect(card(page).getByText(/entfernt/)).toHaveCount(0);
      await button(page, 'Schließen').click();
    }
  });
});

test.describe('gleichzeitig und ohne Glück', () => {
  test('M14 Carla bestätigt, während Annas Foto hochlädt: „Carla hat schon bestätigt.“, die Datei ist gelöscht', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Anna');
    await openGame(page);
    await askInApp(page);
    const asked = (await requestOf(gameId, people.Anna))!.requested_at;
    const release = await holdUpload(page);
    await cell(page).click();
    await choosePhoto(page);
    await expect(card(page).getByText('Foto wird hochgeladen …')).toBeVisible();
    await expect(card(page).getByText('Wartet auf Bestätigung', { exact: true })).toBeVisible();
    await answerAs(people.Carla, gameId, people.Anna, true);
    release();
    await expect(card(page).getByRole('alert')).toHaveText('Carla hat schon bestätigt.');
    await expect(card(page).getByText('Bestätigt von Carla', { exact: true })).toBeVisible();
    await expect(buttons(page)).toHaveText(['Doch nicht erledigt', 'Schließen']);
    expect(await checkedAt(gameId, people.Anna)).toBe(asked);
    await expect.poll(() => filesOf(gameId, people.Anna)).toBe(0);
  });

  test('M15 Annas Foto ist zuerst da: Carla liest „Die Anfrage wurde zurückgezogen.“', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Carla');
    await askAs(people.Anna, gameId);
    await openGame(page);
    await unfoldRequests(page);
    const section = page.getByRole('region', { name: 'Bitte bestätigen' });
    await expect(section.getByRole('listitem')).toHaveCount(1);
    await photoFrom(page, people.Anna, gameId);
    await section.getByRole('button', { name: 'Bestätigen' }).click();
    await expect(section.getByRole('alert')).toHaveText('Die Anfrage wurde zurückgezogen.');
    await expect(section.getByRole('listitem')).toHaveCount(0);
    expect(await checkedAt(gameId, people.Anna)).not.toBeNull();
    await openTab(page, 'Verlauf');
    await expect(entries(page).first()).not.toContainText('bestätigt');
  });

  test('M16 der Speicher nimmt das Foto nicht an: Meldung, und die Anfrage wartet unverändert weiter', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Anna');
    await openGame(page);
    await askInApp(page);
    const before = await requestOf(gameId, people.Anna);
    // Reißt nur das Netz ab, wartet das Foto seit #41 auf dem Handy (warteschlange.spec.ts, G36).
    await page.route(PHOTO_UPLOAD, brokenStorage);
    await cell(page).click();
    await choosePhoto(page);
    await expect(card(page).getByRole('alert')).toHaveText('Das Foto konnte nicht hochgeladen werden. Versuch es noch einmal.');
    await expect(card(page).getByText('Wartet auf Bestätigung', { exact: true })).toBeVisible();
    await expect(buttons(page)).toHaveText(['Foto hinzufügen', 'Anfrage zurückziehen', 'Schließen']);
    expect(await requestOf(gameId, people.Anna)).toEqual(before);
  });

  test('Anna hat auf dem anderen Handy schon ein Foto hochgeladen: Die Anfrage wird abgelehnt, die Karte zeigt das Foto', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Anna');
    await openGame(page);
    await cell(page).click();
    await photoFrom(page, { ...people.Anna, client: await clientOf(people.Anna) }, gameId);
    await button(page, 'Um Bestätigung bitten').click();
    await expect(card(page).getByRole('alert')).toHaveText('Das Foto hat sich inzwischen geändert.');
    await expect(button(page, 'Foto ersetzen')).toBeVisible();
    await expect(button(page, 'Um Bestätigung bitten')).toHaveCount(0);
  });

  test('Anna hat auf dem anderen Handy die Bestätigung gegen ein Foto getauscht: „Doch nicht erledigt“ lädt den Stand neu', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Anna');
    await openGame(page);
    await askInApp(page);
    await answerAs(people.Carla, gameId, people.Anna, true);
    await openGame(page);
    await cell(page).click();
    const other = await clientOf(people.Anna);
    expect((await other.rpc('uncheck_cell', { task: await taskId(gameId) })).error).toBeNull();
    await photoFrom(page, { ...people.Anna, client: other }, gameId);
    await button(page, 'Doch nicht erledigt').click();
    await button(page, 'Zurücknehmen').click();
    await expect(button(page, 'Foto ersetzen')).toBeVisible();
    await expect(card(page).getByRole('alert')).toHaveText('Das Foto hat sich inzwischen geändert.');
    expect(await checkedAt(gameId, people.Anna)).not.toBeNull();
  });

  test('und umgekehrt: Das Foto ist inzwischen gegen eine Bestätigung getauscht; die Meldung bleibt stehen (Prüfung, Befund 2)', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Anna');
    const other = await clientOf(people.Anna);
    const photo = await photoFrom(page, { ...people.Anna, client: other }, gameId);
    await openGame(page);
    await cell(page).click();
    await expect(button(page, 'Foto ersetzen')).toBeVisible();
    expect((await other.rpc('remove_photo', { photo })).error).toBeNull();
    await askAs({ ...people.Anna, client: other }, gameId);
    await answerAs(people.Carla, gameId, people.Anna, true);
    await button(page, 'Doch nicht erledigt').click();
    await button(page, 'Löschen').click();
    await expect(card(page).getByText('Bestätigt von Carla', { exact: true })).toBeVisible();
    await expect(card(page).getByRole('alert')).toHaveText('Das Foto hat sich inzwischen geändert.');
    expect(await checkedAt(gameId, people.Anna)).not.toBeNull();
  });

  test('ein gescheitertes Video bleibt zum nochmal Hochladen, auch wenn danach ein Foto scheitert (Prüfung, Befund 1) @chromium', async ({ page }) => {
    await needsRecording(page);
    await fakeCamera(page);
    await runningGame(page, 'Anna');
    await openGame(page);
    await page.route(/\/storage\/v1\/object\/evidence/, brokenStorage);
    await cell(page, ALL).click();
    await recordVideo(page);
    await expect(button(page, 'Nochmal hochladen')).toBeVisible();
    await choosePhoto(page);
    await expect(card(page).getByRole('alert')).toHaveText('Das Foto konnte nicht hochgeladen werden. Versuch es noch einmal.');
    await expect(button(page, 'Nochmal hochladen')).toBeVisible();
    await page.unrouteAll();
    await button(page, 'Nochmal hochladen').click();
    await expect(card(page)).toHaveCount(0);
    await cell(page, ALL).click();
    await expect(button(page, 'Video ersetzen')).toBeVisible();
  });

  test('M18 Anna löscht ihr Foto nach dem Ende: „Erledigt“ bleibt, ohne „Bestätigt“ und ohne weitere Wege', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Anna');
    await openGame(page);
    await cell(page).click();
    await choosePhoto(page);
    await expect(cell(page)).toHaveAccessibleName(/, erledigt/);
    await endGame(gameId);
    await openGame(page);
    await cell(page).click();
    await button(page, 'Foto löschen').click();
    await button(page, 'Löschen').click();
    await expect(card(page)).toHaveCount(0);
    await cell(page).click();
    await expect(card(page).getByText('Erledigt', { exact: true })).toBeVisible();
    await expect(card(page).getByText(/^Bestätigt/)).toHaveCount(0);
    await expect(buttons(page)).toHaveText(['Schließen']);
    expect(await checkedAt(gameId, people.Anna)).not.toBeNull();
  });
});

/** Der Speicher ist gestört und nimmt keine Datei an. */
const brokenStorage = (route: Route) =>
  route.request().method() === 'POST'
    ? route.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, json: { statusCode: '500', error: 'Internal', message: 'kaputt' } })
    : route.continue();

/** Annas zweites Gerät: dasselbe Konto über die Schnittstelle. */
async function clientOf(person: Person): Promise<SupabaseClient> {
  const { data, error } = await adminClient().auth.admin.getUserById(person.id);
  if (error) throw error;
  return signedInClient(data.user.email!);
}
