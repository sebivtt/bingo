// Eine angefangene Anmeldung verfällt (Issue #83, H3, Szenarien S200, S201, G216, G217), in iPhone-Größe gegen die lokale
// Supabase. Ben und seine Adresse sind erfunden; wie lange der Code her ist, steht im Speicher des Browsers.
import { expect, test as base, type Page } from '@playwright/test';
import { latestMail, uniqueEmail } from '../support/local-supabase';

// Ohne Service Worker, weil Playwright Anfragen einer von ihm gesteuerten Seite nicht zuverlässig abfängt.
const test = base.extend({ serviceWorkers: 'block' });

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const KEY = 'bingo.pending-sign-in';

const emailField = (page: Page) => page.getByLabel('Deine Mail-Adresse');
const codeField = (page: Page) => page.getByLabel('Code', { exact: true });
const stored = (page: Page) => page.evaluate((key) => localStorage.getItem(key), KEY);

/** Ben hat einen Code angefordert und steht bei „Code eingeben“; der Code ging angeblich vor `age` Millisekunden hinaus. */
async function codeSent(page: Page, age: number): Promise<string> {
  const email = uniqueEmail('ben');
  await page.goto('/');
  await emailField(page).fill(email);
  await page.getByRole('button', { name: 'Code schicken' }).click();
  await expect(codeField(page)).toBeVisible();
  await page.evaluate(([key, value]) => localStorage.setItem(key!, value!), [KEY, JSON.stringify({ email, sentAt: Date.now() - age })]);
  return email;
}

test('S200 zehn Minuten später: wie bisher „Code eingeben“', async ({ page }) => {
  const email = await codeSent(page, 10 * MINUTE);
  await page.reload();
  await expect(codeField(page)).toBeVisible();
  await expect(page.getByText(`Wir haben dir einen Code an ${email} geschickt.`)).toBeVisible();
});

test('S201 zwei Stunden später: Mail-Feld, die Adresse ist eingetragen, ein Tipp schickt einen neuen Code', async ({ page }) => {
  const email = await codeSent(page, 2 * HOUR);
  await page.reload();
  await expect(emailField(page)).toHaveValue(email);
  await expect(codeField(page)).toHaveCount(0);
  // Auch beim zweiten Öffnen noch.
  await page.reload();
  await expect(emailField(page)).toHaveValue(email);
  await page.getByRole('button', { name: 'Code schicken' }).click();
  await expect(codeField(page)).toBeVisible();
});

test('S201 die App lag so lange nur im Hintergrund: dasselbe beim Zurückkehren', async ({ page }) => {
  await page.clock.install();
  const email = await codeSent(page, 0);
  const returnToApp = () => page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')));
  await page.clock.fastForward(10 * MINUTE);
  await returnToApp();
  await expect(codeField(page)).toBeVisible();
  await page.clock.fastForward(2 * HOUR);
  await returnToApp();
  await expect(emailField(page)).toHaveValue(email);

  // Nach 24 Stunden ist auch die Adresse weg (Befund 4 der unabhängigen Prüfung).
  await page.clock.fastForward(24 * HOUR);
  await returnToApp();
  await expect(emailField(page)).toHaveValue('');
  expect(await stored(page)).toBeNull();
});

test('was man inzwischen selbst eingetippt hat, bleibt auch nach 24 Stunden im Mail-Feld stehen', async ({ page }) => {
  await page.clock.install();
  await codeSent(page, 2 * HOUR);
  await page.reload();
  await emailField(page).fill('ben.neu@example.org');
  await page.clock.fastForward(24 * HOUR);
  await page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')));
  await expect(emailField(page)).toHaveValue('ben.neu@example.org');
  expect(await stored(page)).toBeNull();
});

test('Link aus der Mail bei schwachem Netz: nur „Lädt …“, kein Knopf, der den Link verlöre; die späte Antwort meldet an (Befund 3)', async ({ page }) => {
  await page.clock.install();
  const email = await codeSent(page, 0);
  const { link } = await latestMail(email);
  let answer = () => {};
  const answered = new Promise<void>((resolve) => (answer = resolve));
  await page.route(/\/auth\/v1\/verify/, async (route) => {
    const response = await route.fetch();
    await answered;
    await route.fulfill({ response });
  });
  await page.goto(link);
  await expect(page.getByText('Lädt …')).toBeVisible();
  await page.clock.fastForward(15_000);
  await expect(page.getByText('Lädt …')).toBeVisible();
  await expect(page.getByRole('button')).toHaveCount(0);
  answer();
  await expect(page.getByLabel('Wie sollen dich die anderen nennen?')).toBeVisible();
});

test('G216 nach 25 Stunden: leeres Mail-Feld, die Adresse liegt nicht mehr auf dem Gerät', async ({ page }) => {
  await codeSent(page, 25 * HOUR);
  await page.reload();
  await expect(emailField(page)).toHaveValue('');
  expect(await stored(page)).toBeNull();
});

test('G217 die Uhr wurde zurückgestellt, der Code liegt scheinbar in der Zukunft: Man kommt trotzdem an einen neuen Code', async ({ page }) => {
  await page.clock.install();
  const email = await codeSent(page, -48 * HOUR);
  await page.reload();
  await expect(codeField(page)).toBeVisible();
  await expect(page.getByText(email)).toBeVisible();
  // Höchstens die übliche Minute, nicht zwei Tage.
  await page.clock.fastForward(MINUTE);
  await expect(page.getByRole('button', { name: 'Neuen Code schicken', exact: true })).toBeEnabled();
  // Und ab jetzt verfällt er wie jeder andere.
  await page.clock.fastForward(2 * HOUR);
  await page.reload();
  await expect(emailField(page)).toHaveValue(email);
});
