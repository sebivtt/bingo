// Videos nach einem Abbruch weiter hochladen und dabei den Bildschirm anlassen (Issue #74, Szenarien S180–S184, V113,
// G190–G198), in iPhone-Größe mit WebKit gegen die lokale Supabase. Das Netz reißt wirklich ab (tests/support/net.ts); was
// gesendet wurde, zählt es selbst. Tom, Ben, Carla, alle Adressen und Videos sind erfunden. Die meisten Videos liegen wie
// aus der Fassung vor #74 schon auf dem Handy (Zufallsbytes): So laufen die Tests auch dort, wo der Testbrowser keine
// Videos kann. V110–V112 und die Rechte prüft tests/db/fortsetzen.test.ts.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test as base, expect, type Page } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  addPlayer,
  addTasks,
  adminClient,
  createAccount,
  createGameFor,
  endGame,
  fullBoard,
  latestMail,
  localSupabase,
  signedInClient,
  startGame,
  uniqueEmail,
} from '../support/local-supabase';
import { Net } from '../support/net';
import { cameraPhoto } from '../support/photo';
import { openProfile } from '../support/profile';
import { fakeScreen, leaveApp, returnFromOtherApp, staysOn, timesAsked } from '../support/screen';
import { needsLibraryVideo } from '../support/video-support';
import { waitingOnPhone } from '../support/waiting';

/** Das Netz dieses Tests und die Adresse, über die der Browser darin geht. */
const test = base.extend<{ network: { net: Net; server: string }; net: Net }>({
  // Playwright verlangt an erster Stelle ein Objekt zum Aufteilen, auch wenn nichts gebraucht wird.
  // eslint-disable-next-line no-empty-pattern -- siehe oben
  network: async ({}, provide) => {
    const net = new Net();
    await provide({ net, server: await net.start() });
    await net.stop();
  },
  net: ({ network }, provide) => provide(network.net),
  proxy: ({ network }, provide) => provide({ server: network.server }),
});

const MB = 1_000_000;
const SIZE = 20 * MB;
/** So viel geht bei einem Abbruch höchstens verloren: ein Stück. */
const PIECE = 6 * 1024 * 1024;
const VIDEO = 1;
const PHOTO = 2;
const DONE = /, erledigt(?!, wartet)/;
const WAITS = /, erledigt, wartet auf Netz/;

type Person = { id: string; client: SupabaseClient };
type Game = { gameId: string; tom: Person; carlaId: string; taskId: string };

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const cell = (page: Page, number = VIDEO) => page.getByTestId('brett').filter({ visible: true }).getByRole('button', { name: new RegExp(`^Feld ${number}:`) });
const card = (page: Page) => page.getByRole('dialog');
const news = (page: Page) => page.getByTestId('warteschlange-meldung').filter({ visible: true });
const returnToApp = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));

/** Laufendes 3×3-Spiel von Tom mit Carla, auf ihrem Handy geöffnet; Feld 1 verlangt ein Video, Feld 2 ein Foto. */
async function carlaInGame(page: Page): Promise<Game> {
  const [email, tomEmail] = [uniqueEmail('carla'), uniqueEmail('tom')];
  const [tomId, carlaId] = [await createAccount(tomEmail, 'Tom'), await createAccount(email, 'Carla')];
  const gameId = await createGameFor(tomId, { size: 3, shuffle_per_player: false });
  await addTasks(gameId, fullBoard(3).map((task, index) => ({ ...task, proof_types: [['video'], ['photo']][index] ?? ['none'] })));
  await addPlayer(gameId, carlaId);
  await startGame(gameId);
  const { data } = await adminClient().from('tasks').select('id').eq('game_id', gameId).eq('text', 'Aufgabe 1').single();
  await page.goto('/');
  await page.getByLabel('Deine Mail-Adresse').fill(email);
  await button(page, 'Code schicken').click();
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(email)).code);
  await button(page, 'Anmelden').click();
  await openGame(page);
  return { gameId, tom: { id: tomId, client: await signedInClient(tomEmail) }, carlaId, taskId: (data as { id: string }).id };
}

async function openGame(page: Page) {
  await page.getByRole('button', { name: /^Skiurlaub 2027/ }).click();
  await expect(cell(page)).toBeVisible();
}

type Waiting = { fileName: string; hash: string; phoneTime: string };

/** Legt ein Video aus Zufallsbytes so in die Warteschlange, wie es die Fassung vor #74 tat. */
async function videoWaits(page: Page, { gameId, carlaId, taskId }: Game, size = SIZE): Promise<Waiting> {
  const thumbnail = (await cameraPhoto(page, 'seagreen', 64, 64)).toString('base64');
  return page.evaluate(
    async ([game, user, task, bytes, picture]) => {
      const file = new Uint8Array(bytes);
      for (let at = 0; at < bytes; at += 65536) crypto.getRandomValues(file.subarray(at, Math.min(bytes, at + 65536)));
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', file));
      const id = crypto.randomUUID();
      const entry = { id, userId: user, gameId: game, taskId: task, taskText: 'Aufgabe 1', kind: 'video', phoneTime: new Date().toISOString(), witness: null, problem: null, fileName: `${id}.mp4` };
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('bingo', 1);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const step = database.transaction(['entries', 'files'], 'readwrite');
      step.objectStore('entries').put(entry);
      step.objectStore('files').put({ file: file.buffer, type: 'video/mp4', ending: 'mp4', seconds: 20, thumbnail: Uint8Array.from(atob(picture), (sign) => sign.charCodeAt(0)).buffer }, id);
      await new Promise((resolve) => (step.oncomplete = resolve));
      database.close();
      return { fileName: entry.fileName, phoneTime: entry.phoneTime, hash: [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('') };
    },
    [gameId, carlaId, taskId, size, thumbnail] as const,
  );
}

async function checkedAt({ gameId, carlaId, taskId }: Game): Promise<string | null> {
  const { data } = await adminClient().from('board_cells').select('checked_at').match({ game_id: gameId, user_id: carlaId, task_id: taskId }).single();
  return (data as { checked_at: string | null }).checked_at;
}

/** Erledigt mit genau diesem Video, Byte für Byte, zum Zeitpunkt des Tippens; auf dem Handy liegt nichts mehr. */
async function expectArrived(page: Page, game: Game, video: Waiting) {
  await expect.poll(() => checkedAt(game), { timeout: 30_000 }).not.toBeNull();
  expect(Date.parse((await checkedAt(game))!)).toBe(Date.parse(video.phoneTime));
  const storage = adminClient().storage.from('evidence-videos');
  const folder = `${game.gameId}/${game.carlaId}/${game.taskId}`;
  expect(((await storage.list(folder)).data ?? []).map(({ name }) => name)).toEqual([video.fileName]);
  const { data } = await storage.download(`${folder}/${video.fileName}`);
  expect(createHash('sha256').update(Buffer.from(await data!.arrayBuffer())).digest('hex')).toBe(video.hash);
  await expect.poll(() => waitingOnPhone(page)).toEqual({ kinds: [], files: 0 });
  await expect(news(page)).toHaveCount(0);
}

/** Das Video beginnt hochzuladen, und nach so vielen Bytes reißt das Netz ab. */
async function breaksOffAfter(page: Page, net: Net, bytes: number) {
  const before = net.videoBytes;
  net.comeBack();
  net.cutAfter(before + bytes);
  await returnToApp(page);
  await expect.poll(() => net.videoBytes, { timeout: 30_000 }).toBe(before + bytes);
  await expect(page.getByText(/^Ohne Netz · /).filter({ visible: true })).toBeVisible();
}

async function netIsBack(page: Page, net: Net) {
  net.comeBack();
  await returnToApp(page);
}

const pieces = (net: Net) => net.sent.filter(({ method }) => method === 'PATCH');

test.describe('fortsetzen', () => {
  test('S180, G198 ein Video aus der Fassung davor: Bei 80 % reißt das Netz ab, danach geht es dort weiter, die Prozentzahl auch', async ({ page, net }) => {
    const game = await carlaInGame(page);
    const video = await videoWaits(page, game);
    await breaksOffAfter(page, net, 16 * MB);
    expect(await checkedAt(game)).toBeNull();
    await cell(page).click();
    net.holdFromOffset(1);
    await netIsBack(page, net);
    // 16 MB sind zwei ganze Stücke und ein angefangenes; die zwei hat der Speicher sicher.
    const percent = card(page).getByText(/^Video wird hochgeladen … \d+ %$/);
    await expect(percent).toBeVisible({ timeout: 15_000 });
    expect(Number(/(\d+) %/.exec((await percent.textContent())!)![1])).toBeGreaterThanOrEqual(62);
    net.release();
    await expectArrived(page, game, video);
    expect(net.videoBytes).toBeLessThanOrEqual(SIZE + PIECE);
    await expect(cell(page)).toHaveAccessibleName(DONE);
  });

  test('S181 die App wird im Funkloch geschlossen und später mit Netz geöffnet: Es geht ebenso weiter', async ({ page: first, context, net }) => {
    const game = await carlaInGame(first);
    const video = await videoWaits(first, game);
    await breaksOffAfter(first, net, 16 * MB);
    await first.close();
    net.comeBack();
    const page = await context.newPage();
    await page.goto('/');
    await expectArrived(page, game, video);
    expect(net.videoBytes).toBeLessThanOrEqual(SIZE + PIECE);
  });

  test('S182 das Netz reißt dreimal ab: Jedes Mal geht es weiter', async ({ page, net }) => {
    const game = await carlaInGame(page);
    const video = await videoWaits(page, game);
    for (let time = 0; time < 3; time += 1) await breaksOffAfter(page, net, 7 * MB);
    await netIsBack(page, net);
    await expectArrived(page, game, video);
    expect(net.videoBytes).toBeLessThan(SIZE + 3 * MB);
    expect(new Set(pieces(net).map(({ path }) => path)).size).toBe(1);
  });

  test('G198 ohne Abbruch geht ein Video aus der Fassung davor genau einmal hinaus', async ({ page, net }) => {
    const game = await carlaInGame(page);
    const video = await videoWaits(page, game, 2 * MB);
    await returnToApp(page);
    await expectArrived(page, game, video);
    expect(net.videoBytes).toBe(2 * MB);
  });

  test('S180 wie am Lift: 20 MB aus der Mediathek gewählt, Abbruch mittendrin, es wartet und geht weiter @chromium', async ({ page, net }) => {
    await needsLibraryVideo(page);
    const game = await carlaInGame(page);
    const film = readFileSync(new URL('../support/videos/fahrt-25s.mov', import.meta.url));
    const filler = Buffer.alloc(SIZE - film.length);
    filler.writeUInt32BE(filler.length, 0);
    filler.write('free', 4, 'latin1');
    net.cutAfter(16 * MB);
    await cell(page).click();
    const chooser = page.waitForEvent('filechooser');
    await button(page, 'Aus Mediathek wählen').click();
    await (await chooser).setFiles({ name: 'IMG_0007.MOV', mimeType: 'video/quicktime', buffer: Buffer.concat([film, filler]) });
    await expect(cell(page)).toHaveAccessibleName(WAITS, { timeout: 30_000 });
    await netIsBack(page, net);
    await expect(cell(page)).toHaveAccessibleName(DONE, { timeout: 30_000 });
    expect(await checkedAt(game)).not.toBeNull();
    expect(net.videoBytes).toBeLessThanOrEqual(SIZE + PIECE);
  });
});

test.describe('ein Ausweg bleibt immer', () => {
  test('G190 der Speicher kennt das angefangene Hochladen nicht mehr: Es beginnt von vorn, ohne Meldung', async ({ page, net }) => {
    const game = await carlaInGame(page);
    const video = await videoWaits(page, game);
    await breaksOffAfter(page, net, 8 * MB);
    const { path, token } = pieces(net)[0]!;
    const headers = { authorization: token, apikey: localSupabase().PUBLISHABLE_KEY, 'tus-resumable': '1.0.0' };
    expect((await fetch(new URL(path, localSupabase().API_URL), { method: 'DELETE', headers })).status).toBe(204);
    await netIsBack(page, net);
    await expectArrived(page, game, video);
    expect(pieces(net).filter(({ offset }) => offset === 0)).toHaveLength(2);
  });

  test('G190 der Speicher lehnt das Verfahren ab: Das Video geht wie bisher in einem Stück hinaus', async ({ page, net }) => {
    const game = await carlaInGame(page);
    const video = await videoWaits(page, game, 2 * MB);
    net.declineResumable();
    await returnToApp(page);
    await expectArrived(page, game, video);
    expect(pieces(net)).toEqual([]);
  });

  test('der Speicher ist bei einem Stück kurz gestört: Es geht gleich dort weiter', async ({ page, net }) => {
    const game = await carlaInGame(page);
    const video = await videoWaits(page, game, 8 * MB);
    net.breakPieces(1);
    await returnToApp(page);
    await expectArrived(page, game, video);
    expect(pieces(net).map(({ offset }) => offset)).toEqual([0, 0, PIECE]);
  });

  test('der Speicher ist bei jedem Stück gestört: Das Video geht in einem Stück hinaus', async ({ page, net }) => {
    const game = await carlaInGame(page);
    const video = await videoWaits(page, game, 2 * MB);
    net.breakPieces(Infinity);
    await returnToApp(page);
    await expectArrived(page, game, video);
    expect(pieces(net)).toHaveLength(2);
  });

  test('der Speicher hat alles, aber der Abschluss scheiterte: Das Video kommt trotzdem an (Prüfung, Befund 2)', async ({ page, net }) => {
    const game = await carlaInGame(page);
    const video = await videoWaits(page, game, 2 * MB);
    net.failFinish();
    await returnToApp(page);
    await expectArrived(page, game, video);
    // Im selben Anlauf: ohne dass die App zwischendurch aufgibt und erst nach 30 Sekunden wieder nachsieht.
    expect(net.sent.filter(({ method }) => method === 'HEAD')).toHaveLength(1);
    expect(net.sent.at(-1)!.path).toContain('/object/evidence-videos/');
  });

  test('G191 alles ist angekommen, nur die letzte Antwort ging verloren: genau einmal erledigt, nichts doppelt gesendet', async ({ page, net }) => {
    const game = await carlaInGame(page);
    const video = await videoWaits(page, game, 2 * MB);
    net.loseAnswer(/PATCH/);
    await returnToApp(page);
    await expect(page.getByText(/^Ohne Netz · /).filter({ visible: true })).toBeVisible();
    expect(await checkedAt(game)).toBeNull();
    await netIsBack(page, net);
    await expectArrived(page, game, video);
    expect(net.videoBytes).toBe(2 * MB);
  });

  test('G192 die Anmeldung läuft zwischen zwei Stücken ab: Es geht mit der erneuerten weiter', async ({ page, net }) => {
    const game = await carlaInGame(page);
    const video = await videoWaits(page, game);
    net.holdFromOffset(0);
    await returnToApp(page);
    await expect.poll(() => net.holding).toBe(true);
    await page.evaluate(() => {
      const key = Object.keys(localStorage).find((name) => /^sb-.*-auth-token$/.test(name))!;
      localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)!), expires_at: 1 }));
    });
    net.release();
    await expectArrived(page, game, video);
    const tokens = pieces(net).map(({ token }) => token);
    expect(tokens.length).toBeGreaterThan(2);
    expect(tokens[1]).not.toBe(tokens[0]);
    expect(net.videoBytes).toBe(SIZE);
  });

  test('G195 die App ist in zwei Fenstern offen: Das Video kommt einmal und unbeschädigt an', async ({ page, context, net }) => {
    const game = await carlaInGame(page);
    const second = await context.newPage();
    await second.goto('/');
    await openGame(second);
    const video = await videoWaits(page, game);
    net.slowDown(10 * MB);
    await Promise.all([returnToApp(page), returnToApp(second)]);
    await expectArrived(page, game, video);
    await expect(news(second)).toHaveCount(0);
    await expect.poll(() => waitingOnPhone(second)).toEqual({ kinds: [], files: 0 });
  });
});

test.describe('es soll oder darf nicht mehr hinaus', () => {
  const aborted = (net: Net) => net.sent.filter(({ method, status }) => method === 'DELETE' && status === 204);

  test('G193 „Nicht senden“ ohne Netz: Auf dem Handy bleibt nichts, auch nicht der Stand, und nichts geht mehr hinaus', async ({ page, net }) => {
    const game = await carlaInGame(page);
    await videoWaits(page, game);
    await breaksOffAfter(page, net, 8 * MB);
    await cell(page).click();
    await button(page, 'Nicht senden').click();
    await card(page).getByRole('button', { name: 'Nicht senden' }).last().click();
    await expect.poll(() => waitingOnPhone(page)).toEqual({ kinds: [], files: 0 });
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toContain(pieces(net)[0]!.path.split('/').pop());
    const before = net.videoBytes;
    await netIsBack(page, net);
    await expect(page.getByText(/^Ohne Netz · /)).toBeHidden({ timeout: 20_000 });
    expect(net.videoBytes).toBe(before);
    expect(await checkedAt(game)).toBeNull();
  });

  for (const way of ['„Nicht senden“', 'Abmelden'] as const) {
    test(`G193 ${way}, während gerade Netz da ist: Die App löscht auch den Rest beim Speicher`, async ({ page, net }) => {
      const game = await carlaInGame(page);
      if (way === 'Abmelden') {
        await page.goto('/');
        await openProfile(page);
      }
      await videoWaits(page, game);
      await breaksOffAfter(page, net, 8 * MB);
      if (way === 'Abmelden') {
        await button(page, 'Abmelden').click();
        net.comeBack();
        await card(page).getByRole('button', { name: 'Abmelden' }).click();
      } else {
        await cell(page).click();
        await button(page, 'Nicht senden').click();
        net.comeBack();
        await card(page).getByRole('button', { name: 'Nicht senden' }).last().click();
      }
      await expect.poll(() => aborted(net)).toHaveLength(1);
      await expect.poll(() => waitingOnPhone(page)).toEqual({ kinds: [], files: 0 });
      expect(await checkedAt(game)).toBeNull();
    });
  }

  test('G193 Abmelden, während das Video gerade hochlädt: Danach geht nichts mehr davon hinaus (Prüfung, Befund 1)', async ({ page, net }) => {
    const game = await carlaInGame(page);
    await page.goto('/');
    await openProfile(page);
    await videoWaits(page, game);
    net.slowDown(3 * MB);
    await returnToApp(page);
    await expect.poll(() => net.videoBytes, { timeout: 20_000 }).toBeGreaterThan(8 * MB);
    await button(page, 'Abmelden').click();
    await card(page).getByRole('button', { name: 'Abmelden' }).click();
    await expect.poll(() => aborted(net)).toHaveLength(1);
    await page.waitForTimeout(2000);
    expect(net.sent.filter(({ path }) => path.includes('/object/evidence-videos/'))).toEqual([]);
    expect(net.videoBytes).toBeLessThan(SIZE);
    expect(await waitingOnPhone(page)).toEqual({ kinds: [], files: 0 });
    expect(await checkedAt(game)).toBeNull();
  });

  test('G193 das wartende Video ersetzt: Es kommt nur das neue an, vom alten bleibt nichts @chromium', async ({ page, net }) => {
    await needsLibraryVideo(page);
    const game = await carlaInGame(page);
    const old = await videoWaits(page, game);
    await breaksOffAfter(page, net, 8 * MB);
    await cell(page).click();
    await button(page, 'Video ersetzen').click();
    const chooser = page.waitForEvent('filechooser');
    await button(page, 'Aus Mediathek wählen').click();
    const film = readFileSync(new URL('../support/videos/fahrt-25s.mov', import.meta.url));
    await (await chooser).setFiles({ name: 'IMG_0008.MOV', mimeType: 'video/quicktime', buffer: film });
    await expect(card(page)).toHaveCount(0);
    expect(await waitingOnPhone(page)).toEqual({ kinds: ['video'], files: 1 });
    const before = net.videoBytes;
    await netIsBack(page, net);
    await expect(cell(page)).toHaveAccessibleName(DONE, { timeout: 20_000 });
    expect(Date.parse((await checkedAt(game))!)).toBe(Date.parse(old.phoneTime));
    expect(net.videoBytes - before).toBe(film.length);
  });

  test('V113 Tom entfernt Carla, während ihr Video hochlädt: Es zählt nicht, und sie liest die vorhandene Meldung', async ({ page, net }) => {
    const game = await carlaInGame(page);
    await videoWaits(page, game);
    net.holdFromOffset(0);
    await returnToApp(page);
    await expect.poll(() => net.holding).toBe(true);
    expect((await game.tom.client.rpc('remove_player', { game: game.gameId, player: game.carlaId })).error).toBeNull();
    net.release();
    await expect(news(page)).toContainText('Du wurdest aus diesem Spiel entfernt. ‚Aufgabe 1‘ wurde nicht gesendet.', { timeout: 20_000 });
    // Nach dem ersten Nein schickt die App das Video nicht noch einmal ganz hinterher.
    expect(net.videoBytes).toBeLessThanOrEqual(2 * PIECE);
  });

  test('G194 das Spiel ist samt Nachfrist vorbei, während das Video wartet: „kam zu spät“', async ({ page, net }) => {
    const game = await carlaInGame(page);
    await videoWaits(page, game);
    await breaksOffAfter(page, net, 8 * MB);
    await endGame(game.gameId, 2);
    await netIsBack(page, net);
    await expect(news(page)).toContainText('‚Aufgabe 1‘ kam zu spät an und zählt nicht.', { timeout: 20_000 });
    expect(await checkedAt(game)).toBeNull();
  });
});

test.describe('der Bildschirm', () => {
  test('S183 bleibt beim Hochladen eines Videos an, danach nicht', async ({ page, net }) => {
    await fakeScreen(page);
    const game = await carlaInGame(page);
    const video = await videoWaits(page, game);
    expect(await staysOn(page)).toBe(false);
    net.slowDown(5 * MB);
    await returnToApp(page);
    await expect.poll(() => staysOn(page)).toBe(true);
    await expect.poll(() => net.videoBytes, { timeout: 20_000 }).toBeGreaterThan(15 * MB);
    expect(await staysOn(page)).toBe(true);
    await expectArrived(page, game, video);
    expect(await staysOn(page)).toBe(false);
  });

  test('S183 auch bei einem Foto wird das Gerät gefragt; danach darf er ausgehen', async ({ page }) => {
    await fakeScreen(page);
    await carlaInGame(page);
    await cell(page, PHOTO).click();
    const chooser = page.waitForEvent('filechooser');
    await button(page, 'Foto hinzufügen').click();
    await (await chooser).setFiles({ name: 'foto.jpg', mimeType: 'image/jpeg', buffer: await cameraPhoto(page) });
    await expect(cell(page, PHOTO)).toHaveAccessibleName(DONE);
    expect(await timesAsked(page)).toBeGreaterThan(0);
    await expect.poll(() => staysOn(page)).toBe(false);
  });

  test('S184 kurz in den Messenger und zurück: Das Hochladen geht weiter, und der Bildschirm bleibt wieder an', async ({ page, net }) => {
    await fakeScreen(page);
    const game = await carlaInGame(page);
    const video = await videoWaits(page, game);
    net.slowDown(3 * MB);
    await returnToApp(page);
    await expect.poll(() => staysOn(page)).toBe(true);
    await leaveApp(page);
    expect(await staysOn(page)).toBe(false);
    await returnFromOtherApp(page);
    await expect.poll(() => staysOn(page)).toBe(true);
    await expectArrived(page, game, video);
  });

  for (const how of ['lehnt ab', 'unbekannt'] as const) {
    test(`G196 das Gerät lässt ihn nicht an (${how}): Das Video geht trotzdem hinaus, ohne Meldung`, async ({ page }) => {
      await fakeScreen(page, how);
      const game = await carlaInGame(page);
      const video = await videoWaits(page, game, 2 * MB);
      await returnToApp(page);
      await expectArrived(page, game, video);
    });
  }

  test('G197 beim Warten auf Netz und wenn vom Video nichts ankommt, darf er ausgehen', async ({ page, net }) => {
    await fakeScreen(page);
    const game = await carlaInGame(page);
    await videoWaits(page, game);
    await breaksOffAfter(page, net, 8 * MB);
    await expect.poll(() => staysOn(page)).toBe(false);
    const before = pieces(net).length;
    net.comeBack();
    net.getStuck();
    await returnToApp(page);
    await expect.poll(() => pieces(net).length, { timeout: 20_000 }).toBeGreaterThan(before);
    for (let look = 0; look < 12; look += 1) {
      await page.waitForTimeout(500);
      expect(await staysOn(page)).toBe(false);
    }
  });
});
