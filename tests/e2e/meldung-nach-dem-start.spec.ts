// Gleich nach „Spiel starten“ geändert, und es scheitert erst im laufenden Spiel (Issue #177, Szenarien S163, S164, V100,
// G171–G173), in iPhone-Größe mit WebKit gegen die lokale Supabase. Tom (Ersteller) und Ben sind erfunden.
import { expect, type Page } from '@playwright/test';
import { adminClient, createGameFor } from '../support/local-supabase';
import { openSettings, settingsButton } from '../support/settings';
import { OFFLINE, alert, button, heading, holdChange, holdReads, openGame, playerList, runningGame, test } from '../support/stand';

/** Tom startet das Spiel, öffnet die Einstellungen und ändert dort etwas; `tap` löst die Änderung aus, `pattern` hält sie fest. */
async function changeWhileStarting(page: Page, pattern: RegExp, tap: () => Promise<void>) {
  const game = await openGame(page);
  page.on('dialog', (dialog) => void dialog.accept());
  await expect(button(page, 'Spiel starten')).toBeVisible();
  await page.waitForTimeout(500);
  const reads = await holdReads(page, /\/rest\/v1\/rpc\/list_players/);
  await button(page, 'Spiel starten').click();
  await button(page, 'Starten').click();
  await reads.read();
  await openSettings(page);
  const change = await holdChange(page, pattern);
  await tap();
  await change.asked();
  await reads.release();
  await expect(runningGame(page)).toBeVisible();
  await expect(alert(page)).toHaveCount(0);
  return { ...game, change };
}

const removeBen = (page: Page) => changeWhileStarting(page, /\/rpc\/remove_player/, () => button(page, 'Ben entfernen').click());

test('S163 „Entfernen“ scheitert spät: Die Meldung steht oben im Spiel, und Ben ist noch dabei', async ({ page }) => {
  const { change } = await removeBen(page);
  change.fail();
  await expect(alert(page)).toHaveText(OFFLINE);
  await expect(alert(page)).toBeInViewport();
  await expect(runningGame(page)).toBeVisible();
  await openSettings(page);
  await expect(playerList(page)).toContainText('Ben');
});

test('S163 dasselbe bei „Wieder zulassen“', async ({ page }) => {
  const game = await openGame(page, { players: [] });
  const { error } = await adminClient().from('removed_players').insert({ game_id: game.gameId, user_id: game.people.Ben.id });
  if (error) throw error;
  await page.reload();
  await page.getByRole('button', { name: /^Skiurlaub 2027/ }).click();
  await expect(button(page, 'Spiel starten')).toBeVisible();
  await page.waitForTimeout(500);
  const reads = await holdReads(page, /\/rest\/v1\/rpc\/list_players/);
  await button(page, 'Spiel starten').click();
  await button(page, 'Starten').click();
  await reads.read();
  await openSettings(page);
  const change = await holdChange(page, /\/rpc\/readmit_player/);
  await button(page, 'Ben wieder zulassen').click();
  await change.asked();
  await reads.release();
  await expect(runningGame(page)).toBeVisible();
  change.fail();
  await expect(alert(page)).toHaveText(OFFLINE);
});

test('V100 gelingt „Entfernen“ spät, kommt keine Meldung, und Ben steht unter „Entfernt“', async ({ page }) => {
  const { change } = await removeBen(page);
  change.succeed();
  await openSettings(page);
  await expect(playerList(page, 'Entfernt')).toContainText('Ben');
  await expect(alert(page)).toHaveCount(0);
  await expect(page.getByText(OFFLINE)).toHaveCount(0);
});

const notifySwitch = (page: Page) => page.getByRole('switch', { name: 'Spielstart' });

test('S164 eine eigene Mitteilung umgestellt, das gelingt spät: Der Schalter zeigt den neuen Stand', async ({ page }) => {
  const { change } = await changeWhileStarting(page, /\/notification_settings/, () => notifySwitch(page).click());
  change.succeed();
  await openSettings(page);
  await expect(notifySwitch(page)).not.toBeChecked();
  await expect(alert(page)).toHaveCount(0);
});

test('S164 scheitert es, kommt die Meldung, und der Schalter zeigt den alten Stand', async ({ page }) => {
  const { change } = await changeWhileStarting(page, /\/notification_settings/, () => notifySwitch(page).click());
  change.fail();
  await expect(alert(page)).toHaveText(OFFLINE);
  await openSettings(page);
  await expect(notifySwitch(page)).toBeChecked();
});

test('G171 der Titel scheitert spät: Die Meldung steht oben, der alte Titel gilt', async ({ page }) => {
  const { change, gameId } = await changeWhileStarting(page, /\/rest\/v1\/games/, async () => {
    await page.getByLabel('Titel').fill('Skiurlaub 2028');
    await page.getByLabel('Titel').blur();
  });
  change.fail();
  await expect(alert(page)).toHaveText(OFFLINE);
  await expect(heading(page, 'Skiurlaub 2027')).toBeVisible();
  await openSettings(page);
  await expect(page.getByLabel('Titel')).toHaveValue('Skiurlaub 2027');
  const { data } = await adminClient().from('games').select('title').eq('id', gameId).single();
  expect(data).toEqual({ title: 'Skiurlaub 2027' });
});

test('G172 der zweite Versuch gelingt: Die Meldung verschwindet', async ({ page }) => {
  const { change } = await removeBen(page);
  change.fail();
  await expect(alert(page)).toHaveText(OFFLINE);
  await openSettings(page);
  await button(page, 'Ben entfernen').click();
  await expect(playerList(page, 'Entfernt')).toContainText('Ben');
  await button(page, 'Zurück').click();
  await expect(settingsButton(page)).toBeVisible();
  await expect(alert(page)).toHaveCount(0);
});

test('G173 Tom hat das Spiel schon verlassen: Nirgends erscheint eine Meldung dazu', async ({ page }) => {
  const { change, people } = await removeBen(page);
  await createGameFor(people.Tom.id, { title: 'Osterurlaub 2027' });
  await button(page, 'Zurück').click();
  await expect(heading(page, 'Hallo Tom')).toBeVisible();
  change.fail();
  await page.waitForTimeout(1000);
  await expect(page.getByText(OFFLINE)).toHaveCount(0);
  await page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')));
  await page.getByRole('button', { name: /^Osterurlaub 2027/ }).click();
  await expect(heading(page, 'Osterurlaub 2027')).toBeVisible();
  await expect(page.getByText(OFFLINE)).toHaveCount(0);
});
