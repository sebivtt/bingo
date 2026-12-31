// „Zum Spiel“ aus den Erinnerungsmails (Issue #115) öffnet genau dieses Spiel, in iPhone-Größe mit WebKit gegen die lokale
// Supabase. Tom, Anna, Dora und alle Adressen sind erfunden.
import { expect, test, type Page } from '@playwright/test';
import { addPlayer, adminClient, createAccount, createGameFor, latestMail, uniqueEmail } from '../support/local-supabase';

async function signIn(page: Page, email: string) {
  await page.getByLabel('Deine Mail-Adresse').fill(email);
  await page.getByRole('button', { name: 'Code schicken' }).click();
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(email)).code);
  await page.getByRole('button', { name: 'Anmelden' }).click();
}

/** Zwei Spiele von Tom mit Anna; liefert die Kennung des ersten und Annas Mail-Adresse. */
async function annasGames() {
  const email = uniqueEmail('anna');
  const [tom, anna] = [await createAccount(uniqueEmail('tom'), 'Tom'), await createAccount(email, 'Anna')];
  const gameId = await createGameFor(tom, { title: 'Skiurlaub 2027' });
  for (const game of [gameId, await createGameFor(tom, { title: 'Anderes Spiel' })]) await addPlayer(game, anna);
  return { gameId, email };
}

const gamePage = (page: Page) => page.getByRole('heading', { name: 'Skiurlaub 2027', exact: true });
const home = (page: Page, name: string) => page.getByRole('heading', { name: `Hallo ${name}`, exact: true });

test('S65 angemeldet öffnet der Link das Spiel; „Zurück“ und Neuladen führen danach zu „Meine Spiele“', async ({ page }) => {
  const { gameId, email } = await annasGames();
  await page.goto('/');
  await signIn(page, email);
  await expect(home(page, 'Anna')).toBeVisible();
  await page.goto(`/spiel/${gameId}`);
  await expect(gamePage(page)).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/');
  await page.getByRole('button', { name: 'Zurück' }).click();
  await expect(home(page, 'Anna')).toBeVisible();
  await page.reload();
  await expect(home(page, 'Anna')).toBeVisible();
});

test('S65 ohne Anmeldung geht es nach dem Code zum Spiel, auch wenn das iPhone die Seite zwischendurch neu lädt', async ({ page }) => {
  const { gameId, email } = await annasGames();
  await page.goto(`/spiel/${gameId}`);
  await page.getByLabel('Deine Mail-Adresse').fill(email);
  await page.getByRole('button', { name: 'Code schicken' }).click();
  await expect(page.getByLabel('Code', { exact: true })).toBeVisible();
  await page.reload();
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(email)).code);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await expect(gamePage(page)).toBeVisible();
});

test('V52 wer nicht im Spiel ist, sieht über den Link nur „Meine Spiele“, nichts vom Spiel', async ({ page }) => {
  const { gameId } = await annasGames();
  const email = uniqueEmail('dora');
  await createAccount(email, 'Dora');
  await page.goto(`/spiel/${gameId}`);
  await signIn(page, email);
  await expect(home(page, 'Dora')).toBeVisible();
  await expect(page.getByText('Skiurlaub 2027')).toHaveCount(0);
});

test('es gilt der zuletzt geöffnete Link, ob Einladung oder Spiel (Prüfung, Befund 2)', async ({ page }) => {
  const { gameId, email } = await annasGames();
  const invited = await createGameFor(await createAccount(uniqueEmail('tom'), 'Tom'), { title: 'Neue Runde' });
  const { data } = await adminClient().from('game_invites').select('code').eq('game_id', invited).single();
  const invitation = `/einladung/${(data as { code: string }).code}`;
  const invitePage = page.getByText('Tom lädt dich zu ‚Neue Runde‘ ein');

  await page.goto(`/spiel/${gameId}`);
  await expect(page.getByLabel('Deine Mail-Adresse')).toBeVisible();
  await page.goto(invitation);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await signIn(page, email);
  await expect(invitePage).toBeVisible();
  // Die Einladung ist noch offen; der Link zum Spiel ist jetzt der neuere.
  await page.goto(`/spiel/${gameId}`);
  await expect(gamePage(page)).toBeVisible();
  await page.reload();
  await expect(home(page, 'Anna')).toBeVisible();
});
