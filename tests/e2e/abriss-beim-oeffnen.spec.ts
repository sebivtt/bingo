// Das Netz reißt ab, während die Spielseite noch lädt, und Tom startet das Spiel in dieser Zeit (Issue #188, Szenarien S173,
// V106, G184, G185), in iPhone-Größe mit WebKit gegen die lokale Supabase. Tom (Ersteller) und Carla sind erfunden.
import { expect, type BrowserContext, type Page } from '@playwright/test';
import { adminClient, startGame } from '../support/local-supabase';
import { cell, gameEntry, heading, must, openGame, runningGame, test } from '../support/stand';

const PREPARING = 'Tom bereitet das Brett noch vor.';

/**
 * Carla tippt auf das Spiel; das Netz reißt ab, während die Anfrage nach `part` unterwegs ist und alles andere schon da
 * ist. Danach geschieht `meanwhile`, und das Netz kommt zurück. Die abgebrochene Anfrage holt Supabase von selbst noch einmal;
 * ihre Antwort kommt hier immer erst, nachdem die App gemerkt hat, dass das Netz zurück ist. Nur dann trat der Fehler auf.
 */
async function loseNetWhileOpening(page: Page, context: BrowserContext, part: RegExp, meanwhile: (gameId: string) => Promise<void>) {
  const game = await openGame(page, { me: 'Carla', players: ['Carla'], open: false });
  // „Meine Spiele“ speichert im Hintergrund alle Spiele; erst danach stammt jede Anfrage von der Spielseite.
  await page.waitForTimeout(1500);
  let asked = () => {};
  const underWay = new Promise<void>((resolve) => (asked = resolve));
  let cut = () => {};
  const broken = new Promise<void>((resolve) => (cut = resolve));
  let noticed = () => {};
  const netIsBack = new Promise<void>((resolve) => (noticed = resolve));
  let first = true;
  await page.route(part, async (route) => {
    if (!first) {
      await netIsBack;
      return route.fallback();
    }
    first = false;
    asked();
    await broken;
    await route.abort('internetdisconnected');
  });
  await gameEntry(page).click();
  await underWay;
  await page.waitForTimeout(500);
  await context.setOffline(true);
  cut();
  await meanwhile(game.gameId);
  const probe = page.waitForResponse(/\/rest\/v1\/profiles\?select=id&limit=1/);
  await context.setOffline(false);
  await probe;
  await page.waitForTimeout(500);
  noticed();
  return game;
}

const PARTS: [string, RegExp][] = [
  ['die Aufgaben', /\/rest\/v1\/tasks\?/],
  ['das Spiel selbst', /\/rest\/v1\/games\?select=id%2C.*id=eq/],
  ['das eigene Brett', /\/rest\/v1\/board_cells\?/],
  ['die Mitspieler', /\/rpc\/list_players/],
  ['die Rangliste', /\/rpc\/leaderboard/],
  ['der Verlauf', /\/rpc\/game_feed/],
];

for (const [name, part] of PARTS) {
  test(`S173, V106 unterwegs war noch: ${name}. Danach steht von selbst das laufende Spiel mit Carlas Brett da`, async ({ page, context }) => {
    await loseNetWhileOpening(page, context, part, startGame);
    await expect(page.getByText('0 von 9 erledigt')).toBeVisible({ timeout: 20_000 });
    await expect(cell(page, 1)).toContainText('Aufgabe 1');
    await expect(page.getByText(PREPARING)).toHaveCount(0);
  });
}

test('S173 auch wenn das Gerät den Abriss nicht meldet', async ({ page }) => {
  const game = await openGame(page, { me: 'Carla', players: ['Carla'], open: false });
  await page.waitForTimeout(1500);
  let first = true;
  await page.route(/\/rest\/v1\/tasks\?/, async (route) => {
    if (!first) return route.fallback();
    first = false;
    await page.waitForTimeout(500);
    await startGame(game.gameId);
    await route.abort('connectionreset');
  });
  await gameEntry(page).click();
  await expect(page.getByText('0 von 9 erledigt')).toBeVisible({ timeout: 20_000 });
  await expect(cell(page, 1)).toContainText('Aufgabe 1');
});

test('G184 nicht gestartet: Das Spiel in Vorbereitung steht da wie bisher', async ({ page, context }) => {
  await loseNetWhileOpening(page, context, PARTS[0]![1], () => page.waitForTimeout(500));
  await expect(page.getByText(PREPARING)).toBeVisible({ timeout: 20_000 });
  await expect(runningGame(page)).toHaveCount(0);
});

test('G185 Tom löscht das Spiel in dieser Zeit: Carla landet bei „Meine Spiele“', async ({ page, context }) => {
  await loseNetWhileOpening(page, context, PARTS[0]![1], (gameId) => must(adminClient().from('games').delete().eq('id', gameId)));
  await expect(heading(page, 'Hallo Carla')).toBeVisible({ timeout: 20_000 });
  await expect(gameEntry(page)).toHaveCount(0);
});
