// Ein nachgestelltes iPhone für Rauchtests zu Mitteilungen (Issues #117 und #118): Zustimmung und Zustelladresse kann der
// Testbrowser nicht selbst.
import { expect, type Page } from '@playwright/test';
import pg from 'pg';
import { latestMail, localSupabase } from './local-supabase';
import { fakePhone } from './push';

type Phone = { standalone?: boolean; answer?: NotificationPermission };

/** Stellt ein iPhone nach, das auf die Frage mit `answer` antwortet; der Zustand übersteht das Neuladen. */
export async function useIphone(page: Page, { standalone = true, answer = 'granted' }: Phone = {}) {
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

/** Was sich das nachgestellte iPhone gemerkt hat: `asked`, `permission`, `subscribed` oder `key`. */
export const stored = (page: Page, name: string) => page.evaluate((key) => localStorage.getItem(`iphone.${key}`), name);

/** Wem die Zustelladresse in der Datenbank gehört. */
export async function ownersOf(endpoint: string): Promise<string[]> {
  const db = new pg.Client({ connectionString: localSupabase().DB_URL });
  await db.connect();
  try {
    return (await db.query<{ user_id: string }>('select user_id from public.push_devices where endpoint = $1', [endpoint])).rows.map((row) => row.user_id);
  } finally {
    await db.end();
  }
}

/** Meldet sich auf der offenen Seite mit einem Code an. */
export async function signIn(page: Page, email: string, name: string) {
  await page.getByLabel('Deine Mail-Adresse').fill(email);
  await page.getByRole('button', { name: 'Code schicken' }).click();
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(email)).code);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await expect(page.getByRole('heading', { name: `Hallo ${name}`, exact: true })).toBeVisible();
}
