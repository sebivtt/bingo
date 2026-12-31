// Bestätigung durch einen Mitspieler (Issue #8, Szenarien S21–S28, V29, V30, V32, G15–G18), in iPhone-Größe mit WebKit
// gegen die lokale Supabase. Tom (Ersteller), Anna, Ben, Carla, alle Adressen und Aufgaben sind erfunden.
import { expect, test, type Page } from '@playwright/test';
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
  signedInClient,
  startGame,
  uniqueEmail,
} from '../support/local-supabase';
import { unfoldRequests } from '../support/folds';
import { openTab } from '../support/tabs';
import { closeSettings, openSettings } from '../support/settings';

const OFFLINE = 'Keine Verbindung. Versuch es gleich noch einmal.';
const LIFT = 'Als Erster am Lift';

type Name = 'Tom' | 'Anna' | 'Ben' | 'Carla';
type Person = { id: string; client: SupabaseClient };
type Game = { gameId: string; people: Record<Name, Person> };

/** Meldet sich in der App mit einem bestehenden Konto an; danach ist „Meine Spiele“ zu sehen. */
async function signIn(page: Page, email: string, name: string) {
  await page.goto('/');
  await page.getByLabel('Deine Mail-Adresse').fill(email);
  await page.getByRole('button', { name: 'Code schicken' }).click();
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(email)).code);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await expect(page.getByRole('heading', { name: `Hallo ${name}`, exact: true })).toBeVisible();
}

/**
 * Laufendes 3×3-Spiel von Tom mit Anna, Ben und Carla; in der App angemeldet ist `me`, die anderen handeln über die
 * Schnittstelle. Oben links „Als Erster am Lift“ mit Nachweis Bestätigung, daneben „Foto oder Bestätigung“.
 */
async function runningGame(page: Page, me: Name): Promise<Game> {
  const people = {} as Record<Name, Person>;
  let myEmail = '';
  for (const name of ['Tom', 'Anna', 'Ben', 'Carla'] as const) {
    const email = uniqueEmail(name.toLowerCase());
    const id = await createAccount(email, name);
    if (name === me) myEmail = email;
    // Wer in der App angemeldet ist, handelt nur dort.
    people[name] = { id, client: name === me ? adminClient() : await signedInClient(email) };
  }
  const gameId = await createGameFor(people.Tom.id, { size: 3, shuffle_per_player: false });
  const tasks = fullBoard(3);
  tasks[0] = { ...tasks[0]!, text: LIFT, proof_types: ['confirmation'] };
  tasks[1] = { ...tasks[1]!, proof_types: ['photo', 'confirmation'] };
  await addTasks(gameId, tasks);
  for (const name of ['Anna', 'Ben', 'Carla'] as const) await addPlayer(gameId, people[name].id);
  await startGame(gameId);
  await signIn(page, myEmail, me);
  return { gameId, people };
}

async function liftId(gameId: string): Promise<string> {
  const { data, error } = await adminClient().from('tasks').select('id').eq('game_id', gameId).eq('text', LIFT).single();
  if (error) throw error;
  return (data as { id: string }).id;
}

/** Jemand anderes bittet um Bestätigung für „Als Erster am Lift“; liefert die Kennung der Anfrage. */
async function askAs(person: Person, gameId: string, witness?: Person): Promise<string> {
  const { data, error } = await person.client.rpc('request_confirmation', {
    task: await liftId(gameId),
    ...(witness ? { witness: witness.id } : {}),
  });
  if (error) throw error;
  return data as string;
}

/** Die offene Anfrage von `owner`, wie sie in der Datenbank steht. */
async function requestOf(gameId: string, owner: Person) {
  const { data } = await adminClient().from('confirmation_requests').select('id, status, reason, witness_id').eq('game_id', gameId).eq('user_id', owner.id).maybeSingle();
  return data as { id: string; status: string; reason: string | null; witness_id: string | null } | null;
}

async function answerAs(person: Person, request: string, confirm: boolean, reason?: string) {
  const { error } = await person.client.rpc('answer_request', { request, confirm, ...(reason ? { rejection_reason: reason } : {}) });
  if (error) throw error;
}

/** Hakt Felder direkt in der Datenbank ab, als wären sie gerade angekommen. */
async function checkFor(gameId: string, person: Person, cells: number[]) {
  const texts = cells.map((cell) => `Aufgabe ${cell}`);
  const { data } = await adminClient().from('tasks').select('id').eq('game_id', gameId).in('text', texts);
  const now = new Date().toISOString();
  const { error } = await adminClient()
    .from('board_cells')
    .update({ checked_at: now, arrived_at: now })
    .eq('user_id', person.id)
    .in('task_id', (data as { id: string }[]).map((row) => row.id));
  if (error) throw error;
}

/** Wartet, bis der Besuch vermerkt ist; das tut die App erst, nachdem sie die Startseite gezeigt hat. */
async function visitNoted(person: Person, after = '') {
  const visitedAt = async () => {
    const { data } = await adminClient().from('last_visits').select('visited_at').eq('user_id', person.id).maybeSingle();
    return (data as { visited_at: string } | null)?.visited_at ?? '';
  };
  await expect.poll(async () => (await visitedAt()) > after).toBe(true);
  return visitedAt();
}

async function openGame(page: Page) {
  await page.reload();
  await page.getByRole('button', { name: /^Skiurlaub 2027/ }).click();
  await expect(page.getByTestId('brett')).toBeVisible();
}

const lift = (page: Page) => page.getByTestId('brett').getByRole('button', { name: new RegExp(LIFT) });
const card = (page: Page) => page.getByRole('dialog');
const toConfirm = (page: Page) => page.getByRole('region', { name: 'Bitte bestätigen' });
const newBingos = (page: Page) => page.getByRole('region', { name: 'Neu seit deinem letzten Besuch' });
const returnToApp = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
const askButton = (page: Page) => card(page).getByRole('button', { name: 'Um Bestätigung bitten' });

test.describe('Anna fragt', () => {
  test('S21 mit Ben als Zeugen: Das Feld wartet, die Karte nennt ihn; nach dem Neuladen auch', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Anna');
    await openGame(page);
    await lift(page).click();
    await expect(card(page).getByText('Nachweis: Bestätigung')).toBeVisible();
    const witness = card(page).getByLabel('Wer war dabei? (freiwillig)');
    await expect(witness.getByRole('option')).toHaveText(['Keine Angabe', 'Tom', 'Ben', 'Carla']);
    await witness.selectOption('Ben');
    await askButton(page).click();
    await expect(card(page)).toHaveCount(0);
    expect(await requestOf(gameId, people.Anna)).toMatchObject({ status: 'open', witness_id: people.Ben.id });
    for (const reload of [false, true]) {
      if (reload) await openGame(page);
      await expect(lift(page)).toHaveAccessibleName(/wartet auf Bestätigung/);
      await expect(lift(page).getByText('wartet', { exact: true })).toBeVisible();
      await lift(page).click();
      await expect(card(page).getByText('Wartet auf Bestätigung · Ben war dabei')).toBeVisible();
      await expect(askButton(page)).toHaveCount(0);
      await card(page).getByRole('button', { name: 'Schließen' }).click();
    }
    await expect(page.getByText('0 von 9 erledigt')).toBeVisible();
  });

  test('S24 ohne Zeuge gefragt und zurückgezogen: Das Feld ist wieder offen', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Anna');
    await openGame(page);
    await lift(page).click();
    await askButton(page).click();
    await lift(page).click();
    await expect(card(page).getByText('Wartet auf Bestätigung', { exact: true })).toBeVisible();
    await card(page).getByRole('button', { name: 'Anfrage zurückziehen' }).click();
    await expect(card(page)).toHaveCount(0);
    await expect(lift(page)).not.toHaveAccessibleName(/wartet/);
    expect(await requestOf(gameId, people.Anna)).toBeNull();
    await lift(page).click();
    await expect(askButton(page)).toBeVisible();
  });

  test('S22, S25 bestätigt von Carla; „Doch nicht erledigt“ mit Rückfrage öffnet das Feld wieder', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Anna');
    await openGame(page);
    await lift(page).click();
    await askButton(page).click();
    await expect(lift(page)).toHaveAccessibleName(/wartet/);
    await answerAs(people.Carla, (await requestOf(gameId, people.Anna))!.id, true);
    await returnToApp(page);
    await expect(lift(page)).toHaveAccessibleName(/erledigt/);
    await expect(page.getByText('1 von 9 erledigt')).toBeVisible();
    await lift(page).click();
    await expect(card(page).getByText('Bestätigt von Carla')).toBeVisible();
    await card(page).getByRole('button', { name: 'Doch nicht erledigt' }).click();
    await expect(card(page).getByText(`Haken bei ‚${LIFT}‘ zurücknehmen?`)).toBeVisible();
    await card(page).getByRole('button', { name: 'Zurücknehmen' }).click();
    await expect(page.getByText('0 von 9 erledigt')).toBeVisible();
    await lift(page).click();
    await expect(askButton(page)).toBeVisible();
    await expect(card(page).getByText(/Bestätigt von/)).toHaveCount(0);
  });

  test('S23 abgelehnt mit Grund: Hinweis auf der Karte bis zur nächsten Anfrage', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Anna');
    await openGame(page);
    await lift(page).click();
    await askButton(page).click();
    await expect(lift(page)).toHaveAccessibleName(/wartet/);
    await answerAs(people.Ben, (await requestOf(gameId, people.Anna))!.id, false, 'zweiter am Lift, nicht erster');
    await returnToApp(page);
    await expect(lift(page)).not.toHaveAccessibleName(/wartet/);
    await lift(page).click();
    await expect(card(page).getByText('Ben hat abgelehnt: zweiter am Lift, nicht erster')).toBeVisible();
    await card(page).getByRole('button', { name: 'Erneut um Bestätigung bitten' }).click();
    await lift(page).click();
    await expect(card(page).getByText('Wartet auf Bestätigung', { exact: true })).toBeVisible();
    await expect(card(page).getByText(/abgelehnt/)).toHaveCount(0);
  });

  test('G16 Zurückziehen, nachdem Carla schon bestätigt hat: Meldung, und die Karte zeigt den neuen Stand', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Anna');
    await openGame(page);
    await lift(page).click();
    await askButton(page).click();
    await lift(page).click();
    await answerAs(people.Carla, (await requestOf(gameId, people.Anna))!.id, true);
    await card(page).getByRole('button', { name: 'Anfrage zurückziehen' }).click();
    await expect(card(page).getByRole('alert')).toHaveText('Carla hat schon bestätigt.');
    await expect(card(page).getByText('Bestätigt von Carla')).toBeVisible();
    await expect(page.getByText('1 von 9 erledigt')).toBeVisible();
  });

  // Eine Anfrage ohne Netz wartet seit #41 auf dem Handy (warteschlange.spec.ts, S54).
  test('G17 ohne Netz beim Zurückziehen: Meldung, nichts ändert sich', async ({ page, context }) => {
    const { gameId, people } = await runningGame(page, 'Anna');
    await openGame(page);
    await lift(page).click();
    await askButton(page).click();
    await lift(page).click();
    await context.setOffline(true);
    await card(page).getByRole('button', { name: 'Anfrage zurückziehen' }).click();
    await expect(card(page).getByRole('alert')).toHaveText(OFFLINE);
    await expect(card(page).getByText('Wartet auf Bestätigung', { exact: true })).toBeVisible();
    expect((await requestOf(gameId, people.Anna))?.status).toBe('open');
  });

  test('V31 der gewählte Zeuge ist inzwischen nicht mehr dabei: Meldung statt Anfrage', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Anna');
    await openGame(page);
    await lift(page).click();
    await card(page).getByLabel('Wer war dabei? (freiwillig)').selectOption('Ben');
    await people.Tom.client.rpc('remove_player', { game: gameId, player: people.Ben.id });
    await askButton(page).click();
    await expect(card(page).getByRole('alert')).toHaveText('Diese Person spielt nicht mehr mit.');
    expect(await requestOf(gameId, people.Anna)).toBeNull();
    // Danach steht Ben nicht mehr zur Auswahl, und fragen geht.
    await expect(card(page).getByRole('option')).toHaveText(['Keine Angabe', 'Tom', 'Carla']);
    await askButton(page).click();
    await expect(card(page)).toHaveCount(0);
    expect(await requestOf(gameId, people.Anna)).toMatchObject({ status: 'open', witness_id: null });
  });

  test('Tom entfernt Ben und öffnet dann ein Feld: Ben steht nicht mehr zur Auswahl', async ({ page }) => {
    await runningGame(page, 'Tom');
    await openGame(page);
    await openSettings(page);
    page.once('dialog', (dialog) => void dialog.accept());
    await page.getByRole('button', { name: 'Ben entfernen' }).click();
    await expect(page.getByRole('button', { name: 'Ben wieder zulassen' })).toBeVisible();
    await closeSettings(page);
    await lift(page).click();
    await expect(card(page).getByRole('option')).toHaveText(['Keine Angabe', 'Anna', 'Carla']);
  });
});

test.describe('nach dem Ende', () => {
  test('S27, V29, V30 in der Nachfrist wartet die Anfrage weiter, danach ist sie verfallen; neu fragen geht nicht', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Anna');
    await openGame(page);
    await lift(page).click();
    await askButton(page).click();
    await expect(lift(page)).toHaveAccessibleName(/wartet/);
    await people.Tom.client.rpc('end_game', { game: gameId });
    await openGame(page);
    await lift(page).click();
    await expect(card(page).getByText('Wartet auf Bestätigung', { exact: true })).toBeVisible();
    await expect(card(page).getByRole('button', { name: 'Anfrage zurückziehen' })).toBeVisible();
    // Zurück auf ein Ende von vorgestern: Die Nachfrist ist vorbei.
    await endGame(gameId, 2);
    await openGame(page);
    await expect(lift(page)).not.toHaveAccessibleName(/wartet/);
    await lift(page).click();
    await expect(card(page).getByText('Die Anfrage wurde nicht rechtzeitig bestätigt.')).toBeVisible();
    for (const name of [/bitten$/, 'Anfrage zurückziehen']) await expect(card(page).getByRole('button', { name })).toHaveCount(0);
  });

  test('S27 Ben bestätigt nach dem Ende von der Startseite aus', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Ben');
    await askAs(people.Anna, gameId);
    await people.Tom.client.rpc('end_game', { game: gameId });
    await page.reload();
    await toConfirm(page).getByRole('button', { name: 'Bestätigen' }).click();
    await expect(toConfirm(page)).toHaveCount(0);
    expect((await requestOf(gameId, people.Anna))?.status).toBe('confirmed');
  });
});

test.describe('Bitte bestätigen', () => {
  test('S21, S22 Ben sieht oben auf der Startseite zuerst die Anfrage, bei der er dabei war, und bestätigt sie', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Ben');
    await expect(toConfirm(page)).toHaveCount(0);
    await askAs(people.Carla, gameId);
    await askAs(people.Anna, gameId, people.Ben);
    await page.reload();
    const entries = toConfirm(page).getByRole('listitem');
    await expect(entries).toHaveCount(2);
    await expect(entries.nth(0)).toContainText(`Anna sagt: ‚${LIFT}‘ geschafft. Stimmt das?`);
    await expect(entries.nth(0).getByText('Skiurlaub 2027 · Du warst dabei', { exact: true })).toBeVisible();
    await expect(entries.nth(1)).toContainText(`Carla sagt: ‚${LIFT}‘ geschafft. Stimmt das?`);
    await expect(entries.nth(1).getByText('Skiurlaub 2027', { exact: true })).toBeVisible();
    await expect(entries.nth(1)).not.toContainText('Du warst dabei');
    // Über „Meine Spiele“.
    const [section, games] = [await toConfirm(page).boundingBox(), await page.getByText('Meine Spiele').boundingBox()];
    expect(section!.y).toBeLessThan(games!.y);
    await entries.nth(0).getByRole('button', { name: 'Bestätigen' }).click();
    await expect(entries).toHaveCount(1);
    await expect(entries).toContainText('Carla');
    expect((await requestOf(gameId, people.Anna))?.status).toBe('confirmed');
  });

  test('S23, G18 Ablehnen: zu langer Grund gibt eine Meldung, sonst ist die Anfrage weg und der Grund gespeichert', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Ben');
    await askAs(people.Anna, gameId);
    await page.reload();
    await toConfirm(page).getByRole('button', { name: 'Ablehnen' }).click();
    const reason = toConfirm(page).getByLabel('Grund (freiwillig)');
    // Wie am Handy Zeichen für Zeichen getippt; das Zurückkehren in die App lässt das Getippte stehen.
    await reason.pressSequentially('zweiter am ');
    await returnToApp(page);
    await reason.pressSequentially('Lift');
    await expect(reason).toHaveValue('zweiter am Lift');
    await reason.fill('x'.repeat(121));
    await toConfirm(page).getByRole('button', { name: 'Ablehnen' }).click();
    await expect(toConfirm(page).getByRole('alert')).toHaveText('Der Grund darf höchstens 120 Zeichen haben.');
    expect((await requestOf(gameId, people.Anna))?.status).toBe('open');
    await reason.fill('zweiter am Lift');
    await toConfirm(page).getByRole('button', { name: 'Ablehnen' }).click();
    await expect(toConfirm(page)).toHaveCount(0);
    expect(await requestOf(gameId, people.Anna)).toMatchObject({ status: 'rejected', reason: 'zweiter am Lift' });
  });

  test('Ablehnen lässt sich abbrechen', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Ben');
    await askAs(people.Anna, gameId);
    await page.reload();
    await toConfirm(page).getByRole('button', { name: 'Ablehnen' }).click();
    await toConfirm(page).getByRole('button', { name: 'Abbrechen' }).click();
    await expect(toConfirm(page).getByRole('button', { name: 'Bestätigen' })).toBeVisible();
    expect((await requestOf(gameId, people.Anna))?.status).toBe('open');
  });

  test('G15, G16 Carla war schneller bzw. Anna hat zurückgezogen: Meldung, die Anfrage verschwindet', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Ben');
    const first = await askAs(people.Anna, gameId);
    await page.reload();
    await expect(toConfirm(page).getByRole('listitem')).toHaveCount(1);
    await answerAs(people.Carla, first, true);
    await toConfirm(page).getByRole('button', { name: 'Bestätigen' }).click();
    await expect(toConfirm(page).getByRole('alert')).toHaveText('Carla hat schon bestätigt.');
    await expect(toConfirm(page).getByRole('listitem')).toHaveCount(0);
    const second = await askAs(people.Carla, gameId);
    await page.reload();
    await expect(toConfirm(page).getByRole('listitem')).toHaveCount(1);
    await people.Carla.client.rpc('withdraw_request', { request: second });
    await toConfirm(page).getByRole('button', { name: 'Bestätigen' }).click();
    await expect(toConfirm(page).getByRole('alert')).toHaveText('Die Anfrage wurde zurückgezogen.');
  });

  test('G17 ohne Netz beim Bestätigen und Ablehnen: Meldung, die Anfrage bleibt', async ({ page, context }) => {
    const { gameId, people } = await runningGame(page, 'Ben');
    await askAs(people.Anna, gameId);
    await page.reload();
    await expect(toConfirm(page)).toBeVisible();
    await context.setOffline(true);
    await toConfirm(page).getByRole('button', { name: 'Bestätigen' }).click();
    await expect(toConfirm(page).getByRole('alert')).toHaveText(OFFLINE);
    await toConfirm(page).getByRole('button', { name: 'Ablehnen' }).click();
    await toConfirm(page).getByRole('button', { name: 'Ablehnen' }).click();
    await expect(toConfirm(page).getByRole('alert')).toHaveText(OFFLINE);
    await expect(toConfirm(page).getByRole('listitem')).toHaveCount(1);
    expect((await requestOf(gameId, people.Anna))?.status).toBe('open');
  });

  test('im Spiel stehen die Anfragen auch; nach dem Bestätigen stimmt die Rangliste', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Ben');
    await askAs(people.Anna, gameId);
    await openGame(page);
    await unfoldRequests(page);
    await expect(toConfirm(page).getByRole('listitem')).toContainText(`Anna sagt: ‚${LIFT}‘ geschafft. Stimmt das?`);
    await expect(toConfirm(page)).not.toContainText('Skiurlaub 2027');
    // Eine neue Anfrage erscheint beim Zurückkehren in die App.
    await askAs(people.Carla, gameId);
    await returnToApp(page);
    await expect(toConfirm(page).getByRole('listitem')).toHaveCount(2);
    await toConfirm(page).getByRole('listitem').filter({ hasText: 'Anna' }).getByRole('button', { name: 'Bestätigen' }).click();
    await expect(toConfirm(page).getByRole('listitem')).toHaveCount(1);
    await openTab(page, 'Rangliste');
    await expect(page.getByRole('list', { name: 'Rangliste' }).getByRole('listitem').first()).toHaveText('1. Anna · 0 Bingos · 1 Feld');
  });
});

test.describe('Bitte bestätigen bei langsamem Netz', () => {
  // Am Service Worker vorbei; sonst sieht `page.route` die Anfragen nach dem Neuladen nicht.
  test.use({ serviceWorkers: 'block' });

  for (const place of ['auf der Startseite', 'im Spiel']) {
    test(`${place} taucht eine beantwortete Anfrage nicht wieder auf, wenn eine ältere Antwort erst danach eintrifft`, async ({ page }) => {
      const { gameId, people } = await runningGame(page, 'Ben');
      await askAs(people.Anna, gameId);
      if (place === 'im Spiel') {
        await openGame(page);
        await unfoldRequests(page);
      } else await page.reload();
      await expect(toConfirm(page).getByRole('listitem')).toHaveCount(1);
      // Langsames Netz: Das Neuladen beim Zurückkehren hat die Anfrage noch dabei und kommt erst nach dem Bestätigen an.
      let release = () => {};
      const answered = new Promise<void>((resolve) => (release = resolve));
      let fetched = () => {};
      const loaded = new Promise<void>((resolve) => (fetched = resolve));
      let delivered = () => {};
      const arrived = new Promise<void>((resolve) => (delivered = resolve));
      let held = false;
      await page.route(/\/rpc\/open_requests/, async (route) => {
        if (held) return route.continue();
        held = true;
        const response = await route.fetch();
        fetched();
        await answered;
        await route.fulfill({ response });
        delivered();
      });
      await returnToApp(page);
      await loaded;
      await toConfirm(page).getByRole('button', { name: 'Bestätigen' }).click();
      await expect(toConfirm(page)).toHaveCount(0);
      release();
      await arrived;
      // Kurz warten, damit die späte Antwort gezeichnet wäre; auf etwas, das nicht erscheint, lässt sich nicht warten.
      await page.waitForTimeout(500);
      await expect(toConfirm(page)).toHaveCount(0);
    });
  }
});

test.describe('Neu seit deinem letzten Besuch', () => {
  test('S28 Annas Bingo steht oben, auch nach einem Blick ins Spiel; beim nächsten Öffnen nicht mehr', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Ben');
    const before = await visitNoted(people.Ben);
    await expect(newBingos(page)).toHaveCount(0);
    await checkFor(gameId, people.Anna, [7, 8, 9]);
    await checkFor(gameId, people.Ben, [4, 5, 6]);
    await page.reload();
    await expect(newBingos(page).getByRole('listitem')).toHaveText(['Anna hat ein Bingo · Skiurlaub 2027']);
    await page.getByRole('button', { name: /^Skiurlaub 2027/ }).click();
    await expect(page.getByTestId('brett')).toBeVisible();
    await page.getByRole('button', { name: 'Zurück' }).click();
    await expect(newBingos(page).getByRole('listitem')).toHaveCount(1);
    await visitNoted(people.Ben, before);
    await page.reload();
    await expect(page.getByRole('button', { name: /^Skiurlaub 2027/ })).toBeVisible();
    await expect(newBingos(page)).toHaveCount(0);
  });

  test('S28 beim Zurückkehren in die App: neues Bingo erscheint, beim übernächsten Mal ist es weg', async ({ page }) => {
    const { gameId, people } = await runningGame(page, 'Ben');
    await visitNoted(people.Ben);
    await checkFor(gameId, people.Anna, [7, 8, 9]);
    await returnToApp(page);
    await expect(newBingos(page).getByRole('listitem')).toHaveText(['Anna hat ein Bingo · Skiurlaub 2027']);
    await expect
      .poll(async () => {
        await returnToApp(page);
        return newBingos(page).count();
      })
      .toBe(0);
  });
});
