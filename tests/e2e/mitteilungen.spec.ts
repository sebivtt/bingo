// Mitteilungen aufs Handy einschalten (Issue #117, Szenarien S81, V59, G56, G57, G62, G63, G66, G67), in iPhone-Größe gegen die
// lokale Supabase. Zustimmung und Zustelladresse des iPhones sind nachgestellt: Der Testbrowser kann beides nicht. Tom, Anna,
// Ben und alle Adressen sind erfunden.
import { devices, expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { addPlayer, adminClient, createAccount, createGameFor, latestMail, localSupabase, uniqueEmail } from '../support/local-supabase';
import { PUBLIC_KEY } from '../support/notification-key';
import { fakePhone } from '../support/push';

const NOT_INSTALLED = 'Mitteilungen gibt es nur, wenn die App auf dem Home-Bildschirm liegt.';
const DENIED = 'Mitteilungen sind ausgeschaltet. Du kannst sie in den iPhone-Einstellungen unter Mitteilungen → Pisten-Bingo einschalten.';
const ON = 'Auf diesem Gerät eingeschaltet.';

const section = (page: Page) => page.getByRole('region', { name: 'Meine Mitteilungen' });
const turnOn = (page: Page) => section(page).getByRole('button', { name: 'Mitteilungen einschalten' });
const startSwitch = (page: Page) => section(page).getByRole('switch', { name: 'Spielstart' });

type Phone = { standalone?: boolean; answer?: NotificationPermission };

/** Stellt ein iPhone nach, das auf die Frage mit `answer` antwortet; der Zustand übersteht das Neuladen. */
async function useIphone(page: Page, { standalone = true, answer = 'granted' }: Phone = {}) {
  const phone = fakePhone();
  const { device_endpoint: endpoint, device_key: p256dh, device_secret: auth } = phone.keys;
  await page.addInitScript(
    ({ standalone, answer, endpoint, keys }) => {
      const get = (name: string) => localStorage.getItem(`iphone.${name}`);
      const set = (name: string, value: string) => localStorage.setItem(`iphone.${name}`, value);
      const subscription = {
        endpoint,
        toJSON: () => ({ endpoint, keys }),
        get options() {
          return { applicationServerKey: Uint8Array.from(atob(get('key') ?? ''), (character) => character.charCodeAt(0)).buffer };
        },
        unsubscribe: async () => {
          localStorage.removeItem('iphone.subscribed');
          return true;
        },
      };
      const pushManager = {
        getSubscription: async () => (get('subscribed') ? subscription : null),
        subscribe: async (options: { userVisibleOnly: boolean; applicationServerKey: Uint8Array }) => {
          if (get('permission') !== 'granted' || !options.userVisibleOnly) throw new DOMException('', 'NotAllowedError');
          set('key', btoa(String.fromCharCode(...options.applicationServerKey)));
          set('subscribed', 'yes');
          return subscription;
        },
      };
      class FakeNotification {
        static get permission() {
          return get('permission') ?? 'default';
        }
        static async requestPermission() {
          // Wer schon geantwortet hat, wird nicht noch einmal gefragt.
          if (get('permission')) return get('permission');
          set('asked', String(Number(get('asked')) + 1));
          set('permission', answer);
          return answer;
        }
      }
      Object.defineProperty(navigator, 'standalone', { value: standalone });
      Object.defineProperty(window, 'Notification', { value: FakeNotification });
      Object.defineProperty(window, 'PushManager', { value: class {} });
      Object.defineProperty(ServiceWorkerRegistration.prototype, 'pushManager', { get: () => pushManager });
    },
    { standalone, answer, endpoint, keys: { p256dh, auth } },
  );
  return phone;
}

const stored = (page: Page, name: string) => page.evaluate((key) => localStorage.getItem(`iphone.${key}`), name);

/** Wem die Zustelladresse in der Datenbank gehört. */
async function ownersOf(endpoint: string): Promise<string[]> {
  const db = new pg.Client({ connectionString: localSupabase().DB_URL });
  await db.connect();
  try {
    return (await db.query<{ user_id: string }>('select user_id from public.push_devices where endpoint = $1', [endpoint])).rows.map((row) => row.user_id);
  } finally {
    await db.end();
  }
}

/** Wie `signIn`, aber über den Link aus der Mail, während noch jemand anderes angemeldet ist. */
async function openMailLink(page: Page, email: string, name: string) {
  const { data } = await adminClient().auth.admin.generateLink({ type: 'magiclink', email });
  await page.goto(`/?token_hash=${data.properties!.hashed_token}`);
  await expect(page.getByRole('heading', { name: `Hallo ${name}`, exact: true })).toBeVisible();
}

async function signIn(page: Page, email: string, name: string) {
  await page.getByLabel('Deine Mail-Adresse').fill(email);
  await page.getByRole('button', { name: 'Code schicken' }).click();
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(email)).code);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await expect(page.getByRole('heading', { name: `Hallo ${name}`, exact: true })).toBeVisible();
}

const openGame = (page: Page) => page.getByRole('button', { name: /^Skiurlaub 2027/ }).click();

/** Toms Spiel mit Anna und Ben; in der App ist Anna angemeldet und hat das Spiel offen. */
async function annaInGame(page: Page) {
  const [tomEmail, email, benEmail] = [uniqueEmail('tom'), uniqueEmail('anna'), uniqueEmail('ben')];
  const [tom, anna, ben] = [await createAccount(tomEmail, 'Tom'), await createAccount(email, 'Anna'), await createAccount(benEmail, 'Ben')];
  const gameId = await createGameFor(tom, { title: 'Skiurlaub 2027' });
  for (const id of [anna, ben]) await addPlayer(gameId, id);
  await page.goto('/');
  await signIn(page, email, 'Anna');
  await openGame(page);
  await expect(section(page)).toBeVisible();
  return { gameId, tom, anna, ben, benEmail };
}

test('S81 „Mitteilungen einschalten“ fragt das iPhone, trägt das Gerät ein und bleibt nach dem Neuladen an', async ({ page }) => {
  const phone = await useIphone(page);
  const { anna } = await annaInGame(page);
  await expect(section(page).getByText('Gilt nur für dich.')).toBeVisible();
  expect(await stored(page, 'asked')).toBeNull();
  await turnOn(page).click();
  await expect(section(page).getByText(ON)).toBeVisible();
  await expect(turnOn(page)).toHaveCount(0);
  expect(await ownersOf(phone.endpoint)).toEqual([anna]);
  expect(Buffer.from((await stored(page, 'key'))!, 'base64').toString('base64url')).toBe(PUBLIC_KEY);
  await page.reload();
  await openGame(page);
  await expect(section(page).getByText(ON)).toBeVisible();
  expect(await stored(page, 'asked')).toBe('1');
});

test('Schalter „Spielstart“ ist an, gilt nur für mich und bleibt nach dem Neuladen aus', async ({ page }) => {
  await useIphone(page);
  await annaInGame(page);
  await expect(startSwitch(page)).toBeChecked();
  await startSwitch(page).click();
  await expect(startSwitch(page)).not.toBeChecked();
  await expect(startSwitch(page)).toBeEnabled();
  await page.reload();
  await openGame(page);
  await expect(startSwitch(page)).not.toBeChecked();
});

test('G56 in Safari steht statt des Knopfs, dass die App auf den Home-Bildschirm muss', async ({ page }) => {
  await useIphone(page, { standalone: false });
  await annaInGame(page);
  await expect(section(page).getByText(NOT_INSTALLED)).toBeVisible();
  await expect(turnOn(page)).toHaveCount(0);
});

test('G57 nach dem Ablehnen steht der Weg in die iPhone-Einstellungen da; danach eingeschaltet, kommt der Knopf zurück', async ({ page }) => {
  const phone = await useIphone(page, { answer: 'denied' });
  await annaInGame(page);
  await turnOn(page).click();
  await expect(section(page).getByText(DENIED)).toBeVisible();
  await expect(turnOn(page)).toHaveCount(0);
  expect(await ownersOf(phone.endpoint)).toEqual([]);
  await page.evaluate(() => {
    localStorage.setItem('iphone.permission', 'granted');
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await turnOn(page).click();
  await expect(section(page).getByText(ON)).toBeVisible();
});

test('V59, G63 Abmelden löscht die Zustelladresse; wer sich danach anmeldet, schaltet selbst ein', async ({ page }) => {
  const phone = await useIphone(page);
  const { benEmail, ben } = await annaInGame(page);
  await turnOn(page).click();
  await expect(section(page).getByText(ON)).toBeVisible();
  await page.getByRole('button', { name: 'Zurück' }).click();
  await page.getByRole('button', { name: 'Abmelden' }).click();
  await expect.poll(() => ownersOf(phone.endpoint)).toEqual([]);
  await expect.poll(() => stored(page, 'subscribed')).toBeNull();
  await signIn(page, benEmail, 'Ben');
  await openGame(page);
  await expect(turnOn(page)).toBeVisible();
  expect(await ownersOf(phone.endpoint)).toEqual([]);
  await turnOn(page).click();
  await expect(section(page).getByText(ON)).toBeVisible();
  expect(await ownersOf(phone.endpoint)).toEqual([ben]);
});

test('G62 beim Abmelden ohne Netz löst das iPhone seine Zustelladresse selbst auf', async ({ page, context }) => {
  await useIphone(page);
  await annaInGame(page);
  await turnOn(page).click();
  await expect(section(page).getByText(ON)).toBeVisible();
  await page.getByRole('button', { name: 'Zurück' }).click();
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Abmelden' }).click();
  await expect(page.getByLabel('Deine Mail-Adresse')).toBeVisible();
  await expect.poll(() => stored(page, 'subscribed')).toBeNull();
});

test('ohne Netz bleibt es beim Knopf und beim alten Schalter, mit Meldung', async ({ page, context }) => {
  await useIphone(page);
  await annaInGame(page);
  await context.setOffline(true);
  await turnOn(page).click();
  await expect(section(page).getByRole('alert')).toHaveText('Keine Verbindung. Versuch es gleich noch einmal.');
  await expect(turnOn(page)).toBeVisible();
  await startSwitch(page).click();
  await expect(startSwitch(page)).toBeChecked();
  await context.setOffline(false);
  await turnOn(page).click();
  await expect(section(page).getByText(ON)).toBeVisible();
  await expect(section(page).getByRole('alert')).toHaveCount(0);
});

test('S74 ein Tipp auf die Mitteilung wechselt in der offenen App zum Spiel', async ({ page }) => {
  await useIphone(page);
  const { gameId } = await annaInGame(page);
  await page.getByRole('button', { name: 'Zurück' }).click();
  await expect(page.getByRole('heading', { name: 'Hallo Anna' })).toBeVisible();
  // So meldet es der Service Worker (public/sw.js); dass er das tut, prüft tests/unit/mitteilungen-regeln.test.ts.
  await page.evaluate((path) => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { open: path } })), `/spiel/${gameId}`);
  await expect(page.getByRole('heading', { name: 'Skiurlaub 2027', exact: true })).toBeVisible();
});

test('S74 eine echte Mitteilung zeigt der Service Worker mit Titel und Satz @chromium', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'Nur Chromium kann eine Mitteilung im Test zustellen.');
  await context.grantPermissions(['notifications']);
  await page.goto('/');
  const session = await context.newCDPSession(page);
  const registered = new Promise<string>((resolve) => {
    session.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => registrations[0] && resolve(registrations[0].registrationId));
  });
  await session.send('ServiceWorker.enable');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  const data = JSON.stringify({ title: 'Skiurlaub 2027', body: 'Tom hat ‚Skiurlaub 2027‘ gestartet. Los geht’s!', path: '/' });
  // Der kleine Testbrowser auf GitHub zeigt nie Mitteilungen an; deshalb zählt, was der Service Worker anzeigen will.
  const worker = context.serviceWorkers()[0]!;
  await worker.evaluate(() => {
    const scope = globalThis as unknown as { shown?: string[]; registration: ServiceWorkerRegistration };
    scope.registration.showNotification = async (title, options) => void (scope.shown = [title, options?.body ?? '']);
  });
  await session.send('ServiceWorker.deliverPushMessage', { origin: new URL(page.url()).origin, registrationId: await registered, data });
  await expect.poll(() => worker.evaluate(() => (globalThis as unknown as { shown?: string[] }).shown)).toEqual(['Skiurlaub 2027', 'Tom hat ‚Skiurlaub 2027‘ gestartet. Los geht’s!']);
});

test('Kontowechsel ohne Abmelden: Annas Zustelladresse gilt auf diesem iPhone nicht mehr (Prüfung, Befund G1)', async ({ page }) => {
  await useIphone(page);
  const { benEmail } = await annaInGame(page);
  await turnOn(page).click();
  await expect(section(page).getByText(ON)).toBeVisible();
  await openMailLink(page, benEmail, 'Ben');
  await expect.poll(() => stored(page, 'subscribed')).toBeNull();
  await openGame(page);
  await expect(turnOn(page)).toBeVisible();
});

test.describe('ohne Service Worker, damit der Test Antworten austauschen kann', () => {
  test.use({ serviceWorkers: 'block' });

  test('G66 solange kein Schlüssel hinterlegt ist, fehlt der Abschnitt ganz', async ({ page }) => {
    await page.route('**/rpc/my_notifications', (route) => route.fulfill({ json: [{ public_key: null, on_start: true }] }));
    const email = uniqueEmail('tom');
    await createGameFor(await createAccount(email, 'Tom'), { title: 'Skiurlaub 2027' });
    await page.goto('/');
    await signIn(page, email, 'Tom');
    await openGame(page);
    await expect(page.getByText('Einstellungen', { exact: true })).toBeVisible();
    await expect(section(page)).toHaveCount(0);
  });

  test('M3 scheitert nur die Abfrage zu den Mitteilungen, öffnet sich das Spiel trotzdem (Prüfung, Befund M3)', async ({ page }) => {
    await page.route('**/rpc/my_notifications', (route) => route.fulfill({ status: 500, json: { code: 'XX000', message: 'gestört' } }));
    const email = uniqueEmail('tom');
    await createGameFor(await createAccount(email, 'Tom'), { title: 'Skiurlaub 2027' });
    await page.goto('/');
    await signIn(page, email, 'Tom');
    await openGame(page);
    await expect(page.getByTestId('brett')).toBeVisible();
    await expect(section(page)).toHaveCount(0);
  });

  /** Ohne Service Worker gäbe es keine Zustelladresse; hier steht deshalb ein leerer dafür. */
  const pretendWorker = (page: Page) =>
    page.addInitScript(() => {
      const registration = Object.create(ServiceWorkerRegistration.prototype) as ServiceWorkerRegistration;
      Object.defineProperty(navigator.serviceWorker, 'getRegistration', { value: async () => registration });
      Object.defineProperty(navigator.serviceWorker, 'ready', { value: Promise.resolve(registration) });
    });

  test('M1 kam das Einschalten an, die Antwort aber nicht, bleibt auf dem iPhone nichts zurück (Prüfung, Befund M1)', async ({ page }) => {
    await useIphone(page);
    await pretendWorker(page);
    await annaInGame(page);
    await page.route('**/rpc/register_device', async (route) => {
      await route.fetch();
      await route.abort('connectionreset');
    });
    await turnOn(page).click();
    await expect(section(page).getByRole('alert')).toBeVisible();
    await expect(turnOn(page)).toBeVisible();
    await expect.poll(() => stored(page, 'subscribed')).toBeNull();
  });

  test('M1 auch ein Rest, von dem die App nichts mehr weiß, ist nach dem Abmelden weg (Prüfung, Befund M1)', async ({ page }) => {
    await useIphone(page);
    await pretendWorker(page);
    await annaInGame(page);
    await page.evaluate(() => localStorage.setItem('iphone.subscribed', 'yes'));
    await page.getByRole('button', { name: 'Zurück' }).click();
    await page.getByRole('button', { name: 'Abmelden' }).click();
    await expect.poll(() => stored(page, 'subscribed')).toBeNull();
  });

  test('M2 nach einem neuen Schlüssel steht der Knopf wieder da, statt fälschlich „eingeschaltet“ (Prüfung, Befund M2)', async ({ page }) => {
    await useIphone(page);
    await pretendWorker(page);
    await annaInGame(page);
    await turnOn(page).click();
    await expect(section(page).getByText(ON)).toBeVisible();
    const newKey = fakePhone().keys.device_key;
    await page.route('**/rpc/my_notifications', (route) => route.fulfill({ json: [{ public_key: newKey, on_start: true }] }));
    await page.reload();
    await openGame(page);
    await turnOn(page).click();
    await expect(section(page).getByText(ON)).toBeVisible();
    expect(Buffer.from((await stored(page, 'key'))!, 'base64').toString('base64url')).toBe(newKey);
  });
});

test('außerhalb des Home-Bildschirms fragt die App nie nach einer Zustelladresse, auch wenn der Browser dabei hängen bliebe', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'PushManager', { value: class {} });
    Object.defineProperty(window, 'Notification', { value: class {} });
    navigator.serviceWorker.getRegistration = async () => {
      localStorage.setItem('gefragt', 'yes');
      return undefined;
    };
  });
  await page.goto('/');
  await expect(page.getByLabel('Deine Mail-Adresse')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('gefragt'))).toBeNull();
});

test.describe('Android', () => {
  test.use({ userAgent: devices['Pixel 7'].userAgent });

  test('G67 sagt, dass es Mitteilungen nur auf iPhone und iPad gibt', async ({ page }) => {
    await annaInGame(page);
    await expect(section(page).getByText('Mitteilungen gibt es nur auf dem iPhone und iPad.')).toBeVisible();
    await expect(turnOn(page)).toHaveCount(0);
  });
});
