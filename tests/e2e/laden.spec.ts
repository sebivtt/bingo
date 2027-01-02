// Beim Laden und nach Fehlern ist immer zu sehen, ob die App etwas tut und was man tun kann (Issue #83, Szenarien
// S197–S199, V116, G213–G215, G218), in iPhone-Größe gegen die lokale Supabase. Tom, Ben und alle Adressen sind erfunden.
// Die 15 Sekunden vergehen mit der nachgestellten Uhr des Browsers.
import { expect, type Locator, type Page } from '@playwright/test';
import { adminClient, startGame } from '../support/local-supabase';
import { withoutSavedState } from '../support/saved-state';
import { OFFLINE, alert, button, cell, gameEntry, heading, must, openGame, returnToApp, taskId, test, type OpenGame } from '../support/stand';
import { closeSettings, openSettings } from '../support/settings';
import { openTab } from '../support/tabs';

const LOADING = 'Lädt …';
const PREPARING = 'Tom bereitet das Brett noch vor.';
const retry = (page: Page) => button(page, 'Nochmal versuchen');
const loading = (page: Page) => page.getByText(LOADING, { exact: true }).filter({ visible: true });

/** Wie die Antworten auf passende Anfragen ab jetzt ankommen: gar nicht (`wait`), als Fehler oder normal. */
type Mode = 'wait' | 'fail' | 'pass';

/** Steuert die Antworten auf passende Anfragen; gelesen wird beim Anfragen, eine späte Antwort zeigt also den Stand von damals. */
async function control(page: Page, pattern: RegExp, first: Mode) {
  let mode = first;
  let asked = 0;
  const waiting: { fail: () => void; answer: () => void }[] = [];
  await page.route(pattern, async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fallback();
    asked += 1;
    const failed = { status: 500, json: { code: 'XX000', message: 'gestört' } };
    if (mode === 'fail') return route.fulfill(failed);
    const response = await route.fetch();
    if (mode === 'pass') return route.fulfill({ response });
    const how = await new Promise<'fail' | 'answer'>((resolve) =>
      waiting.push({ fail: () => resolve('fail'), answer: () => resolve('answer') }),
    );
    return route.fulfill(how === 'fail' ? failed : { response });
  });
  return {
    set: (next: Mode) => {
      mode = next;
    },
    asked: () => asked,
    /** Wartet, bis so viele Anfragen festgehalten sind. */
    held: (count: number) => expect.poll(() => waiting.length).toBeGreaterThanOrEqual(count),
    answer: (index: number) => waiting[index]!.answer(),
    fail: (index: number) => waiting[index]!.fail(),
  };
}

type Place = {
  name: string;
  /** Die Anfrage, an der die Seite hängt. */
  part: RegExp | ((game: OpenGame) => RegExp);
  started?: boolean;
  /** Öffnet die Seite; davor ist Ben auf „Meine Spiele“. */
  open: (page: Page, game: OpenGame) => Promise<void>;
  /** Was dasteht, sobald geladen ist. */
  ready: (page: Page) => Locator;
};

async function inviteCode(gameId: string): Promise<string> {
  const { data, error } = await adminClient().from('game_invites').select('code').eq('game_id', gameId).single();
  if (error) throw error;
  return (data as { code: string }).code;
}

const PLACES: Place[] = [
  {
    name: '„Meine Spiele“',
    part: /\/rest\/v1\/games\?select=id%2C(?!.*id=eq)/,
    open: async (page) => void (await page.reload()),
    ready: gameEntry,
  },
  {
    name: 'ein Spiel',
    part: /\/rpc\/list_players/,
    open: (page) => gameEntry(page).click(),
    ready: (page) => page.getByText(PREPARING),
  },
  {
    name: '„Brett von Tom“',
    // Nur Toms Brett: Beim Antippen von „Rangliste“ lädt auch das eigene neu.
    part: ({ people }) => new RegExp(`/rest/v1/board_cells\\?.*user_id=eq\\.${people.Tom.id}`),
    started: true,
    open: async (page) => {
      await openTab(page, 'Rangliste');
      await button(page, 'Tom').click();
    },
    ready: (page) => page.getByText('0 von 9 erledigt').filter({ visible: true }),
  },
  {
    name: 'die Einladung',
    part: /\/rpc\/invite_preview/,
    open: async (page, { gameId, people }) => {
      await must(adminClient().from('players').delete().match({ game_id: gameId, user_id: people.Ben.id }));
      await page.goto(`/einladung/${await inviteCode(gameId)}`);
    },
    ready: (page) => button(page, 'Beitreten'),
  },
  {
    name: 'der eigene Name gleich nach dem Öffnen',
    part: /\/rest\/v1\/profiles\?select=display_name/,
    open: async (page) => void (await page.reload()),
    ready: (page) => heading(page, 'Hallo Ben'),
  },
];

const partOf = ({ part }: Place, game: OpenGame) => (part instanceof RegExp ? part : part(game));

/** Ben ist angemeldet, auf dem Handy liegt kein Stand, und die Uhr lässt sich vorstellen. */
async function start(page: Page, { started = false }: Partial<Place> = {}): Promise<OpenGame> {
  await page.clock.install();
  const game = await openGame(page, { me: 'Ben', players: ['Ben'], started, open: started });
  // „Meine Spiele“ speichert im Hintergrund alle Spiele; danach stammt jede Anfrage von der Seite, um die es geht.
  await page.waitForTimeout(1500);
  await withoutSavedState(page);
  return game;
}

/** „Lädt …“ steht in einem Bereich, den VoiceOver vorliest: nicht in einem Teil, der noch als beschäftigt gilt. */
async function expectSpoken(page: Page) {
  const spoken = await loading(page).evaluate((element) => ({
    live: element.closest('[aria-live="polite"], [role="status"]') !== null,
    busy: element.closest('[aria-busy]') !== null,
  }));
  expect(spoken).toEqual({ live: true, busy: false });
}

/** Zwei Tipps so schnell hintereinander, dass die Seite dazwischen nicht neu zeichnet. */
const doubleTap = (target: Locator) =>
  target.evaluate((element: HTMLElement) => {
    element.click();
    element.click();
  });

for (const place of PLACES) {
  test.describe(place.name, () => {
    test('S197, S198 nach 1 Sekunde „Lädt …“, nach 15 die Meldung mit Knopf; eine späte Antwort erscheint von selbst', async ({ page }) => {
      const game = await start(page, place);
      const net = await control(page, partOf(place, game), 'wait');
      await place.open(page, game);
      await net.held(1);
      await expect(loading(page)).toBeVisible();
      await expectSpoken(page);
      await expect(alert(page)).toHaveCount(0);
      await expect(retry(page)).toHaveCount(0);

      await page.clock.fastForward(15_000);
      await expect(alert(page)).toHaveText(OFFLINE);
      await expect(retry(page)).toBeEnabled();
      await expect(loading(page)).toHaveCount(0);

      net.set('pass');
      net.answer(0);
      await expect(place.ready(page)).toBeVisible();
      await expect(alert(page)).toHaveCount(0);
      await expect(retry(page)).toHaveCount(0);
    });

    test('S199, V116 „Nochmal versuchen“: sofort „Lädt …“, ein Doppeltipp lädt nur einmal; scheitert es wieder, kommt die Meldung neu', async ({
      page,
    }) => {
      const game = await start(page, place);
      const net = await control(page, partOf(place, game), 'fail');
      await place.open(page, game);
      await expect(alert(page)).toContainText('XX000');
      await alert(page).evaluate((element) => element.setAttribute('data-first', ''));
      const before = net.asked();
      net.set('wait');
      await doubleTap(retry(page));
      await expect(loading(page)).toBeVisible({ timeout: 700 });
      await expectSpoken(page);
      await expect(alert(page)).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Nochmal versuchen', disabled: false })).toHaveCount(0);
      await page.waitForTimeout(300);
      expect(net.asked()).toBe(before + 1);

      net.fail(0);
      await expect(alert(page)).toContainText('XX000');
      // Nur ein neues Element liest VoiceOver noch einmal vor.
      await expect(page.locator('[data-first]')).toHaveCount(0);
      await expect(loading(page)).toHaveCount(0);
      net.set('pass');
      await retry(page).click();
      await expect(place.ready(page)).toBeVisible();
      await expect(alert(page)).toHaveCount(0);
    });

    test('der erste Versuch kommt noch an, während der zweite läuft: Er erscheint; scheitert er, kommt keine Meldung', async ({ page }) => {
      const game = await start(page, place);
      const net = await control(page, partOf(place, game), 'wait');
      await place.open(page, game);
      await net.held(1);
      await page.clock.fastForward(15_000);
      await retry(page).click();
      await net.held(2);
      await page.clock.fastForward(15_000);
      await retry(page).click();
      await net.held(3);
      net.fail(0);
      await page.waitForTimeout(700);
      await expect(alert(page)).toHaveCount(0);
      await expect(loading(page)).toBeVisible();
      net.set('pass');
      net.answer(1);
      await expect(place.ready(page)).toBeVisible();
      await expect(alert(page)).toHaveCount(0);
      net.answer(2);
      await page.waitForTimeout(300);
      await expect(place.ready(page)).toBeVisible();
      await expect(loading(page)).toHaveCount(0);
    });
  });
}

test('G213 die Antwort kommt nach 300 Millisekunden: „Lädt …“ erscheint nie', async ({ page }) => {
  await openGame(page, { me: 'Ben', players: ['Ben'], open: false });
  await page.addInitScript((text) => {
    Object.assign(window, { seen: false });
    new MutationObserver(() => {
      if (document.body?.innerText.includes(text)) Object.assign(window, { seen: true });
    }).observe(document, { childList: true, subtree: true, characterData: true });
  }, LOADING);
  await withoutSavedState(page);
  await page.route(/\/rest\/v1\/games\?/, async (route) => {
    const response = await route.fetch();
    await new Promise((resolve) => setTimeout(resolve, 300));
    await route.fulfill({ response });
  });
  await page.reload();
  await expect(gameEntry(page)).toBeVisible();
  await gameEntry(page).click();
  await expect(page.getByText(PREPARING)).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { seen: boolean }).seen)).toBe(false);
});

test.describe('G215 ein zweiter Versuch ist schneller als der erste', () => {
  for (const name of ['„Meine Spiele“', 'ein Spiel']) {
    test(`${name}: Die alte Antwort ersetzt die neuere nicht`, async ({ page }) => {
      const place = PLACES.find((other) => other.name === name)!;
      const game = await start(page);
      // Alles, worin der Titel steht.
      const net = await control(page, /\/rest\/v1\/games\?select=id%2C/, 'wait');
      await place.open(page, game);
      await net.held(1);
      await page.clock.fastForward(15_000);
      await must(adminClient().from('games').update({ title: 'Skiurlaub 2027 neu' }).eq('id', game.gameId));
      net.set('pass');
      await retry(page).click();
      const title = page.getByText('Skiurlaub 2027 neu').filter({ visible: true });
      await expect(title).toBeVisible();
      net.answer(0);
      await page.waitForTimeout(700);
      await expect(title).toBeVisible();
    });
  }

  test('„Brett von Tom“: Die alte Antwort ersetzt die neuere nicht', async ({ page }) => {
    const place = PLACES.find((other) => other.name === '„Brett von Tom“')!;
    const game = await start(page, place);
    const net = await control(page, partOf(place, game), 'wait');
    await place.open(page, game);
    await net.held(1);
    await page.clock.fastForward(15_000);
    await must(game.people.Tom.ipad.rpc('check_cell', { task: await taskId(game.gameId, 'Aufgabe 1') }));
    net.set('pass');
    await retry(page).click();
    const count = page.getByText('1 von 9 erledigt').filter({ visible: true });
    await expect(count).toBeVisible();
    net.answer(0);
    await page.waitForTimeout(700);
    await expect(count).toBeVisible();
  });
});

test.describe('G214 ein Brett ist schon zu sehen, das Nachladen scheitert', () => {
  const ANYTHING = /\/rest\/v1\/(rpc\/(list_players|leaderboard)|board_cells)/;

  for (const where of ['das eigene Brett', '„Brett von Tom“', 'der Verlauf'] as const) {
    test(`${where} bleibt stehen, auch während „Nochmal versuchen“ läuft`, async ({ page }) => {
      await page.clock.install();
      await openGame(page, { me: 'Ben', players: ['Ben'], started: true });
      if (where === 'der Verlauf') await openTab(page, 'Verlauf');
      if (where === '„Brett von Tom“') {
        await openTab(page, 'Rangliste');
        await button(page, 'Tom').click();
      }
      const stays = () =>
        where === 'der Verlauf' ? expect(page.getByText('Noch nichts geschafft. Los geht’s!')).toBeVisible() : expect(cell(page, 1).filter({ visible: true })).toBeVisible();
      await stays();
      await page.waitForTimeout(1500);
      // Mit gespeichertem Stand spränge bei „Brett von Tom“ nach 5 Sekunden der ein (#40).
      await withoutSavedState(page);
      const net = await control(page, ANYTHING, 'fail');
      await returnToApp(page);
      await expect(alert(page)).toContainText('XX000');
      await stays();
      await page.waitForTimeout(500);

      net.set('wait');
      await retry(page).click();
      await expect(loading(page)).toBeVisible({ timeout: 700 });
      await expectSpoken(page);
      await expect(alert(page)).toHaveCount(0);
      await stays();
      await page.clock.fastForward(15_000);
      await expect(alert(page)).toHaveText(OFFLINE);
      await stays();

      net.set('fail');
      await retry(page).click();
      await expect(alert(page)).toContainText('XX000');
      await stays();
      net.set('pass');
      await retry(page).click();
      await expect(alert(page)).toHaveCount(0);
      await expect(loading(page)).toHaveCount(0);
      await expect(retry(page)).toHaveCount(0);
      await stays();
    });
  }
});

test('H4 das Brett wartet nach dem Start noch auf seine Aufgaben: erst „Lädt …“, nach 15 Sekunden die Meldung', async ({ page }) => {
  await page.clock.install();
  const { gameId } = await openGame(page, { me: 'Tom' });
  await openSettings(page);
  await startGame(gameId);
  const net = await control(page, /\/rest\/v1\/tasks/, 'wait');
  await page.getByLabel('Titel').fill('Skiurlaub 2028');
  await page.getByLabel('Titel').blur();
  await expect(page.getByLabel('Größe')).toHaveCount(0);
  await closeSettings(page);
  await expect(loading(page)).toBeVisible();
  await expectSpoken(page);
  await page.clock.fastForward(15_000);
  await expect(alert(page)).toHaveText(OFFLINE);
  net.set('pass');
  await retry(page).click();
  await expect(page.getByText('0 von 9 erledigt')).toBeVisible();
  await expect(alert(page)).toHaveCount(0);
});

test('nach „Nochmal versuchen“ rückt nichts unter den Finger: Der Knopf bleibt, wo er ist, auch nach einer langen Meldung', async ({ page }) => {
  const game = await start(page);
  const place = PLACES[0]!;
  const net = await control(page, partOf(place, game), 'fail');
  await place.open(page, game);
  await expect(alert(page)).toContainText('Technischer Hinweis');
  const where = async () => [await retry(page).boundingBox(), await button(page, 'Neues Spiel').boundingBox()];
  const before = await where();
  net.set('wait');
  await retry(page).click();
  await expect(loading(page)).toBeVisible();
  expect(await where()).toEqual(before);
});

for (const where of ['das eigene Brett', '„Brett von Tom“'] as const) {
  test(`${where}: „Nochmal versuchen“ hängt, inzwischen kommt ein neuer Stand an: keine Meldung mehr (Befund 1 der unabhängigen Prüfung)`, async ({
    page,
  }) => {
    await page.clock.install();
    const game = await openGame(page, { me: 'Ben', players: ['Ben'], started: true });
    if (where === '„Brett von Tom“') {
      await openTab(page, 'Rangliste');
      await button(page, 'Tom').click();
    }
    await expect(cell(page, 1).filter({ visible: true })).toBeVisible();
    await page.waitForTimeout(1500);
    await withoutSavedState(page);
    const owner = where === '„Brett von Tom“' ? 'Tom' : 'Ben';
    const net = await control(page, new RegExp(`/rest/v1/board_cells\\?.*user_id=eq\\.${game.people[owner].id}`), 'fail');
    await returnToApp(page);
    await expect(alert(page)).toContainText('XX000');
    await page.waitForTimeout(500);
    net.set('wait');
    await retry(page).click();
    await net.held(1);
    await must(game.people[owner].ipad.rpc('check_cell', { task: await taskId(game.gameId, 'Aufgabe 1') }));
    net.set('pass');
    await returnToApp(page);
    await expect(page.getByText('1 von 9 erledigt').filter({ visible: true })).toBeVisible();
    await expect(loading(page)).toHaveCount(0);
    await page.clock.fastForward(15_000);
    await page.waitForTimeout(300);
    await expect(alert(page)).toHaveCount(0);
    await expect(loading(page)).toHaveCount(0);
  });
}

test('„Brett von Tom“ mit gespeichertem Stand: Auch nach dem Zurückkehren erscheint die späte Antwort auf den ersten Versuch (Befund 2)', async ({
  page,
}) => {
  await page.clock.install();
  const game = await openGame(page, { me: 'Ben', players: ['Ben'], started: true });
  // So lange, bis auch Toms Brett auf dem Handy liegt.
  await expect.poll(() => page.evaluate((id) => Object.keys(localStorage).some((key) => key.endsWith(`board.${id}`)), game.people.Tom.id)).toBe(true);
  await must(game.people.Tom.ipad.rpc('check_cell', { task: await taskId(game.gameId, 'Aufgabe 1') }));
  const net = await control(page, partOf(PLACES[2]!, game), 'wait');
  // Auch die Probe, ob das Netz zurück ist, kommt nicht durch; sonst lüde die Seite gleich noch einmal.
  await page.route(/\/rest\/v1\/profiles\?select=id/, () => new Promise(() => {}));
  await PLACES[2]!.open(page, game);
  await net.held(1);
  await page.clock.fastForward(5_000);
  await expect(page.getByText('0 von 9 erledigt').filter({ visible: true })).toBeVisible();
  await returnToApp(page);
  await net.held(2);
  await page.waitForTimeout(500);
  net.answer(0);
  await expect(page.getByText('1 von 9 erledigt').filter({ visible: true })).toBeVisible();
});

test('die Anmeldung dieses Geräts ist abgelaufen und das Erneuern hängt: derselbe Ablauf, „Nochmal versuchen“ hilft', async ({ page }) => {
  await start(page);
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((name) => /^sb-.*-auth-token$/.test(name))!;
    const session = JSON.parse(localStorage.getItem(key)!) as object;
    localStorage.setItem(key, JSON.stringify({ ...session, expires_at: Math.floor(Date.now() / 1000) - 60 }));
  });
  let hangs = true;
  // Nie beantwortet: Ein schon verbrauchter Schlüssel würde beim zweiten Versuch abgelehnt.
  await page.route(/\/auth\/v1\/token/, (route) => (hangs ? new Promise(() => {}) : route.fallback()));
  await page.reload();
  await expect(loading(page)).toBeVisible();
  await page.clock.fastForward(15_000);
  await expect(alert(page)).toHaveText(OFFLINE);
  hangs = false;
  await retry(page).click();
  await expect(heading(page, 'Hallo Ben')).toBeVisible({ timeout: 10_000 });
});

test.describe('H2 „Tom bereitet das Brett noch vor.“', () => {
  test('steht schon da, und das Nachladen scheitert: Meldung mit „Nochmal versuchen“, das hilft', async ({ page }) => {
    await openGame(page, { me: 'Ben', players: ['Ben'] });
    await expect(page.getByText(PREPARING)).toBeVisible();
    await page.waitForTimeout(1000);
    const net = await control(page, /\/rest\/v1\/tasks/, 'fail');
    await returnToApp(page);
    await expect(alert(page)).toContainText('XX000');
    await expect(page.getByText(PREPARING)).toBeVisible();
    await page.waitForTimeout(500);
    net.set('pass');
    await retry(page).click();
    await expect(alert(page)).toHaveCount(0);
    await expect(retry(page)).toHaveCount(0);
    await expect(page.getByText(PREPARING)).toBeVisible();
  });

  test('stünde da, aber das Laden scheitert: derselbe Knopf', async ({ page }) => {
    await start(page);
    const net = await control(page, /\/rest\/v1\/tasks/, 'fail');
    await gameEntry(page).click();
    await expect(alert(page)).toContainText('XX000');
    net.set('pass');
    await retry(page).click();
    await expect(page.getByText(PREPARING)).toBeVisible();
  });
});

test('ohne Netz und mit gespeichertem Stand gilt weiter: nach 5 Sekunden der letzte Stand, keine Meldung', async ({ page }) => {
  await page.clock.install();
  await openGame(page, { me: 'Ben', players: ['Ben'], open: false });
  await page.waitForTimeout(1500);
  await control(page, /\/rpc\/list_players/, 'wait');
  await gameEntry(page).click();
  await expect(loading(page)).toBeVisible();
  await page.clock.fastForward(5_000);
  await expect(page.getByText(PREPARING)).toBeVisible();
  await expect(page.getByText(/^Ohne Netz · Stand von/)).toBeVisible();
  await page.clock.fastForward(15_000);
  await expect(alert(page)).toHaveCount(0);
  await expect(loading(page)).toHaveCount(0);
});

test.describe('G218 der Server antwortet mit 503 und leerem Inhalt: Der technische Hinweis nennt die Nummer', () => {
  const empty = { status: 503, body: '' };

  test('beim Laden', async ({ page }) => {
    const game = await start(page);
    await page.route(/\/rpc\/invite_preview/, (route) => route.fulfill(empty));
    await PLACES.find((place) => place.name === 'die Einladung')!.open(page, game);
    await expect(alert(page)).toContainText('Technischer Hinweis: 503');
  });

  test('beim Speichern des Namens', async ({ page }) => {
    await openGame(page, { me: 'Ben', open: false });
    await button(page, 'Profil').click();
    await button(page, 'Name ändern').click();
    await page.route(/\/rest\/v1\/profiles/, (route) => route.fulfill(empty));
    await button(page, 'Speichern').click();
    await expect(alert(page)).toContainText('Technischer Hinweis: 503');
  });
});
