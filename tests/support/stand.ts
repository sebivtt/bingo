// Ein Spiel offen auf dem Handy, während sich anderswo etwas ändert (Issues #173, #177, #185 und #188). Das andere Gerät
// ist eine zweite Anmeldung an der Datenbank-Schnittstelle. Alle Namen, Adressen und Aufgaben sind erfunden.
import { expect, test as base, type Page } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  addPlayer,
  addTasks,
  adminClient,
  createAccount,
  createGameFor,
  fullBoard,
  latestMail,
  signedInClient,
  startGame,
  uniqueEmail,
  type TaskRow,
} from './local-supabase';

export const OFFLINE = 'Keine Verbindung. Versuch es gleich noch einmal.';

/** Ohne Service Worker, weil Playwright Anfragen einer von ihm gesteuerten Seite nicht zuverlässig abfängt. */
export const test = base.extend({ serviceWorkers: 'block' });

type Name = 'Tom' | 'Ben' | 'Carla';
/** Eine Person und ihr zweites Gerät. */
type Person = { id: string; email: string; ipad: SupabaseClient };
export type OpenGame = { gameId: string; people: Record<Name, Person> };

type Options = {
  me?: Name;
  players?: Name[];
  size?: number;
  tasks?: TaskRow[];
  started?: boolean;
  /** `false`: bei „Meine Spiele“ stehen bleiben. */
  open?: boolean;
};

const DEFAULTS: Required<Omit<Options, 'tasks'>> = { me: 'Tom', players: ['Ben'], size: 3, started: false, open: true };

export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
export const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true });
export const gameEntry = (page: Page) => page.getByRole('button', { name: /^Skiurlaub 2027/ });
export const cell = (page: Page, number: number) => page.getByRole('button', { name: new RegExp(`^Feld ${number}:`) });
/** Alle Felder, auch hinter einem offenen Fenster. */
export const cells = (page: Page) => page.locator('[data-cell]');
export const dialog = (page: Page) => page.getByRole('dialog');
export const taskText = (page: Page) => dialog(page).getByLabel('Aufgabe', { exact: true });
export const alert = (page: Page) => page.getByRole('alert').filter({ visible: true });
/** Den Reiter gibt es erst im laufenden Spiel. */
export const runningGame = (page: Page) => page.getByRole('tab', { name: 'Brett' });
export const playerList = (page: Page, name: 'Mitspieler' | 'Entfernt' = 'Mitspieler') => page.getByRole('list', { name, exact: true });

/**
 * Toms Spiel (3×3, volles Brett, in Vorbereitung, jeder dieselbe Anordnung), wenn nicht anders angegeben; in der App ist
 * `me` angemeldet und hat es offen.
 */
export async function openGame(page: Page, options: Options = {}): Promise<OpenGame> {
  const { me, players, size, started, open, tasks } = { ...DEFAULTS, ...options };
  const people = {} as OpenGame['people'];
  for (const name of ['Tom', 'Ben', 'Carla'] as const) {
    const email = uniqueEmail(name.toLowerCase());
    people[name] = { id: await createAccount(email, name), email, ipad: undefined as unknown as SupabaseClient };
  }
  const gameId = await createGameFor(people.Tom.id, { size, shuffle_per_player: false });
  await addTasks(gameId, tasks ?? fullBoard(size, { keyword: false }));
  for (const name of players) await addPlayer(gameId, people[name].id);
  if (started) await startGame(gameId);
  await page.goto('/');
  await page.getByLabel('Deine Mail-Adresse').fill(people[me].email);
  await page.getByRole('button', { name: 'Code schicken' }).click();
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(people[me].email)).code);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await expect(gameEntry(page)).toBeVisible();
  // Erst nach dem Anmelden in der App: Ein zweiter Code machte den ersten ungültig.
  for (const person of Object.values(people)) person.ipad = await signedInClient(person.email);
  if (open) {
    await gameEntry(page).click();
    await expect(heading(page, 'Skiurlaub 2027')).toBeVisible();
  }
  return { gameId, people };
}

/** Wechselt kurz die App und kehrt zurück. */
export const returnToApp = (page: Page) => page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')));

/** Wirft, wenn ein Eingriff auf dem anderen Gerät scheitert; sonst prüfte der Test unbemerkt nichts. */
export async function must(action: PromiseLike<{ error: unknown }>): Promise<void> {
  const { error } = await action;
  if (error) throw error;
}

/** Die Kennung einer Aufgabe. */
export async function taskId(gameId: string, text: string): Promise<string> {
  const { data, error } = await adminClient().from('tasks').select('id').eq('game_id', gameId).eq('text', text).single();
  if (error) throw error;
  return (data as { id: string }).id;
}

/** Was auf einem Feld gespeichert ist; `null`, wenn es leer ist. */
export async function storedTask(gameId: string, row: number, column: number): Promise<string | null> {
  const { data, error } = await adminClient()
    .from('tasks')
    .select('text')
    .match({ game_id: gameId, row_index: row, column_index: column })
    .maybeSingle();
  if (error) throw error;
  return (data as { text: string } | null)?.text ?? null;
}

/** Ob die App diese Anfrage stellt, um etwas zu lesen. */
const isRead = (method: string, url: string) =>
  method === 'GET' || /\/rpc\/(list_players|leaderboard|open_requests|board_confirmations|game_feed|evidence_deadlines|my_notifications)/.test(url);

/**
 * Hält ab jetzt jede Antwort auf passende Lese-Anfragen fest; gelesen ist sie da schon, sie zeigt also den Stand von jetzt.
 * `read` wartet, bis etwas gelesen ist; `letLaterPass` lässt spätere Anfragen durch; `release` gibt das Festgehaltene frei
 * und wartet, bis die Seite es verarbeitet hat.
 */
export async function holdReads(page: Page, pattern: RegExp) {
  let holding = true;
  let free = () => {};
  const freed = new Promise<void>((resolve) => (free = resolve));
  let count = 0;
  const held: Promise<void>[] = [];
  await page.route(pattern, async (route) => {
    const request = route.request();
    if (!holding || !isRead(request.method(), request.url())) return route.fallback();
    const done = (async () => {
      const response = await route.fetch();
      count += 1;
      await freed;
      await route.fulfill({ response });
    })();
    held.push(done);
    await done;
  });
  return {
    read: () => expect.poll(() => count).toBeGreaterThan(0),
    letLaterPass: () => {
      holding = false;
    },
    release: async () => {
      holding = false;
      free();
      await Promise.all(held);
      await page.waitForTimeout(500);
    },
  };
}

/** Hält die Antwort auf passende Änderungen fest. `fail` bricht sie ab, `succeed` liefert sie; gespeichert ist sie erst dann. */
export async function holdChange(page: Page, pattern: RegExp) {
  let decide: (how: 'fail' | 'succeed') => void = () => {};
  const decided = new Promise<'fail' | 'succeed'>((resolve) => (decide = resolve));
  let asked = false;
  let first = true;
  await page.route(pattern, async (route) => {
    const request = route.request();
    if (!first || isRead(request.method(), request.url())) return route.fallback();
    first = false;
    asked = true;
    if ((await decided) === 'fail') return route.abort('connectionfailed');
    return route.fulfill({ response: await route.fetch() });
  });
  return {
    asked: () => expect.poll(() => asked).toBe(true),
    fail: () => decide('fail'),
    succeed: () => decide('succeed'),
  };
}
