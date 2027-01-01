// Anfragen und Hinweis zum Home-Bildschirm als aufklappbare Zeilen (Issue #135, Szenarien S111–S115, V74, G104–G109; G107
// steht in home-bildschirm-hinweis.spec.ts), in iPhone-Größe mit WebKit gegen die lokale Supabase. Tom (Ersteller), Anna,
// Ben, Carla, alle Adressen und Aufgaben sind erfunden.
// Der mit `@chromium` markierte Test läuft zusätzlich mit Chromium in Android-Größe (Issue #90).
import { expect, test, type Page } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { installLine, requestsLine, unfoldInstallHint, unfoldRequests } from '../support/folds';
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
} from '../support/local-supabase';
import { openProfile } from '../support/profile';

const SE = { width: 320, height: 568 };
const STEPS = [
  'Auf ‚Teilen‘ tippen. Fehlt der Knopf, erst auf das Menü neben der Adresse.',
  '‚Zum Home-Bildschirm‘ wählen, wenn nötig nach ‚Mehr anzeigen‘',
  '‚Hinzufügen‘ tippen',
];
const NAMES = ['Tom', 'Anna', 'Ben', 'Carla'] as const;
type Name = (typeof NAMES)[number];
type Person = { id: string; email: string; client: SupabaseClient | null };
type Game = { gameId: string; people: Record<Name, Person> };

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true });
const entry = (page: Page) => page.getByRole('button', { name: /^Skiurlaub 2027/ });
const board = (page: Page) => page.getByTestId('brett');
const requests = (page: Page) => page.getByRole('region', { name: 'Bitte bestätigen' }).getByRole('listitem');
const requestFrom = (page: Page, name: Name) => requests(page).filter({ hasText: `${name} sagt: ` });
const returnToApp = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

/**
 * Laufendes 5×5-Spiel von Tom mit Anna, Ben und Carla; die ersten fünf Aufgaben verlangen eine Bestätigung. In der App
 * angemeldet ist `me`, die anderen handeln über die Schnittstelle.
 */
async function runningGame(page: Page, me: Name): Promise<Game> {
  const people = {} as Game['people'];
  for (const name of NAMES) {
    const email = uniqueEmail(name.toLowerCase());
    const id = await createAccount(email, name);
    people[name] = { id, email, client: name === me ? null : await signedInClient(email) };
  }
  const gameId = await createGameFor(people.Tom.id, { size: 5, shuffle_per_player: false });
  await addTasks(gameId, fullBoard(5).map((task, index) => (index < 5 ? { ...task, proof_types: ['confirmation'] } : task)));
  for (const name of ['Anna', 'Ben', 'Carla'] as const) await addPlayer(gameId, people[name].id);
  await startGame(gameId);
  await page.goto('/');
  await page.getByLabel('Deine Mail-Adresse').fill(people[me].email);
  await button(page, 'Code schicken').click();
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(people[me].email)).code);
  await button(page, 'Anmelden').click();
  await expect(entry(page)).toBeVisible();
  return { gameId, people };
}

/** Jemand bittet um Bestätigung für „Aufgabe …“; liefert die Kennung der Anfrage. */
async function ask({ gameId, people }: Game, name: Name, number: number): Promise<string> {
  const { data: task } = await adminClient().from('tasks').select('id').eq('game_id', gameId).eq('text', `Aufgabe ${number}`).single();
  const { data, error } = await people[name].client!.rpc('request_confirmation', { task: (task as { id: string }).id });
  if (error) throw error;
  return data as string;
}

async function confirmAs({ people }: Game, name: Name, request: string) {
  const { error } = await people[name].client!.rpc('answer_request', { request, confirm: true });
  if (error) throw error;
}

/** Hakt für jemanden Felder ab, als wäre es gerade angekommen. */
async function checkFor({ gameId, people }: Game, name: Name, numbers: number[]) {
  const texts = numbers.map((number) => `Aufgabe ${number}`);
  const { data } = await adminClient().from('tasks').select('id').eq('game_id', gameId).in('text', texts);
  const now = new Date().toISOString();
  const { error } = await adminClient()
    .from('board_cells')
    .update({ checked_at: now, arrived_at: now })
    .eq('user_id', people[name].id)
    .in('task_id', (data as { id: string }[]).map((row) => row.id));
  if (error) throw error;
}

/** Die unterste Reihe; das ist ein Bingo. */
const bingoFor = (game: Game, name: Name) => checkFor(game, name, [21, 22, 23, 24, 25]);

async function openGame(page: Page) {
  await entry(page).click();
  await expect(board(page)).toBeVisible();
}

test.describe('Anfragen im Spiel', () => {
  test('S111 zwei Anfragen sind eine Zeile über dem Brett; Carla klappt sie auf und bestätigt beide, dann ist sie weg @chromium', async ({ page }) => {
    const game = await runningGame(page, 'Carla');
    await ask(game, 'Anna', 1);
    await ask(game, 'Ben', 2);
    await openGame(page);
    await expect(requestsLine(page)).toHaveText('2 Anfragen warten auf dich');
    await expect(requests(page)).toHaveCount(0);
    expect((await requestsLine(page).boundingBox())!.y).toBeLessThan((await board(page).boundingBox())!.y);
    await unfoldRequests(page);
    await expect(requests(page)).toHaveCount(2);
    // Ein zweiter Tipp klappt sie wieder zu.
    await requestsLine(page).click();
    await expect(requests(page)).toHaveCount(0);
    await unfoldRequests(page);
    for (const name of ['Anna', 'Ben'] as const) {
      await requestFrom(page, name).getByRole('button', { name: 'Bestätigen' }).click();
      await expect(requestFrom(page, name)).toHaveCount(0);
    }
    await expect(requestsLine(page)).toHaveCount(0);
    const { data } = await adminClient().from('confirmation_requests').select('status').eq('game_id', game.gameId);
    expect(data).toEqual([{ status: 'confirmed' }, { status: 'confirmed' }]);
  });

  test('S112 nach einer Antwort bleibt die andere aufgeklappt, in der Einzahl; auch nach einem Blick in die Rangliste', async ({ page }) => {
    const game = await runningGame(page, 'Carla');
    await ask(game, 'Anna', 1);
    await ask(game, 'Ben', 2);
    await openGame(page);
    await unfoldRequests(page);
    await requestFrom(page, 'Anna').getByRole('button', { name: 'Bestätigen' }).click();
    await expect(requestsLine(page)).toHaveText('1 Anfrage wartet auf dich');
    await expect(requestFrom(page, 'Ben')).toBeVisible();
    await page.getByRole('tab', { name: 'Rangliste' }).click();
    await page.getByRole('tab', { name: 'Brett' }).click();
    await expect(requestFrom(page, 'Ben')).toBeVisible();
    // Wer das Spiel neu öffnet, sieht zuerst wieder nur die Zeile.
    await button(page, 'Zurück').click();
    await openGame(page);
    await expect(requestsLine(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(requests(page)).toHaveCount(0);
  });

  test('war keine Anfrage mehr offen, kommt die nächste zugeklappt', async ({ page }) => {
    const game = await runningGame(page, 'Carla');
    await ask(game, 'Anna', 1);
    await openGame(page);
    await unfoldRequests(page);
    await requests(page).getByRole('button', { name: 'Bestätigen' }).click();
    await expect(requestsLine(page)).toHaveCount(0);
    await ask(game, 'Ben', 2);
    await returnToApp(page);
    await expect(requestsLine(page)).toHaveAttribute('aria-expanded', 'false');
  });

  test('S113 Ben kommt über eine Mitteilung: Die Anfrage ist aufgeklappt und im Bild, auch als letzte von vieren', async ({ page }) => {
    const game = await runningGame(page, 'Ben');
    for (const number of [1, 2, 3]) await ask(game, 'Anna', number);
    const last = await ask(game, 'Carla', 4);
    await page.goto(`/spiel/${game.gameId}/anfrage/${last}`);
    await expect(requestsLine(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(requestFrom(page, 'Carla')).toBeInViewport({ ratio: 1 });
    // Beantwortet er sie, bleiben die übrigen offen stehen.
    await requestFrom(page, 'Carla').getByRole('button', { name: 'Bestätigen' }).click();
    await expect(requests(page)).toHaveCount(3);
    // Zugeklappt bleibt zugeklappt, auch wenn die App neu lädt.
    await requestsLine(page).click();
    await ask(game, 'Carla', 5);
    await returnToApp(page);
    await expect(requestsLine(page)).toHaveText('4 Anfragen warten auf dich');
    await expect(requests(page)).toHaveCount(0);
  });

  test('S115 auf der Startseite stehen Carlas Anfragen wie bisher ganz da', async ({ page }) => {
    const game = await runningGame(page, 'Carla');
    await ask(game, 'Anna', 1);
    await ask(game, 'Ben', 2);
    await page.reload();
    await expect(page.getByText('Bitte bestätigen', { exact: true })).toBeVisible();
    await expect(requests(page)).toHaveCount(2);
    await expect(requestFrom(page, 'Anna').getByRole('button', { name: 'Bestätigen' })).toBeVisible();
    await expect(requestsLine(page)).toHaveCount(0);
  });

  test('V74 Anna sieht zu ihrer eigenen Anfrage keine Zeile, zu Bens schon', async ({ page }) => {
    const game = await runningGame(page, 'Anna');
    await openGame(page);
    await board(page).getByRole('button', { name: /Aufgabe 1\b/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Um Bestätigung bitten' }).click();
    await expect(board(page).getByText('wartet', { exact: true })).toBeVisible();
    await expect(requestsLine(page)).toHaveCount(0);
    await ask(game, 'Ben', 2);
    await returnToApp(page);
    // Es zählt nur Bens, nicht ihre eigene.
    await expect(requestsLine(page)).toHaveText('1 Anfrage wartet auf dich');
    await unfoldRequests(page);
    await expect(requests(page)).toHaveText([/^Ben sagt: ‚Aufgabe 2‘ geschafft\. Stimmt das\?/]);
  });

  test('G105 Ben war bei der letzten schneller: Die Zeile verschwindet, die Meldung bleibt', async ({ page }) => {
    const game = await runningGame(page, 'Carla');
    const request = await ask(game, 'Anna', 1);
    await openGame(page);
    await unfoldRequests(page);
    await confirmAs(game, 'Ben', request);
    await requests(page).getByRole('button', { name: 'Bestätigen' }).click();
    await expect(page.getByRole('alert')).toHaveText('Ben hat schon bestätigt.');
    await expect(requestsLine(page)).toHaveCount(0);
    await expect(page.getByRole('alert')).toBeInViewport({ ratio: 1 });
  });

  test('G106 während Carla einen Grund tippt, kommt eine Anfrage dazu: Nichts klappt zu, das Getippte bleibt', async ({ page }) => {
    const game = await runningGame(page, 'Carla');
    await ask(game, 'Anna', 1);
    await openGame(page);
    await unfoldRequests(page);
    await requests(page).getByRole('button', { name: 'Ablehnen' }).click();
    const reason = page.getByLabel('Grund (freiwillig)');
    // Wie am Handy Zeichen für Zeichen getippt.
    await reason.pressSequentially('zweiter am ');
    await ask(game, 'Ben', 2);
    await returnToApp(page);
    await expect(requestsLine(page)).toHaveText('2 Anfragen warten auf dich');
    await expect(requests(page)).toHaveCount(2);
    await reason.pressSequentially('Lift');
    await expect(reason).toHaveValue('zweiter am Lift');
    // Auch wer selbst zu- und wieder aufklappt, verliert nichts.
    await requestsLine(page).click();
    await expect(reason).toBeHidden();
    await unfoldRequests(page);
    await expect(reason).toHaveValue('zweiter am Lift');
  });
});

test('S114 ein Tipp auf den Hinweis zeigt die Schritte; nach „Verstanden“ ist er überall weg und steht nur noch im Profil', async ({ page }) => {
  await runningGame(page, 'Anna');
  for (const place of ['Startseite', 'Spiel']) {
    if (place === 'Spiel') await openGame(page);
    await expect(installLine(page)).toHaveAttribute('aria-expanded', 'false');
    for (const step of STEPS) await expect(page.getByText(step)).toBeHidden();
    await unfoldInstallHint(page);
    for (const step of STEPS) await expect(page.getByText(step)).toBeVisible();
  }
  await button(page, 'Verstanden').click();
  await expect(installLine(page)).toHaveCount(0);
  await button(page, 'Zurück').click();
  await expect(entry(page)).toBeVisible();
  await expect(installLine(page)).toHaveCount(0);
  await openProfile(page);
  await expect(page.getByText('Auf den Home-Bildschirm', { exact: true })).toBeVisible();
  for (const step of STEPS) await expect(page.getByText(step)).toBeVisible();
  await expect(button(page, 'Verstanden')).toHaveCount(0);
});

test.describe('beide Zeilen', () => {
  // 17 Punkte ist die Grundschrift eines iPhones ohne geänderte Textgröße.
  // Auch mit einem längeren Vornamen (Prüfung zu Issue 136, Befund M1).
  for (const [size, winner] of [['16px', 'Tom'], ['17px', 'Tom'], ['16px', 'Johannes'], ['17px', 'Johannes']] as const) {
    test(`G104 mit zwei Anfragen, Gewinner ${winner} und Hinweis ist das 5×5-Brett beim Öffnen ganz zu sehen, Schrift ${size}`, async ({ page }) => {
      const game = await runningGame(page, 'Carla');
      await ask(game, 'Anna', 1);
      await ask(game, 'Ben', 2);
      await bingoFor(game, 'Tom');
      // Mit dem ersten eigenen Feld ist die Spielregel weg, die sonst darüber steht (#186).
      await checkFor(game, 'Carla', [20]);
      const { error } = await adminClient().from('profiles').update({ display_name: winner }).eq('id', game.people.Tom.id);
      expect(error).toBeNull();
      await page.evaluate((value) => (document.documentElement.style.fontSize = value), size);
      await openGame(page);
      await expect(page.getByText(`${winner} hat das erste Bingo! Das Spiel läuft weiter.`)).toBeVisible();
      // Beide sind wirklich nur eine Zeile hoch.
      for (const line of [installLine(page), requestsLine(page)]) {
        const rows = await line.locator('span').evaluate((text) => {
          const range = document.createRange();
          range.selectNodeContents(text);
          return new Set([...range.getClientRects()].map((row) => Math.round(row.top))).size;
        });
        expect(rows).toBe(1);
      }
      expect(page.viewportSize()).toEqual({ width: 390, height: 844 });
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      await expect(board(page)).toBeInViewport({ ratio: 1 });
    });
  }

  test('G108 die Vorlesefunktion erfährt bei beiden, ob sie auf- oder zugeklappt sind und was dazugehört', async ({ page }) => {
    const game = await runningGame(page, 'Carla');
    await ask(game, 'Anna', 1);
    await openGame(page);
    for (const [line, text] of [
      [installLine(page), STEPS[0]!],
      [requestsLine(page), 'Anna sagt: ‚Aufgabe 1‘ geschafft. Stimmt das?'],
    ] as const) {
      const panel = page.locator(`[id="${(await line.getAttribute('aria-controls'))!}"]`);
      await expect(panel).toContainText(text);
      for (const open of [false, true, false]) {
        await expect(line).toHaveAttribute('aria-expanded', String(open));
        await expect(panel).toBeVisible({ visible: open });
        await line.click();
      }
    }
  });

  test('G109 iPhone SE mit großer Schrift: Beide brechen um, nichts ist abgeschnitten oder ragt hinaus', async ({ page }) => {
    await page.setViewportSize(SE);
    const game = await runningGame(page, 'Carla');
    await ask(game, 'Anna', 1);
    await ask(game, 'Ben', 2);
    await openGame(page);
    const check = async (where: string, selector: string) => {
      for (const size of ['14px', '17px', '34px', '53px']) {
        await page.evaluate((value) => (document.documentElement.style.fontSize = value), size);
        const problems = await page.evaluate((within) => {
          const width = document.documentElement.clientWidth;
          const areas = [...document.querySelectorAll(within)];
          const bad = areas.flatMap((area) => [area, ...area.querySelectorAll('*')]).filter((element) => {
            const box = element.getBoundingClientRect();
            const cut = element.scrollWidth > element.clientWidth + 1 && getComputedStyle(element).display !== 'inline';
            return box.width > 0 && (box.left < 0 || box.right > width || cut);
          });
          const missing = areas.length > 0 ? [] : ['nichts gefunden'];
          return [...missing, ...(document.documentElement.scrollWidth > width ? ['Seite'] : []), ...bad.map((element) => `${element.tagName} ${element.textContent}`)];
        }, selector);
        expect(problems, `${where}, ${size}`).toEqual([]);
      }
    };
    const lines = 'button[aria-expanded]';
    await check('zugeklappt', lines);
    await page.evaluate(() => (document.documentElement.style.fontSize = '14px'));
    for (const line of [installLine(page), requestsLine(page)]) expect((await line.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await unfoldInstallHint(page);
    await unfoldRequests(page);
    await check('aufgeklappt', `${lines}, ${lines} + div`);
    await button(page, 'Zurück').click();
    await openProfile(page);
    await expect(page.getByText(STEPS[0]!)).toBeVisible();
    await check('Profil', 'main .card');
  });
});

test('Prüfung, Befund M1: War jemand schneller, steht die Meldung im Bild, auch wenn eine Mitteilung zu einer Anfrage weit unten führte', async ({ page }) => {
  await page.setViewportSize(SE);
  const game = await runningGame(page, 'Carla');
  const first = await ask(game, 'Anna', 1);
  for (const number of [2, 3, 4]) await ask(game, 'Anna', number);
  const last = await ask(game, 'Ben', 5);
  await page.goto(`/spiel/${game.gameId}/anfrage/${last}`);
  await expect(requestFrom(page, 'Ben')).toBeInViewport({ ratio: 1 });
  await confirmAs(game, 'Ben', first);
  await requests(page).filter({ hasText: /Aufgabe 1(?!\d)/ }).getByRole('button', { name: 'Bestätigen' }).click();
  await expect(page.getByRole('alert')).toHaveText('Ben hat schon bestätigt.');
  await expect(requests(page)).toHaveCount(4);
  // Kurz warten, damit ein Sprung zurück zur angetippten Anfrage schon geschehen wäre.
  await page.waitForTimeout(300);
  await expect(page.getByRole('alert')).toBeInViewport({ ratio: 1 });
});
