// Reiter der Spielseite (Issue #132, Szenarien S94–S99, V70, G85–G91), in iPhone-Größe mit WebKit gegen die lokale
// Supabase. Tom, Anna, Ben, alle Adressen, Aufgaben und Fotos sind erfunden.
// Der mit `@chromium` markierte Test läuft zusätzlich mit Chromium in Android-Größe (Issue #90).
import { devices, expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import {
  addPlayer,
  addTasks,
  adminClient,
  berlinDate,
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
import { cameraPhoto } from '../support/photo';
import { openTab } from '../support/tabs';

const OFFLINE = 'Keine Verbindung. Versuch es gleich noch einmal.';
const SAVE_OWN = 'Meine Fotos und Videos sichern';
const UPLOAD = /\/storage\/v1\/object\/evidence\//;
type Name = 'Tom' | 'Anna' | 'Ben';

/**
 * 3×3-Spiel von Tom mit Anna und Ben; angemeldet ist `me`. Aufgabe 1 verlangt ein Foto, Aufgabe 2 eine Bestätigung, der
 * Rest nichts.
 */
async function game(page: Page, me: Name, { started = true } = {}) {
  const emails = { Tom: uniqueEmail('tom'), Anna: uniqueEmail('anna'), Ben: uniqueEmail('ben') };
  const [tom, anna, ben] = await Promise.all((['Tom', 'Anna', 'Ben'] as const).map((name) => createAccount(emails[name], name)));
  const gameId = await createGameFor(tom!, { size: 3, shuffle_per_player: false });
  const tasks = fullBoard(3);
  tasks[0] = { ...tasks[0]!, proof_types: ['photo'] };
  tasks[1] = { ...tasks[1]!, proof_types: ['confirmation'] };
  await addTasks(gameId, tasks);
  await addPlayer(gameId, anna!);
  await addPlayer(gameId, ben!);
  if (started) await startGame(gameId);
  await page.goto('/');
  await page.getByLabel('Deine Mail-Adresse').fill(emails[me]);
  await page.getByRole('button', { name: 'Code schicken' }).click();
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(emails[me])).code);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await openGame(page);
  return { gameId, emails, ids: { Tom: tom!, Anna: anna!, Ben: ben! } };
}

async function openGame(page: Page) {
  await page.getByRole('button', { name: /^Skiurlaub 2027/ }).click();
  await expect(page.getByRole('heading', { name: 'Skiurlaub 2027', exact: true })).toBeVisible();
}

/** Hakt für jemanden direkt in der Datenbank ab, als hätte er es auf seinem Handy getan. */
async function checkFor(gameId: string, userId: string, cells: number[]) {
  const { data } = await adminClient().from('tasks').select('id').eq('game_id', gameId).in('text', cells.map((cell) => `Aufgabe ${cell}`));
  const now = new Date().toISOString();
  const { error } = await adminClient()
    .from('board_cells')
    .update({ checked_at: now, arrived_at: now })
    .eq('user_id', userId)
    .in('task_id', (data as { id: string }[]).map((row) => row.id));
  if (error) throw error;
}

/** Setzt das Enddatum direkt, auch in die Vergangenheit, was die Datenbank sonst zu Recht ablehnt (nur lokal). */
async function setEndDate(gameId: string, endsOn: string) {
  const client = new pg.Client({ connectionString: localSupabase().DB_URL });
  await client.connect();
  try {
    await client.query('begin; set local session_replication_role = replica');
    await client.query('update public.games set ends_on = $2 where id = $1', [gameId, endsOn]);
    await client.query('commit');
  } finally {
    await client.end();
  }
}

const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true });
const board = (page: Page) => page.getByTestId('brett');
const cell = (page: Page, number: number) => board(page).getByRole('button', { name: `Aufgabe ${number}` });
const card = (page: Page) => page.getByRole('dialog');
const ranking = (page: Page) => page.getByRole('list', { name: 'Rangliste' });
const feed = (page: Page) => page.getByRole('tabpanel', { name: 'Verlauf' });
const returnToApp = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

/** Genau dieser Reiter ist gewählt, und nur sein Inhalt ist zu sehen. */
async function expectTab(page: Page, name: 'Brett' | 'Rangliste' | 'Verlauf') {
  await expect(page.getByRole('tab')).toHaveText(['Brett', 'Rangliste', 'Verlauf']);
  await expect(page.getByRole('tab', { selected: true })).toHaveText([name]);
  await expect(page.getByRole('tabpanel')).toHaveCount(1);
  await expect(page.getByRole('tabpanel', { name })).toBeVisible();
}

/** Anna fügt bei Aufgabe 1 ein Foto hinzu und schließt die Karte, während es noch hochlädt. */
async function uploadInBackground(page: Page) {
  await cell(page, 1).click();
  const chooser = page.waitForEvent('filechooser');
  await card(page).getByRole('button', { name: 'Foto hinzufügen' }).click();
  await (await chooser).setFiles({ name: 'IMG_0001.JPG', mimeType: 'image/jpeg', buffer: await cameraPhoto(page) });
  await expect(card(page).getByText('Foto wird hochgeladen …')).toBeVisible();
  await card(page).getByRole('button', { name: 'Schließen' }).click();
}

test.describe('Anna im laufenden Spiel', () => {
  test('S94 beim Öffnen ist „Brett“ gewählt, Rangliste und Verlauf sind nicht zu sehen', async ({ page }) => {
    await game(page, 'Anna');
    await expectTab(page, 'Brett');
    // Den Hinweis zum Home-Bildschirm darüber verkleinert erst #135.
    await page.getByRole('button', { name: 'Verstanden' }).click();
    await expect(board(page)).toBeInViewport({ ratio: 1 });
    await expect(ranking(page)).toBeHidden();
    await expect(page.getByText('Noch nichts geschafft. Los geht’s!')).toBeHidden();
  });

  test('S95, V70 alle stehen in der Rangliste, ohne Verwalten; „Zurück“ von Bens Brett führt wieder dorthin @chromium', async ({ page }) => {
    await game(page, 'Anna');
    await openTab(page, 'Rangliste');
    await expectTab(page, 'Rangliste');
    await expect(board(page)).toBeHidden();
    await expect(ranking(page).getByRole('listitem')).toHaveCount(3);
    await expect(page.getByRole('button', { name: /entfernen|wieder zulassen/i })).toHaveCount(0);
    await ranking(page).getByRole('button', { name: 'Ben' }).click();
    await expect(page.getByRole('heading', { name: 'Brett von Ben' })).toBeVisible();
    await page.getByRole('button', { name: 'Zurück' }).click();
    await expectTab(page, 'Rangliste');
    // Auch nach einer Pause im Hintergrund; wer das Spiel neu öffnet, beginnt dagegen bei „Brett“.
    await returnToApp(page);
    await expectTab(page, 'Rangliste');
    await page.getByRole('button', { name: 'Zurück' }).click();
    await openGame(page);
    await expectTab(page, 'Brett');
  });

  test('S96 im Verlauf steht „Meine Fotos und Videos sichern“ über den Einträgen', async ({ page }) => {
    await game(page, 'Anna');
    await cell(page, 1).click();
    const chooser = page.waitForEvent('filechooser');
    await card(page).getByRole('button', { name: 'Foto hinzufügen' }).click();
    await (await chooser).setFiles({ name: 'IMG_0001.JPG', mimeType: 'image/jpeg', buffer: await cameraPhoto(page) });
    await expect(cell(page, 1)).toHaveAccessibleName(/erledigt/);
    await openTab(page, 'Verlauf');
    await expectTab(page, 'Verlauf');
    const entry = feed(page).getByRole('listitem');
    await expect(entry).toHaveCount(1);
    const [save, first] = [await feed(page).getByRole('button', { name: SAVE_OWN }).boundingBox(), await entry.boundingBox()];
    expect(save!.y + save!.height).toBeLessThanOrEqual(first!.y);
  });

  test('S97 Anna kann unter dem Brett austreten; einen Abschnitt „Mitspieler“ gibt es nicht mehr', async ({ page }) => {
    await game(page, 'Anna');
    await expect(page.getByText(/^Mitspieler( verwalten)?$/)).toHaveCount(0);
    const [leave, own] = [await page.getByRole('button', { name: 'Austreten' }).boundingBox(), await board(page).boundingBox()];
    expect(leave!.y).toBeGreaterThan(own!.y + own!.height);
    page.once('dialog', (dialog) => void dialog.accept());
    await page.getByRole('button', { name: 'Austreten' }).click();
    await expect(page.getByRole('heading', { name: 'Hallo Anna', exact: true })).toBeVisible();
  });

  test('G91 vorgelesen werden Reiter und Auswahl; ohne Farbe zeigt sie ein Strich; Pfeiltasten wechseln', async ({ page }) => {
    await game(page, 'Anna');
    await expect(page.getByRole('tablist', { name: 'Bereiche des Spiels' })).toBeVisible();
    const line = (name: string) => tab(page, name).evaluate((element) => getComputedStyle(element).boxShadow);
    expect(await line('Brett')).not.toBe('none');
    expect(await line('Rangliste')).toBe('none');
    await tab(page, 'Brett').focus();
    await page.keyboard.press('ArrowRight');
    await expectTab(page, 'Rangliste');
    await expect(tab(page, 'Rangliste')).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await expectTab(page, 'Verlauf');
    expect(await line('Verlauf')).not.toBe('none');
    expect(await line('Brett')).toBe('none');
  });
});

test.describe('Tom leitet das laufende Spiel', () => {
  test('S97 unter dem Brett: einladen, entfernen, wieder zulassen und Einstellungen ändern', async ({ page }) => {
    const { gameId } = await game(page, 'Tom');
    const managed = page.getByRole('list', { name: 'Mitspieler verwalten' });
    await expect(managed.getByRole('listitem')).toHaveCount(2);
    const own = (await board(page).boundingBox())!;
    for (const below of [page.getByText(/^Code für die App:/), managed, page.getByLabel('Titel')]) {
      expect((await below.boundingBox())!.y).toBeGreaterThan(own.y + own.height);
    }
    page.once('dialog', (dialog) => void dialog.accept());
    await page.getByRole('button', { name: 'Ben entfernen' }).click();
    await page.getByRole('button', { name: 'Ben wieder zulassen' }).click();
    await expect(page.getByRole('list', { name: 'Entfernt' })).toHaveCount(0);
    await openTab(page, 'Rangliste');
    await expect(ranking(page).getByRole('listitem')).toHaveCount(2);
    await openTab(page, 'Brett');
    await page.getByLabel('Titel').fill('Skiurlaub 2028');
    await page.getByLabel('Titel').blur();
    await expect.poll(async () => (await adminClient().from('games').select('title').eq('id', gameId).single()).data).toEqual({ title: 'Skiurlaub 2028' });
  });

  test('G87 ein halb getippter Titel ist nach dem Wechsel noch da; „Zurück“ zeigt eine Meldung dazu, auch aus einem anderen Reiter', async ({ page }) => {
    await game(page, 'Tom');
    await page.getByLabel('Titel').fill('x'.repeat(61));
    await openTab(page, 'Verlauf');
    await openTab(page, 'Brett');
    await expect(page.getByLabel('Titel')).toHaveValue('x'.repeat(61));
    await openTab(page, 'Verlauf');
    await page.getByRole('button', { name: 'Zurück' }).click();
    await expectTab(page, 'Brett');
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByLabel('Titel')).toHaveValue('x'.repeat(61));
  });
});

test.describe('Spielende', () => {
  test('S98 beim Öffnen steht „Brett“ vorn, mit Ergebnis, Nachfrist und Frist der Fotos; alle Reiter sind da', async ({ page }) => {
    const { gameId, ids } = await game(page, 'Anna');
    await checkFor(gameId, ids.Ben, [4, 5, 6]);
    const { data } = await adminClient().from('tasks').select('id').eq('game_id', gameId).eq('text', 'Aufgabe 1').single();
    const task = (data as { id: string }).id;
    await checkFor(gameId, ids.Ben, [1]);
    const { error } = await adminClient().from('evidence').insert({ game_id: gameId, user_id: ids.Ben, task_id: task, path: `${gameId}/${ids.Ben}/${task}/${crypto.randomUUID()}.jpg` });
    expect(error).toBeNull();
    // Von Hand beendet, weil die Nachfrist dann zu jeder Uhrzeit läuft.
    await adminClient().from('games').update({ ended_at: new Date().toISOString() }).eq('id', gameId);
    await page.reload();
    await openGame(page);
    await expectTab(page, 'Brett');
    const own = (await board(page).boundingBox())!;
    for (const text of ['Ben hat gewonnen!', /^Spiel beendet\. Bis/, /^Fotos und Videos sind noch bis/]) {
      await expect(page.getByText(text)).toBeVisible();
      expect((await page.getByText(text).boundingBox())!.y).toBeLessThan(own.y);
    }
    await expect(page.getByRole('button', { name: 'Austreten' })).toHaveCount(0);
  });

  test('beendet Tom, während Anna den Verlauf offen hat, steht beim Zurückkehren „Brett“ mit dem Ergebnis vorn', async ({ page }) => {
    const { gameId } = await game(page, 'Anna');
    await openTab(page, 'Verlauf');
    await adminClient().from('games').update({ ended_at: new Date().toISOString() }).eq('id', gameId);
    await returnToApp(page);
    await expectTab(page, 'Brett');
    await expect(page.getByText(/^Spiel beendet\./)).toBeVisible();
  });

  test('ebenso, wenn nur das Enddatum verstrichen ist', async ({ page }) => {
    const { gameId } = await game(page, 'Anna');
    await setEndDate(gameId, berlinDate());
    await page.reload();
    await openGame(page);
    await openTab(page, 'Rangliste');
    await setEndDate(gameId, berlinDate(-2));
    await returnToApp(page);
    await expectTab(page, 'Brett');
    await expect(page.getByText('Endstand')).toBeVisible();
  });
});

test.describe('Befunde der unabhängigen Prüfung', () => {
  // Ohne Service Worker, weil Playwright Anfragen einer von ihm gesteuerten Seite nicht zuverlässig abfängt.
  test.use({ serviceWorkers: 'block' });

  test('M1 verstreicht das Enddatum, während im Verlauf ein Foto groß offen ist, lässt es sich schließen, und die Reiter gehen', async ({ page }) => {
    const { gameId } = await game(page, 'Anna');
    await setEndDate(gameId, berlinDate());
    await page.reload();
    await openGame(page);
    await cell(page, 1).click();
    const chooser = page.waitForEvent('filechooser');
    await card(page).getByRole('button', { name: 'Foto hinzufügen' }).click();
    await (await chooser).setFiles({ name: 'IMG_0001.JPG', mimeType: 'image/jpeg', buffer: await cameraPhoto(page) });
    await expect(cell(page, 1)).toHaveAccessibleName(/erledigt/);
    await openTab(page, 'Verlauf');
    await feed(page).getByRole('button', { name: /groß zeigen$/ }).click();
    await expect(card(page)).toBeVisible();
    await setEndDate(gameId, berlinDate(-2));
    await returnToApp(page);
    await expect(page.locator('#panel-board').getByText('Endstand')).toBeVisible();
    await card(page).getByRole('button', { name: 'Schließen' }).click();
    await openTab(page, 'Rangliste');
    await expectTab(page, 'Rangliste');
  });

  test('M2 „Nochmal versuchen“ im Verlauf lädt auch das Brett neu', async ({ page }) => {
    const { gameId, ids } = await game(page, 'Anna');
    await openTab(page, 'Verlauf');
    await page.route(/\/rest\/v1\//, (route) => route.fulfill({ status: 500, json: { code: 'XX000', message: 'gestört' } }));
    await returnToApp(page);
    await expect(page.getByRole('alert')).toBeVisible();
    await page.unrouteAll();
    await checkFor(gameId, ids.Anna, [4]);
    await page.getByRole('button', { name: 'Nochmal versuchen' }).click();
    await expect(feed(page).getByRole('listitem')).toHaveCount(1);
    await openTab(page, 'Brett');
    await expect(page.getByText('1 von 9 erledigt')).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
});

test('S99 Ben tippt bei offenem Verlauf auf die Mitteilung zu Annas Anfrage: „Brett“ mit „Bitte bestätigen“', async ({ page }) => {
  const { gameId, emails } = await game(page, 'Ben');
  await openTab(page, 'Verlauf');
  const { data: task } = await adminClient().from('tasks').select('id').eq('game_id', gameId).eq('text', 'Aufgabe 2').single();
  const { data: request, error } = await (await signedInClient(emails.Anna)).rpc('request_confirmation', { task: (task as { id: string }).id });
  expect(error).toBeNull();
  // So meldet es der Service Worker, wenn die App offen ist (public/sw.js).
  await page.evaluate(
    (open) => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { open } })),
    `/spiel/${gameId}/anfrage/${request as string}`,
  );
  await expect(page.getByRole('region', { name: 'Bitte bestätigen' }).getByText('Anna: Aufgabe 2')).toBeInViewport();
  await expectTab(page, 'Brett');
});

test.describe('vor dem Start', () => {
  test('G85 keine Reiter; Anna sieht den Wartetext und „Mitspieler“, Tom sein Brett und „Mitspieler“', async ({ page, browser }) => {
    await game(page, 'Anna', { started: false });
    await expect(page.getByText('Tom bereitet das Brett noch vor.')).toBeVisible();
    await expect(page.getByRole('list', { name: 'Mitspieler', exact: true }).getByRole('listitem')).toHaveCount(3);
    await expect(page.getByRole('tab')).toHaveCount(0);
    const other = await browser.newPage();
    await game(other, 'Tom', { started: false });
    await expect(board(other)).toBeVisible();
    await expect(other.getByRole('list', { name: 'Mitspieler', exact: true }).getByRole('listitem')).toHaveCount(3);
    await expect(other.getByRole('tab')).toHaveCount(0);
    await other.close();
  });

  test('G89 Tom startet, während Anna die Seite offen hat: Beim Zurückkehren sind die Reiter da, „Brett“ vorn', async ({ page }) => {
    const { gameId } = await game(page, 'Anna', { started: false });
    await expect(page.getByText('Tom bereitet das Brett noch vor.')).toBeVisible();
    await startGame(gameId);
    await returnToApp(page);
    await expectTab(page, 'Brett');
    await expect(page.getByText('0 von 9 erledigt')).toBeVisible();
  });
});

test.describe('Hochladen und Reiter wechseln', () => {
  // Ohne Service Worker, weil Playwright Anfragen einer von ihm gesteuerten Seite nicht zuverlässig abfängt.
  test.use({ serviceWorkers: 'block' });

  test('G86 das Hochladen läuft im Verlauf weiter, und „Bingo!“ erscheint auch dort', async ({ page }) => {
    const { gameId, ids } = await game(page, 'Anna');
    await checkFor(gameId, ids.Anna, [2, 3]);
    await returnToApp(page);
    await expect(page.getByText('2 von 9 erledigt')).toBeVisible();
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(UPLOAD, async (route) => {
      await held;
      await route.continue();
    });
    await uploadInBackground(page);
    await openTab(page, 'Verlauf');
    release();
    await expect(page.getByText('Bingo!', { exact: true })).toBeVisible();
    await expect(feed(page).getByText('Anna hat ‚Aufgabe 1‘ geschafft')).toBeVisible();
    await expectTab(page, 'Verlauf');
    await openTab(page, 'Brett');
    await expect(cell(page, 1)).toHaveAccessibleName(/erledigt/);
  });

  test('G86 scheitert es, während der Verlauf offen ist, steht die Meldung danach bei „Brett“', async ({ page }) => {
    await game(page, 'Anna');
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(UPLOAD, async (route) => {
      await held;
      await route.fulfill({ status: 500, json: { statusCode: '500', error: 'Internal', message: 'kaputt' } });
    });
    await uploadInBackground(page);
    await openTab(page, 'Verlauf');
    const answered = page.waitForResponse(UPLOAD);
    release();
    await answered;
    await openTab(page, 'Brett');
    await expect(page.getByRole('alert')).toHaveText('Aufgabe 1: Das Foto konnte nicht hochgeladen werden. Versuch es noch einmal.');
  });
});

test('G88 ohne Netz funktionieren alle Reiter mit dem gespeicherten Stand; scheitert das Neuladen, steht es in jedem', async ({ page, context }) => {
  const { gameId, ids } = await game(page, 'Anna');
  await checkFor(gameId, ids.Ben, [4]);
  await returnToApp(page);
  await openTab(page, 'Verlauf');
  await expect(feed(page).getByRole('listitem')).toHaveCount(1);
  await context.setOffline(true);
  await returnToApp(page);
  for (const name of ['Verlauf', 'Rangliste', 'Brett'] as const) {
    await openTab(page, name);
    await expectTab(page, name);
    await expect(page.getByRole('alert')).toHaveText(OFFLINE);
  }
  await openTab(page, 'Rangliste');
  await expect(ranking(page)).toContainText('Ben · 0 Bingos · 1 Feld');
  await context.setOffline(false);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

for (const viewport of [{ width: 390, height: 844 }, devices['iPhone SE'].viewport]) {
  test(`G90 alle drei Reiter ganz lesbar und mindestens 44 Punkte hoch, auch mit kleiner und großer Schrift, ${viewport.width} Punkte breit`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const { gameId } = await game(page, 'Anna');
    await endGame(gameId, 2);
    await page.reload();
    await openGame(page);
    for (const size of ['14px', '17px', '34px', '53px']) {
      await page.evaluate((value) => (document.documentElement.style.fontSize = value), size);
      for (const name of ['Brett', 'Rangliste', 'Verlauf'] as const) {
        await openTab(page, name);
        const measured = await page.getByRole('tab').evaluateAll((tabs) =>
          tabs.map((element) => {
            const range = document.createRange();
            range.selectNodeContents(element);
            const [text, box] = [range.getBoundingClientRect(), element.getBoundingClientRect()];
            const inside = text.left >= box.left && text.right <= box.right && box.left >= 0 && box.right <= document.documentElement.clientWidth;
            return { inside, oneLine: range.getClientRects().length === 1, high: box.height >= 44 };
          }),
        );
        expect(measured, `${name}, ${size}`).toEqual(Array(3).fill({ inside: true, oneLine: true, high: true }));
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, `${name}, ${size}`).toBeLessThanOrEqual(0);
      }
    }
  });
}
