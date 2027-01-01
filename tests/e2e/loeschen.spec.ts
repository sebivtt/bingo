// Hinweis mit Datum nach dem Spielende und was nach dem Löschen der Fotos und Videos zu sehen ist (Issue #43, Szenarien
// S64, S67, G47, G48), in iPhone-Größe mit WebKit gegen die lokale Supabase. Gelöscht wird mit dem echten nächtlichen
// Programm. Tom (Ersteller), Anna, Ben, alle Adressen, Aufgaben, Fotos und Videos sind erfunden. Rechte und Fristen
// prüft tests/db/loeschen.test.ts. Die mit `@chromium` markierten Tests laufen zusätzlich mit Chromium (Issue #90).
import { randomUUID } from 'node:crypto';
import { test as base, expect, type Page } from '@playwright/test';
import {
  addPlayer,
  addTasks,
  adminClient,
  berlinDate,
  createAccount,
  createGameFor,
  deleteExpired,
  endGame,
  fullBoard,
  latestMail,
  startGame,
  uniqueEmail,
} from '../support/local-supabase';
import { cameraPhoto } from '../support/photo';
import { openTab } from '../support/tabs';
import { openSettings } from '../support/settings';

// Ohne Service Worker, weil Playwright Anfragen einer von ihm gesteuerten Seite nicht zuverlässig abfängt.
const test = base.extend({ serviceWorkers: 'block' });

/** „11.04.2027“, `days` Tage von heute aus. */
const germanDate = (days: number) => berlinDate(days).split('-').reverse().join('.');
const notice = (days: number) => `Fotos und Videos sind noch bis ${germanDate(days)} da. Sichere sie vorher.`;
const ANY_NOTICE = /Fotos und Videos sind noch bis/;
const PHOTO_GONE = 'Foto nach 30 Tagen gelöscht';
const VIDEO_GONE = 'Video nach 30 Tagen gelöscht';

type Game = { gameId: string; me: string; ben: string };

/** Ein laufendes 3×3-Spiel mit Ben; in der App angemeldet ist Tom (Ersteller) oder Anna. */
async function signedInGame(page: Page, name: 'Tom' | 'Anna'): Promise<Game> {
  const email = uniqueEmail(name.toLowerCase());
  const [me, ben] = [await createAccount(email, name), await createAccount(uniqueEmail('ben'), 'Ben')];
  const creator = name === 'Tom' ? me : await createAccount(uniqueEmail('tom'), 'Tom');
  const gameId = await createGameFor(creator, { size: 3, shuffle_per_player: false });
  await addTasks(gameId, fullBoard(3).map((task) => ({ ...task, proof_types: ['photo', 'video'] })));
  for (const player of [me, ben]) if (player !== creator) await addPlayer(gameId, player);
  await startGame(gameId);
  await page.goto('/');
  await page.getByLabel('Deine Mail-Adresse').fill(email);
  await page.getByRole('button', { name: 'Code schicken' }).click();
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(email)).code);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await expect(page.getByRole('heading', { name: `Hallo ${name}`, exact: true })).toBeVisible();
  return { gameId, me, ben };
}

/** Trägt als Verwaltung ein Foto oder Video zu „Aufgabe <cell>“ ein; das Video ist nur dem Namen nach eins. */
async function addEvidence(page: Page, gameId: string, person: string, cell: number, kind: 'photo' | 'video' = 'photo') {
  const admin = adminClient();
  const { data } = await admin.from('tasks').select('id').eq('game_id', gameId).eq('text', `Aufgabe ${cell}`).single();
  const own = { game_id: gameId, user_id: person, task_id: (data as { id: string }).id };
  const name = `${gameId}/${person}/${own.task_id}/${randomUUID()}`;
  const picture = new Uint8Array(await cameraPhoto(page, 'steelblue', 640, 480));
  const upload = async (bucket: string, path: string, contentType: string) => {
    const { error } = await admin.storage.from(bucket).upload(path, picture, { contentType });
    if (error) throw error;
  };
  await upload('evidence', kind === 'photo' ? `${name}.jpg` : `${name}.thumb.jpg`, 'image/jpeg');
  if (kind === 'video') await upload('evidence-videos', `${name}.mp4`, 'video/mp4');
  const now = new Date().toISOString();
  const checked = await admin.from('board_cells').update({ checked_at: now, arrived_at: now }).match(own);
  const path = kind === 'photo' ? `${name}.jpg` : `${name}.mp4`;
  const { error } = await admin.from('evidence').insert({ ...own, path, seconds: kind === 'video' ? 20 : null });
  if (checked.error ?? error) throw checked.error ?? error;
}

const entry = (page: Page) => page.getByRole('button', { name: /^Skiurlaub 2027/ });
const feed = (page: Page) => page.getByRole('tabpanel', { name: 'Verlauf' });
const card = (page: Page) => page.getByRole('dialog');

async function openGame(page: Page) {
  await page.reload();
  await entry(page).click();
  await expect(page.getByTestId('brett')).toBeVisible();
}

test('S64 Tom beendet das Spiel: Hinweis mit Datum oben im Spiel und in „Meine Spiele“ @chromium', async ({ page }) => {
  const { gameId, ben } = await signedInGame(page, 'Tom');
  await addEvidence(page, gameId, ben, 1);
  await openGame(page);
  await expect(page.getByText(ANY_NOTICE)).toHaveCount(0);
  await openSettings(page);
  await page.getByRole('button', { name: 'Spiel beenden' }).click();
  const hint = notice(30);
  await page.getByRole('button', { name: 'Beenden', exact: true }).click();
  await expect(page.getByText(hint)).toBeVisible();
  // Oben im Spiel, also über dem Brett.
  const [noticeBox, board] = [await page.getByText(hint).boundingBox(), await page.getByTestId('brett').boundingBox()];
  expect(noticeBox!.y).toBeLessThan(board!.y);
  await page.getByRole('button', { name: 'Zurück' }).click();
  await expect(entry(page)).toContainText(hint);
});

test('S64 am letzten Tag steht der Hinweis noch da, danach nicht mehr', async ({ page }) => {
  const { gameId, ben } = await signedInGame(page, 'Anna');
  await addEvidence(page, gameId, ben, 1);
  await endGame(gameId, 30);
  await openGame(page);
  await expect(page.getByText(notice(0))).toBeVisible();
  await endGame(gameId, 31);
  await openGame(page);
  await expect(page.getByText('Endstand')).toBeVisible();
  await expect(page.getByText(ANY_NOTICE)).toHaveCount(0);
});

test('S64 ohne Netz bleibt der Hinweis stehen', async ({ page, context }) => {
  const { gameId, ben } = await signedInGame(page, 'Anna');
  await addEvidence(page, gameId, ben, 1);
  const hint = notice(28);
  await endGame(gameId, 2);
  await openGame(page);
  await expect(page.getByText(hint)).toBeVisible();
  await page.waitForLoadState('networkidle');
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Zurück' }).click();
  await expect(entry(page)).toContainText(hint);
  await entry(page).click();
  await expect(page.getByText(hint)).toBeVisible();
});

test('S67 nach dem Löschen: in Verlauf und Karten der Satz statt des Bilds, „Sichern“ ist weg @chromium', async ({ page }) => {
  const { gameId, me, ben } = await signedInGame(page, 'Anna');
  await addEvidence(page, gameId, me, 1);
  await addEvidence(page, gameId, me, 2, 'video');
  await addEvidence(page, gameId, ben, 3);
  await endGame(gameId, 2);
  await openGame(page);
  await openTab(page, 'Verlauf');
  await expect(feed(page).getByRole('button', { name: 'Meine Fotos und Videos sichern' })).toBeVisible();
  // Erst jetzt über die Frist: Ein gleichzeitig laufender Test könnte sonst schon vorher löschen.
  await endGame(gameId, 31);
  expect(deleteExpired()).toMatchObject({ exitCode: 0 });

  await openGame(page);
  await openTab(page, 'Verlauf');
  await expect(feed(page).getByRole('listitem')).toHaveCount(3);
  await expect(feed(page).getByText(PHOTO_GONE)).toHaveCount(2);
  await expect(feed(page).getByText(VIDEO_GONE)).toHaveCount(1);
  await expect(feed(page).getByRole('img')).toHaveCount(0);
  await expect(feed(page).getByRole('button')).toHaveCount(0);
  await openTab(page, 'Brett');
  await expect(page.getByText(ANY_NOTICE)).toHaveCount(0);
  await expect(page.getByText('2 von 9 erledigt')).toBeVisible();

  for (const [cell, text] of [[1, PHOTO_GONE], [2, VIDEO_GONE]] as const) {
    await page.getByRole('button', { name: new RegExp(`^Feld ${cell}: .+, erledigt`) }).click();
    await expect(card(page).getByText(text)).toBeVisible();
    await expect(card(page).getByText('Erledigt', { exact: true })).toBeVisible();
    // Nicht verwechselt mit „Tom hat dein Foto entfernt.“, und es gibt nichts mehr zu löschen.
    await expect(card(page).getByText(/entfernt/)).toHaveCount(0);
    await expect(card(page).getByRole('button')).toHaveText(['Schließen']);
    await card(page).getByRole('button', { name: 'Schließen' }).click();
  }

  await openTab(page, 'Rangliste');
  await page.getByRole('list', { name: 'Rangliste' }).getByRole('button', { name: 'Ben' }).click();
  await page.getByRole('button', { name: /^Feld 3:/ }).click();
  await expect(card(page).getByText(PHOTO_GONE)).toBeVisible();
});

test('G47 ohne Fotos und Videos kein Hinweis; löscht Anna ihr letztes, verschwindet er', async ({ page }) => {
  const { gameId, me } = await signedInGame(page, 'Anna');
  const hint = notice(28);
  await endGame(gameId, 2);
  await page.reload();
  await expect(entry(page)).toContainText('Beendet');
  await expect(entry(page)).not.toContainText(ANY_NOTICE);
  await addEvidence(page, gameId, me, 1);
  await openGame(page);
  await expect(page.getByText(hint)).toBeVisible();
  await page.getByRole('button', { name: /^Feld 1:/ }).click();
  await card(page).getByRole('button', { name: 'Foto löschen' }).click();
  await card(page).getByRole('button', { name: 'Löschen', exact: true }).click();
  await expect(page.getByText(ANY_NOTICE)).toHaveCount(0);
});

test('G48 im laufenden Spiel ohne Enddatum kein Hinweis', async ({ page }) => {
  const { gameId, ben } = await signedInGame(page, 'Anna');
  await addEvidence(page, gameId, ben, 1);
  await page.reload();
  await expect(entry(page)).toContainText('Läuft');
  await expect(entry(page)).not.toContainText(ANY_NOTICE);
  await entry(page).click();
  await expect(page.getByTestId('brett')).toBeVisible();
  await expect(page.getByText(ANY_NOTICE)).toHaveCount(0);
  await openTab(page, 'Verlauf');
  await expect(feed(page).getByRole('img')).toHaveCount(1);
});
