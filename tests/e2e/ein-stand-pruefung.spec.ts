// Befunde der unabhängigen Prüfung zum gemeinsamen Stand (Issue #185), in iPhone-Größe mit WebKit gegen die lokale Supabase.
// Tom (Ersteller), Ben, alle Aufgaben und Fotos sind erfunden.
import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { fullBoard, startGame } from '../support/local-supabase';
import { cameraPhoto } from '../support/photo';
import { openSettings } from '../support/settings';
import { alert, button, cell, holdChange, must, openGame, returnToApp, runningGame, taskId, test } from '../support/stand';
import { openTab } from '../support/tabs';

/** Safari meldet das Verlassen eines Felds nicht immer; ab jetzt kommt es nie an. */
const withoutBlur = (page: Page) =>
  page.evaluate(() => {
    for (const name of ['blur', 'focusout']) window.addEventListener(name, (event) => event.stopImmediatePropagation(), true);
  });

test('Befund 1: Titel getippt und „Zurück“, ohne das Feld zu verlassen: „Spiel starten“ zeigt danach das laufende Spiel', async ({ page }) => {
  await openGame(page);
  await openSettings(page);
  await withoutBlur(page);
  await page.getByLabel('Titel').fill('Skiurlaub 2028');
  await button(page, 'Zurück').dispatchEvent('click');
  await button(page, 'Spiel starten').click();
  await button(page, 'Starten').click();
  await expect(page.getByText('0 von 9 erledigt')).toBeVisible();
});

test('zweite Prüfung, A: Das Spiel läuft inzwischen, und der leere Titel lässt sich nicht speichern: Die Meldung bleibt', async ({ page }) => {
  const { gameId } = await openGame(page);
  await openSettings(page);
  await withoutBlur(page);
  await page.getByLabel('Titel').fill('');
  await startGame(gameId);
  await returnToApp(page);
  await page.waitForTimeout(1000);
  await button(page, 'Zurück').dispatchEvent('click');
  await expect(page.locator('#title-message')).toBeVisible();
  await page.waitForTimeout(1000);
  await expect(page.locator('#title-message')).toBeVisible();
  await page.getByLabel('Titel').fill('Skiurlaub 2028');
  await button(page, 'Zurück').dispatchEvent('click');
  await expect(runningGame(page)).toBeVisible();
});

test('zweite Prüfung, B: Ein leeres „Ablehnen“ hält das beendete Spiel nicht auf', async ({ page }) => {
  const tasks = fullBoard(3, { keyword: false });
  tasks[0] = { ...tasks[0]!, proof_types: ['confirmation'] };
  const { gameId, people } = await openGame(page, { me: 'Ben', players: ['Ben', 'Carla'], started: true, tasks });
  await must(people.Carla.ipad.rpc('request_confirmation', { task: await taskId(gameId, 'Aufgabe 1'), entry: randomUUID() }));
  await openTab(page, 'Brett');
  await button(page, '1 Anfrage wartet auf dich').click();
  await button(page, 'Ablehnen').click();
  await must(people.Tom.ipad.rpc('end_game', { game: gameId }));
  await openTab(page, 'Brett');
  await expect(page.locator('.result')).toBeVisible();
});

test.describe('Befund 2: Das Spiel ist inzwischen vorbei, und ein Foto wird abgelehnt, als die Karte schon zu ist', () => {
  async function uploadAfterEnd(page: Page) {
    const tasks = fullBoard(3, { keyword: false });
    tasks[0] = { ...tasks[0]!, proof_types: ['photo'] };
    const { gameId, people } = await openGame(page, { me: 'Ben', started: true, tasks });
    await must(people.Tom.ipad.rpc('end_game', { game: gameId }));
    const answer = await holdChange(page, /\/rpc\/add_photo/);
    await cell(page, 1).click();
    const chooser = page.waitForEvent('filechooser');
    await button(page, 'Foto hinzufügen').click();
    await (await chooser).setFiles({ name: 'foto.jpg', mimeType: 'image/jpeg', buffer: await cameraPhoto(page, 'seagreen', 600, 450) });
    await answer.asked();
    await button(page, 'Schließen').click();
    return answer;
  }

  test('die Meldung bleibt stehen, auch wenn das beendete Spiel erscheint', async ({ page }) => {
    const answer = await uploadAfterEnd(page);
    answer.succeed();
    await expect(page.locator('.result')).toBeVisible();
    await page.waitForTimeout(1000);
    await expect(alert(page)).toContainText('Das Spiel ist vorbei.');
  });

  test('ebenso, wenn das beendete Spiel schon vorher durch einen Reiterwechsel erschien', async ({ page }) => {
    const answer = await uploadAfterEnd(page);
    await openTab(page, 'Brett');
    await expect(page.locator('.result')).toBeVisible();
    answer.succeed();
    await expect(alert(page)).toContainText('Das Spiel ist vorbei.');
  });
});

test('Befund 3: Hängt eine Antwort beim Nachladen, kommt die nächste eigene Änderung trotzdem in die Rangliste', async ({ page }) => {
  await openGame(page, { started: true });
  await expect(runningGame(page)).toBeVisible();
  await page.waitForTimeout(500);
  let first = true;
  await page.route(/\/rest\/v1\/rpc\/leaderboard/, async (route) => {
    if (!first) return route.fallback();
    first = false;
    return new Promise(() => undefined);
  });
  for (const number of [1, 2]) {
    await cell(page, number).click();
    await button(page, 'Erledigt').click();
    await expect(page.getByText(`${number} von 9 erledigt`)).toBeVisible();
  }
  // Ohne den Reiter anzutippen: Das lüde von selbst neu.
  await expect(page.getByText('2 Felder')).toHaveCount(1, { timeout: 9000 });
});

test('Befund 4: abgelehnt, während „Zurück“ noch wartet: Beim nächsten „Zurück“ steht das laufende Spiel da', async ({ page }) => {
  const { gameId } = await openGame(page);
  await openSettings(page);
  await startGame(gameId);
  const answer = await holdChange(page, /\/rest\/v1\/games/);
  await page.getByLabel('Größe').selectOption('4');
  await answer.asked();
  await button(page, 'Zurück').click();
  answer.succeed();
  await expect(alert(page)).toHaveText('Das Spiel ist schon gestartet.');
  await page.waitForTimeout(1000);
  await expect(alert(page)).toHaveText('Das Spiel ist schon gestartet.');
  await button(page, 'Zurück').click();
  await expect(runningGame(page)).toBeVisible();
});

for (const [from, to] of [[4, 11], [11, 4]] as const) {
  test(`Befund 5: Brett am iPad verkleinert, Tom tauscht Feld ${from} mit ${to}: Die Meldung nennt den Grund`, async ({ page }) => {
    const { gameId, people } = await openGame(page, { size: 4 });
    await cell(page, from).click();
    await button(page, 'Tauschen').click();
    await must(people.Tom.ipad.from('games').update({ size: 3 }).eq('id', gameId));
    await cell(page, to).click();
    await expect(alert(page)).toHaveText('Dieses Feld gibt es nicht mehr. Das Brett ist jetzt kleiner.');
    await expect(page.locator('[data-cell]')).toHaveCount(9);
  });
}
