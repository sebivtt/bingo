// Anmelden am ersten Abend: viele gleichzeitig und mit wackligem Netz (Issue #67, Szenarien S2, G1–G7, V2), in
// iPhone-Größe mit WebKit gegen die lokale Supabase. Grenzen und verlorene Antworten sind nachgestellt, weil die lokale
// Supabase viel höhere Grenzen hat. Dazu die Meldung zu einem alten Link (Issue #106, dort S1–S3, V1, G1–G5). Alle Personen und Adressen sind erfunden.
import { expect, test as base, type Page } from '@playwright/test';
import { anonymousClient, latestMail, mailsTo, uniqueEmail } from '../support/local-supabase';

const CROWDED = 'Gerade melden sich viele gleichzeitig an. Versuch es in ein paar Minuten noch einmal.';
const TOO_SOON = 'Gerade wurde schon ein Code verschickt. Versuch es in einer Minute noch einmal.';
const WRONG_CODE = 'Der Code stimmt nicht, ist abgelaufen oder wurde schon benutzt. Fordere einen neuen an.';
const OFFLINE = 'Keine Verbindung. Versuch es gleich noch einmal.';
const SPAM_HINT = 'Nichts da? Schau auch im Spam- oder Werbeordner nach.';

/** Echte Antworten von Supabase, jeweils mit Status 429. */
const HOURLY_LIMIT = { code: 'over_email_send_rate_limit', message: 'email rate limit exceeded' };
const IP_LIMIT = { code: 'over_request_rate_limit', message: 'Request rate limit reached' };
const minuteLimit = (seconds: number) => ({
  code: 'over_email_send_rate_limit',
  message: `For security purposes, you can only request this after ${seconds} seconds.`,
});

// Ohne Service Worker, weil Playwright Anfragen einer von ihm gesteuerten Seite nicht zuverlässig abfängt.
const test = base.extend({ serviceWorkers: 'block' });

type Endpoint = 'otp' | 'verify';
const address = (endpoint: Endpoint) => new RegExp(`/auth/v1/${endpoint}`);

/** Supabase lehnt ab jetzt jede Anfrage mit dieser Meldung ab. */
async function refuse(page: Page, endpoint: Endpoint, body: { code: string; message: string }) {
  // Die Kopfeinträge sind nötig, weil die Datenbank unter einer anderen Adresse läuft als die App.
  const headers = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*',
    'access-control-allow-methods': '*',
    'access-control-expose-headers': 'x-supabase-api-version',
    'x-supabase-api-version': '2024-01-01',
  };
  await page.route(address(endpoint), (route) =>
    route.request().method() === 'OPTIONS'
      ? route.fulfill({ status: 204, headers })
      : route.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify(body), headers }),
  );
}

/** Die Anfrage kommt beim Server an, aber die Antwort geht verloren. */
async function loseAnswer(page: Page, endpoint: Endpoint) {
  await page.route(address(endpoint), async (route) => {
    if (route.request().method() === 'OPTIONS') return route.continue();
    expect((await route.fetch()).ok(), 'der Server hat die Anfrage angenommen').toBe(true);
    return route.abort('connectionreset');
  });
}

const emailField = (page: Page) => page.getByLabel('Deine Mail-Adresse');
const codeField = (page: Page) => page.getByLabel('Code', { exact: true });
const resend = (page: Page) => page.getByRole('button', { name: /Neuen Code schicken/ });
const sendButton = (page: Page) => page.getByRole('button', { name: 'Code schicken', exact: true });
const alert = (page: Page) => page.getByRole('alert');
const signedIn = (page: Page) => page.getByLabel('Wie sollen dich die anderen nennen?');

async function fillEmail(page: Page, email: string) {
  await page.goto('/');
  await emailField(page).fill(email);
}

async function requestCode(page: Page, email: string) {
  await fillEmail(page, email);
  await sendButton(page).click();
  await expect(codeField(page)).toBeVisible();
}

async function enterCode(page: Page, code: string) {
  await codeField(page).fill(code);
  await page.getByRole('button', { name: 'Anmelden' }).click();
}

/** Eine Minute später: Die App gibt „Neuen Code schicken“ frei; lokal genügt Supabase eine Sekunde Abstand. */
async function aMinuteLater(page: Page) {
  await page.clock.fastForward(60_000);
  await new Promise((resolve) => setTimeout(resolve, 1100));
  await expect(resend(page)).toBeEnabled();
}

test.describe('viele melden sich gleichzeitig an', () => {
  test('S2 „Code eingeben“ nennt den Spam- und Werbeordner', async ({ page }) => {
    await requestCode(page, uniqueEmail('anna'));
    await expect(page.getByText(SPAM_HINT)).toBeVisible();
  });

  for (const [limit, answer] of [
    ['Stundengrenze', HOURLY_LIMIT],
    ['Grenze je IP-Adresse', IP_LIMIT],
    ['unbekannter Text von Supabase', { code: 'over_email_send_rate_limit', message: 'Please slow down.' }],
  ] as const) {
    test(`G1 „Code schicken“, ${limit}: Carla bleibt beim Mail-Feld, ihre Adresse bleibt stehen`, async ({ page }) => {
      await refuse(page, 'otp', answer);
      await fillEmail(page, 'carla@example.org');
      await sendButton(page).click();
      await expect(alert(page)).toHaveText(CROWDED);
      await expect(emailField(page)).toHaveValue('carla@example.org');
    });

    test(`G2 „Neuen Code schicken“, ${limit}: Ben bleibt bei „Code eingeben“, der alte Code geht weiter`, async ({ page }) => {
      await page.clock.install();
      const email = uniqueEmail('ben');
      await requestCode(page, email);
      const { code } = await latestMail(email);
      await aMinuteLater(page);
      await refuse(page, 'otp', answer);
      await resend(page).click();
      await expect(alert(page)).toHaveText(CROWDED);
      await enterCode(page, code);
      await expect(signedIn(page)).toBeVisible();
    });
  }

  test('G3 Code eingeben, Grenze je IP-Adresse: neue Meldung, der Code ist nicht verbraucht', async ({ page }) => {
    const email = uniqueEmail('anna');
    await requestCode(page, email);
    const { code } = await latestMail(email);
    await refuse(page, 'verify', IP_LIMIT);
    await enterCode(page, code);
    await expect(alert(page)).toHaveText(CROWDED);
    await page.unrouteAll();
    await page.getByRole('button', { name: 'Anmelden' }).click();
    await expect(signedIn(page)).toBeVisible();
  });
});

test.describe('die Antwort geht verloren', () => {
  test('G4 „Code schicken“: beim zweiten Tippen „Code eingeben“, der erste Code funktioniert', async ({ page }) => {
    const email = uniqueEmail('anna');
    await loseAnswer(page, 'otp');
    await fillEmail(page, email);
    await sendButton(page).click();
    await expect(alert(page)).toHaveText(OFFLINE);
    await page.unrouteAll();

    // Lokal gilt die Sperre je Adresse nur eine Sekunde, deshalb ist die Antwort aus dem Betrieb nachgestellt.
    await refuse(page, 'otp', minuteLimit(43));
    await sendButton(page).click();
    await expect(page.getByText(`Wir haben dir einen Code an ${email} geschickt.`)).toBeVisible();
    await expect(alert(page)).toHaveCount(0);
    // Die Restzeit zählt ab dem Code, der wirklich verschickt wurde, nicht ab dem zweiten Tippen.
    await expect(resend(page)).toHaveText(/\(in 4[0-3] s\)/);
    await expect(resend(page)).toBeDisabled();

    // Auch nach dem Wechsel in die Mail-App und zurück.
    await page.reload();
    expect(await mailsTo(email)).toHaveLength(1);
    await enterCode(page, (await latestMail(email)).code);
    await expect(signedIn(page)).toBeVisible();
  });

  test('„Neuen Code schicken“: beim zweiten Tippen Hinweis und Restzeit, der neue Code funktioniert', async ({ page }) => {
    await page.clock.install();
    const email = uniqueEmail('anna');
    await requestCode(page, email);
    await latestMail(email);
    await aMinuteLater(page);
    await loseAnswer(page, 'otp');
    await resend(page).click();
    await expect(alert(page)).toHaveText(OFFLINE);
    await page.unrouteAll();
    await refuse(page, 'otp', minuteLimit(43));
    await resend(page).click();
    await expect(alert(page)).toHaveText(TOO_SOON);
    await expect(resend(page)).toHaveText(/\(in 4[0-3] s\)/);
    await enterCode(page, (await latestMail(email, 2)).code);
    await expect(signedIn(page)).toBeVisible();
  });

  /** Nach verlorener Antwort hilft nur ein neuer Code; der geht spätestens eine Minute nach dem letzten. */
  async function newCodeWorks(page: Page, email: string) {
    await expect(resend(page)).toBeDisabled();
    await aMinuteLater(page);
    await resend(page).click();
    await enterCode(page, (await latestMail(email, 2)).code);
    await expect(signedIn(page)).toBeVisible();
  }

  test('G5 richtiger Code: beim zweiten Mal „schon benutzt“, mit einem neuen Code klappt es', async ({ page }) => {
    await page.clock.install();
    const email = uniqueEmail('anna');
    await requestCode(page, email);
    await loseAnswer(page, 'verify');
    await enterCode(page, (await latestMail(email)).code);
    await expect(alert(page)).toHaveText(OFFLINE);
    await page.unrouteAll();
    await page.getByRole('button', { name: 'Anmelden' }).click();
    await expect(alert(page)).toHaveText(WRONG_CODE);
    await newCodeWorks(page, email);
  });

  test('G6 Link aus der Mail: beim zweiten Mal „schon benutzt“, mit einem neuen Code klappt es', async ({ page }) => {
    await page.clock.install();
    const email = uniqueEmail('anna');
    await requestCode(page, email);
    const { link } = await latestMail(email);
    await loseAnswer(page, 'verify');
    await page.goto(link);
    await expect(alert(page)).toHaveText(OFFLINE);
    await page.unrouteAll();
    await page.goto(link);
    await expect(alert(page)).toHaveText(WRONG_CODE);
    await newCodeWorks(page, email);
  });

  test('V2 ohne Netz geht nichts hinaus: die App bleibt beim Mail-Feld, auch beim zweiten Tippen', async ({ page }) => {
    const email = uniqueEmail('anna');
    await page.route(address('otp'), (route) => route.abort('connectionreset'));
    await fillEmail(page, email);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await sendButton(page).click();
      await expect(sendButton(page)).toBeEnabled();
      await expect(alert(page)).toHaveText(OFFLINE);
      await expect(emailField(page)).toHaveValue(email);
    }
    expect(await mailsTo(email)).toHaveLength(0);
  });
});

/** Löst den Link aus einer Mail auf einem anderen Gerät ein; danach ist er schon benutzt. */
async function redeemElsewhere(link: string) {
  const tokenHash = new URL(link).searchParams.get('token_hash') ?? '';
  const { error } = await anonymousClient().auth.verifyOtp({ token_hash: tokenHash, type: 'email' });
  expect(error).toBeNull();
}

/** Ein Link aus einer Mail, die auf einem anderen Gerät angefordert wurde; hier ist keine Anmeldung angefangen. */
async function linkFromOtherDevice(email: string) {
  const emailRedirectTo = `${test.info().project.use.baseURL}/`;
  const { error } = await anonymousClient().auth.signInWithOtp({ email, options: { emailRedirectTo } });
  expect(error).toBeNull();
  return (await latestMail(email)).link;
}

/** Öffnet einen schon benutzten Link, ohne dass hier eine Anmeldung angefangen ist: Mail-Seite mit Meldung. */
async function openUsedLink(page: Page, email: string) {
  const link = await linkFromOtherDevice(email);
  await redeemElsewhere(link);
  await page.goto(link);
  await expect(emailField(page)).toBeVisible();
  await expect(alert(page)).toHaveText(WRONG_CODE);
  // Lokal genügt Supabase eine Sekunde Abstand bis zur nächsten Mail.
  await new Promise((resolve) => setTimeout(resolve, 1100));
}

/** Öffnet einen schon benutzten Link, während hier schon eine Anmeldung angefangen ist: „Code eingeben“ mit Meldung. */
async function openUsedLinkWhilePending(page: Page, email: string) {
  await page.clock.install();
  await requestCode(page, email);
  const { link } = await latestMail(email);
  await redeemElsewhere(link);
  await page.goto(link);
  await expect(codeField(page)).toBeVisible();
  await expect(alert(page)).toHaveText(WRONG_CODE);
}

/** „Code schicken“ gelingt: „Code eingeben“ steht da, ohne Meldung. */
async function sendsWithoutMessage(page: Page) {
  await sendButton(page).click();
  await expect(codeField(page)).toBeVisible();
  await expect(alert(page)).toHaveCount(0);
}

test.describe('alter Link, danach ein neuer Code (#106)', () => {
  const otherEmail = (page: Page) => page.getByRole('button', { name: 'Andere Mail-Adresse' });

  test('S1, G5 neuer Code angefordert: keine alte Meldung; ein falscher Code wird gemeldet, der neue gilt', async ({ page }) => {
    const email = uniqueEmail('anna');
    await openUsedLink(page, email);
    await emailField(page).fill(email);
    await sendsWithoutMessage(page);
    const { code } = await latestMail(email, 2);
    await enterCode(page, code === '123456' ? '654321' : '123456');
    await expect(alert(page)).toHaveText(WRONG_CODE);
    await enterCode(page, code);
    await expect(signedIn(page)).toBeVisible();
  });

  test('S2, S3 „Neuen Code schicken“: die Meldung ist weg, auch nach „Andere Mail-Adresse“', async ({ page }) => {
    const email = uniqueEmail('ben');
    await openUsedLinkWhilePending(page, email);
    await aMinuteLater(page);
    await resend(page).click();
    await latestMail(email, 2);
    await expect(alert(page)).toHaveCount(0);
    await otherEmail(page).click();
    await expect(emailField(page)).toBeVisible();
    await expect(alert(page)).toHaveCount(0);
  });

  test('V1 solange kein Code unterwegs ist, bleibt die Meldung stehen', async ({ page }) => {
    await page.clock.install();
    await openUsedLink(page, uniqueEmail('anna'));
    await emailField(page).fill('anna@example.org');
    await page.clock.fastForward(120_000);
    await expect(alert(page)).toHaveText(WRONG_CODE);
  });

  test('G1 erst ohne Netz, dann mit: „Keine Verbindung“, danach „Code eingeben“ ohne Meldung', async ({ page }) => {
    const email = uniqueEmail('carla');
    await openUsedLink(page, email);
    await page.route(address('otp'), (route) => route.abort('connectionreset'));
    await emailField(page).fill(email);
    await sendButton(page).click();
    await expect(alert(page)).toHaveText(OFFLINE);
    await expect(emailField(page)).toBeVisible();
    await page.unrouteAll();
    await sendsWithoutMessage(page);
  });

  test('G2 der Code ging schon beim vorigen Tippen hinaus: „Code eingeben“ ohne die alte Meldung', async ({ page }) => {
    const email = uniqueEmail('carla');
    await openUsedLink(page, email);
    await loseAnswer(page, 'otp');
    await emailField(page).fill(email);
    await sendButton(page).click();
    await expect(alert(page)).toHaveText(OFFLINE);
    await page.unrouteAll();
    await refuse(page, 'otp', minuteLimit(43));
    await sendsWithoutMessage(page);
  });

  test('G2 ebenso bei „Neuen Code schicken“: danach „Andere Mail-Adresse“ ohne die alte Meldung', async ({ page }) => {
    await openUsedLinkWhilePending(page, uniqueEmail('ben'));
    await aMinuteLater(page);
    await refuse(page, 'otp', minuteLimit(43));
    await resend(page).click();
    await expect(alert(page)).toHaveText(TOO_SOON);
    await otherEmail(page).click();
    await expect(emailField(page)).toBeVisible();
    await expect(alert(page)).toHaveCount(0);
  });

  test('G3 „Andere Mail-Adresse“ ohne neuen Code: die Meldung steht auch auf der Mail-Seite', async ({ page }) => {
    await openUsedLinkWhilePending(page, uniqueEmail('ben'));
    await otherEmail(page).click();
    await expect(emailField(page)).toBeVisible();
    await expect(alert(page)).toHaveText(WRONG_CODE);
  });

  for (const [reason, message, block] of [
    ['ohne Netz', OFFLINE, (page: Page) => page.route(address('verify'), (route) => route.abort('connectionreset'))],
    ['bei Andrang', CROWDED, (page: Page) => refuse(page, 'verify', IP_LIMIT)],
  ] as const) {
    test(`G4 der Link ließ sich ${reason} nicht prüfen: Auch diese Meldung ist nach „Code schicken“ weg`, async ({ page }) => {
      const email = uniqueEmail('dora');
      const link = await linkFromOtherDevice(email);
      await block(page);
      await page.goto(link);
      await expect(alert(page)).toHaveText(message);
      await page.unrouteAll();
      await new Promise((resolve) => setTimeout(resolve, 1100));
      await emailField(page).fill(email);
      await sendsWithoutMessage(page);
    });
  }
});
