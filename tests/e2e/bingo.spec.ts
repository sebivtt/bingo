// Bingo, Gewinner, Rangliste und Spielende (Issue #7, Szenarien S10, S12, S16, S18–S20, V20, V22, G12), in iPhone-Größe
// mit WebKit gegen die lokale Supabase. Tom, Anna, Ben, alle Adressen und Aufgaben sind erfunden.
// Der mit `@chromium` markierte Test läuft zusätzlich mit Chromium in Android-Größe (Issue #90).
import { expect, test, type Page } from '@playwright/test';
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
  startGame,
  uniqueEmail,
} from '../support/local-supabase';
import { openTab } from '../support/tabs';
import { closeSettings, openSettings } from '../support/settings';

const OFFLINE = 'Keine Verbindung. Versuch es gleich noch einmal.';

/** Meldet ein neues Konto mit Namen an und liefert seine Kennung; danach ist „Meine Spiele“ zu sehen. */
async function signIn(page: Page, name: string): Promise<string> {
  const email = uniqueEmail(name.toLowerCase());
  const id = await createAccount(email, name);
  await page.goto('/');
  await page.getByLabel('Deine Mail-Adresse').fill(email);
  await page.getByRole('button', { name: 'Code schicken' }).click();
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(email)).code);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await expect(page.getByRole('heading', { name: `Hallo ${name}`, exact: true })).toBeVisible();
  return id;
}

/** Das Spiel in „Meine Spiele“; der Titel steht seit #8 auch in „Neu seit deinem letzten Besuch“, dort ohne Knopf. */
const entry = (page: Page) =>
  page.getByRole('listitem').filter({ hasText: 'Skiurlaub 2027' }).filter({ has: page.getByRole('button') });

async function openGame(page: Page) {
  await page.reload();
  await entry(page).getByRole('button').click();
  await expect(page.getByTestId('brett')).toBeVisible();
}

/** Laufendes 3×3-Spiel von Tom mit Anna und Ben; angemeldet ist `me`. Ohne eigene Anordnung liegt Aufgabe 1 oben links. */
async function runningGame(page: Page, me: 'Tom' | 'Anna') {
  const other = me === 'Tom' ? 'Anna' : 'Tom';
  const mine = await signIn(page, me);
  const others = await createAccount(uniqueEmail(other.toLowerCase()), other);
  const benId = await createAccount(uniqueEmail('ben'), 'Ben');
  const [tomId, annaId] = me === 'Tom' ? [mine, others] : [others, mine];
  const gameId = await createGameFor(tomId, { size: 3, shuffle_per_player: false });
  await addTasks(gameId, fullBoard(3));
  await addPlayer(gameId, annaId);
  await addPlayer(gameId, benId);
  await startGame(gameId);
  return { gameId, tomId, annaId, benId };
}

/** Hakt für jemanden direkt in der Datenbank ab, als hätte er es auf seinem Handy getan. */
async function checkFor(gameId: string, userId: string, cells: number[]) {
  const texts = cells.map((cell) => `Aufgabe ${cell}`);
  const { data } = await adminClient().from('tasks').select('id').eq('game_id', gameId).in('text', texts);
  const { error } = await adminClient()
    .from('board_cells')
    .update({ checked_at: new Date().toISOString() })
    .eq('user_id', userId)
    .in('task_id', (data as { id: string }[]).map((row) => row.id));
  if (error) throw error;
}

const cell = (page: Page, number: number) => page.getByTestId('brett').getByRole('button', { name: `Aufgabe ${number}` });
const card = (page: Page) => page.getByRole('dialog');
const ranking = (page: Page) => page.getByRole('list', { name: 'Rangliste' }).getByRole('listitem');
const returnToApp = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

async function endedAt(gameId: string): Promise<string | null> {
  const { data } = await adminClient().from('games').select('ended_at').eq('id', gameId).single();
  return (data as { ended_at: string | null }).ended_at;
}

test.describe('Bingo und Rangliste', () => {
  test('S10 Annas Haken schließt eine Reihe: „Bingo!“, Reihe hervorgehoben, „Anna hat das erste Bingo!“, Platz 1', async ({ page }) => {
    const { gameId, annaId } = await runningGame(page, 'Anna');
    await checkFor(gameId, annaId, [4, 5]);
    await openGame(page);
    await expect(page.getByText(/hat gewonnen|erste Bingo/)).toHaveCount(0);
    await openTab(page, 'Rangliste');
    await expect(ranking(page)).toHaveText(['1. Anna · 0 Bingos · 2 Felder', '2. Tom · 0 Bingos · 0 Felder', '2. Ben · 0 Bingos · 0 Felder']);
    await openTab(page, 'Brett');
    await cell(page, 6).click();
    await card(page).getByRole('button', { name: 'Erledigt' }).click();
    await expect(page.getByText('Bingo!', { exact: true })).toBeVisible();
    await expect(page.getByText('Anna hat das erste Bingo! Das Spiel läuft weiter.')).toBeVisible();
    await openTab(page, 'Rangliste');
    await expect(ranking(page).first()).toHaveText('1. Anna · 1 Bingo · 3 Felder');
    await openTab(page, 'Brett');
    for (const number of [4, 5, 6]) await expect(cell(page, number)).toHaveAccessibleName(/erledigt, Bingo/);
    await expect(cell(page, 1)).not.toHaveAccessibleName(/Bingo/);
    // Nur kurz, und nicht noch einmal beim Öffnen.
    await expect(page.getByText('Bingo!', { exact: true })).toHaveCount(0);
    await openGame(page);
    await expect(page.getByText('Anna hat das erste Bingo! Das Spiel läuft weiter.')).toBeVisible();
    await expect(page.getByText('Bingo!', { exact: true })).toHaveCount(0);
  });

  test('S10 ein Haken ohne volle Reihe zeigt kein „Bingo!“, zählt aber in der Rangliste', async ({ page }) => {
    await runningGame(page, 'Anna');
    await openGame(page);
    await cell(page, 1).click();
    await card(page).getByRole('button', { name: 'Erledigt' }).click();
    await expect(card(page)).toHaveCount(0);
    await expect(page.getByText('Bingo!', { exact: true })).toHaveCount(0);
    await openTab(page, 'Rangliste');
    await expect(ranking(page).first()).toHaveText('1. Anna · 0 Bingos · 1 Feld');
  });

  test('S12 Anna nimmt einen Haken zurück: Ben ist Gewinner', async ({ page }) => {
    const { gameId, annaId, benId } = await runningGame(page, 'Anna');
    await checkFor(gameId, annaId, [1, 2, 3]);
    await checkFor(gameId, benId, [1, 2, 3]);
    await openGame(page);
    await expect(page.getByText('Anna hat das erste Bingo! Das Spiel läuft weiter.')).toBeVisible();
    await cell(page, 2).click();
    await card(page).getByRole('button', { name: 'Doch nicht erledigt' }).click();
    await card(page).getByRole('button', { name: 'Zurücknehmen' }).click();
    await expect(page.getByText('Ben hat das erste Bingo! Das Spiel läuft weiter.')).toBeVisible();
    await expect(cell(page, 1)).not.toHaveAccessibleName(/Bingo/);
  });

  test('S11 beim Zurückkehren in die App steht Bens Bingo da; ein Tipp auf seinen Namen öffnet sein Brett', async ({ page }) => {
    const { gameId, benId } = await runningGame(page, 'Anna');
    await openGame(page);
    await checkFor(gameId, benId, [1, 5, 9]);
    await returnToApp(page);
    await expect(page.getByText('Ben hat das erste Bingo! Das Spiel läuft weiter.')).toBeVisible();
    await openTab(page, 'Rangliste');
    await expect(ranking(page).filter({ hasText: 'Anna' })).toBeVisible();
    await expect(ranking(page).filter({ hasText: 'Anna' }).getByRole('button')).toHaveCount(0);
    await ranking(page).getByRole('button', { name: 'Ben' }).click();
    await expect(page.getByRole('heading', { name: 'Brett von Ben' })).toBeVisible();
    await expect(page.getByText('3 von 9 erledigt')).toBeVisible();
  });

  test('#90 S2, S3 „Zurück“ von Bens Brett führt zur Spielseite; danach öffnet sich Toms Brett, oben beginnend', {
    tag: '@chromium',
  }, async ({ page }) => {
    await runningGame(page, 'Anna');
    await openGame(page);
    await openTab(page, 'Rangliste');
    // Niedriger Bildschirm, damit es auch in der kurzen Rangliste etwas zu schieben gibt.
    await page.setViewportSize({ width: 390, height: 400 });
    for (const name of ['Ben', 'Tom']) {
      const player = ranking(page).getByRole('button', { name });
      await expect(player).toBeVisible();
      // Von ganz unten aus. Geprüft wird das Ergebnis, nicht die Codezeile: Hier landet der Browser auch ohne sie oben,
      // weil das andere Brett beim Laden kurz niedriger ist.
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
      await player.click();
      await expect(page.getByRole('heading', { name: `Brett von ${name}` })).toBeVisible();
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
      await page.getByRole('button', { name: 'Zurück' }).click();
      await expect(ranking(page).first()).toBeVisible();
    }
  });

  test('S19 Tom entfernt den Gewinner Ben: Rangliste und Gewinner ohne ihn', async ({ page }) => {
    const { gameId, annaId, benId } = await runningGame(page, 'Tom');
    await checkFor(gameId, benId, [1, 2, 3]);
    await checkFor(gameId, annaId, [1, 2, 3]);
    await openGame(page);
    await expect(page.getByText('Ben hat das erste Bingo! Das Spiel läuft weiter.')).toBeVisible();
    await openSettings(page);
    page.once('dialog', (dialog) => void dialog.accept());
    await page.getByRole('button', { name: 'Ben entfernen' }).click();
    await expect(page.getByRole('button', { name: 'Ben wieder zulassen' })).toBeVisible();
    await closeSettings(page);
    await expect(page.getByText('Anna hat das erste Bingo! Das Spiel läuft weiter.')).toBeVisible();
    await openTab(page, 'Rangliste');
    await expect(ranking(page)).toHaveText([/Anna/, /Tom/]);
  });

  test('die Rangliste passt auch mit langen Namen ohne seitliches Scrollen', async ({ page }) => {
    const { gameId } = await runningGame(page, 'Anna');
    await addPlayer(gameId, await createAccount(uniqueEmail('lang'), 'Maximiliane-Alexandra-Sophie'));
    await openGame(page);
    await openTab(page, 'Rangliste');
    await expect(ranking(page)).toHaveCount(4);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

test.describe('Spielende', () => {
  test('S16 Tom beendet mit Rückfrage; „Abbrechen“ ändert nichts, danach Hinweis zur Nachfrist', async ({ page }) => {
    const { gameId } = await runningGame(page, 'Tom');
    await openGame(page);
    await openSettings(page);
    await page.getByRole('button', { name: 'Spiel beenden' }).click();
    await expect(card(page)).toContainText('‚Skiurlaub 2027‘ jetzt beenden? Danach lässt sich nichts mehr abhaken.');
    await card(page).getByRole('button', { name: 'Abbrechen' }).click();
    await expect(card(page)).toBeHidden();
    expect(await endedAt(gameId)).toBeNull();
    await page.getByRole('button', { name: 'Spiel beenden' }).click();
    await card(page).getByRole('button', { name: 'Beenden' }).click();
    await expect(page.getByText(
      /^Spiel beendet\. Bis (morgen|heute) 12:00 Uhr können noch Haken vom Berg eintreffen; die Rangliste ist so lange vorläufig\.$/,
    )).toBeVisible();
    await expect(page.getByRole('button', { name: 'Spiel beenden' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Endstand' })).toHaveCount(0);
    expect(await endedAt(gameId)).not.toBeNull();
    // V22
    await cell(page, 1).click();
    await expect(card(page)).toContainText('Das Spiel ist vorbei.');
    await expect(card(page).getByRole('button', { name: 'Erledigt' })).toHaveCount(0);
  });

  test('G12 ohne Netz bei „Beenden“: Meldung, das Spiel läuft weiter', async ({ page, context }) => {
    const { gameId } = await runningGame(page, 'Tom');
    await openGame(page);
    await openSettings(page);
    await page.getByRole('button', { name: 'Spiel beenden' }).click();
    await context.setOffline(true);
    await card(page).getByRole('button', { name: 'Beenden' }).click();
    await expect(card(page).getByRole('alert')).toHaveText(OFFLINE);
    await context.setOffline(false);
    await card(page).getByRole('button', { name: 'Abbrechen' }).click();
    await expect(page.getByRole('button', { name: 'Spiel beenden' })).toBeVisible();
    expect(await endedAt(gameId)).toBeNull();
  });

  test('V20 Anna sieht kein „Spiel beenden“; beendet Tom, sieht sie es beim Zurückkehren in die App', async ({ page }) => {
    const { gameId } = await runningGame(page, 'Anna');
    await openGame(page);
    await openSettings(page);
    await expect(page.getByRole('button', { name: 'Spiel beenden' })).toHaveCount(0);
    await adminClient().from('games').update({ ended_at: new Date().toISOString() }).eq('id', gameId);
    await returnToApp(page);
    await expect(page.getByText(/^Spiel beendet\./)).toBeVisible();
    await openSettings(page);
    await expect(page.getByRole('button', { name: 'Austreten' })).toHaveCount(0);
  });

  test('G13 beendet Tom, während Anna die Karte offen hat: „Das Spiel ist vorbei.“, kein Haken', async ({ page }) => {
    const { gameId } = await runningGame(page, 'Anna');
    await openGame(page);
    await cell(page, 1).click();
    await adminClient().from('games').update({ ended_at: new Date().toISOString() }).eq('id', gameId);
    await card(page).getByRole('button', { name: 'Erledigt' }).click();
    await expect(card(page).getByRole('alert')).toHaveText('Das Spiel ist vorbei.');
  });

  test('S16, S20 nach der Nachfrist „Endstand“ mit Gewinnerin, in „Meine Spiele“ „Gewonnen: Anna“', async ({ page }) => {
    const { gameId, annaId } = await runningGame(page, 'Tom');
    await checkFor(gameId, annaId, [1, 2, 3]);
    await endGame(gameId, 2);
    await page.reload();
    await expect(entry(page)).toContainText('Beendet · Gewonnen: Anna');
    await openGame(page);
    await expect(page.getByRole('heading', { name: 'Endstand' })).toBeVisible();
    await expect(page.getByText('Anna hat gewonnen!')).toBeVisible();
    await expect(page.getByText(/^Spiel beendet\./)).toHaveCount(0);
  });

  test('S18 ohne Bingo: „Kein Bingo – Sieger nach Punkten: Anna“, auch in „Meine Spiele“', async ({ page }) => {
    const { gameId, annaId } = await runningGame(page, 'Tom');
    await checkFor(gameId, annaId, [1, 2]);
    await endGame(gameId, 2);
    await page.reload();
    await expect(entry(page)).toContainText('Beendet · Sieger nach Punkten: Anna');
    await openGame(page);
    await expect(page.getByRole('heading', { name: 'Endstand' })).toBeVisible();
    await expect(page.getByText('Kein Bingo – Sieger nach Punkten: Anna')).toBeVisible();
  });
});

test.describe('Befunde der unabhängigen Prüfung', () => {
  /** Setzt das Enddatum direkt, auch in die Vergangenheit, was die Datenbank sonst zu Recht ablehnt (nur lokal). */
  async function setEndDate(gameId: string, endsOn: string) {
    const client = new pg.Client({ connectionString: localSupabase().DB_URL });
    await client.connect();
    await client.query('begin; set local session_replication_role = replica');
    await client.query('update public.games set ends_on = $2 where id = $1', [gameId, endsOn]);
    await client.query('commit');
    await client.end();
  }

  test('Befund 2: das Enddatum vergeht bei offener App: beim Zurückkehren kein „Spiel beenden“ und kein Einladen mehr', async ({
    page,
  }) => {
    const { gameId } = await runningGame(page, 'Tom');
    await setEndDate(gameId, berlinDate());
    await openGame(page);
    await openSettings(page);
    await expect(page.getByRole('button', { name: 'Spiel beenden' })).toBeVisible();
    // Statt der Uhr rückt das Enddatum einen Tag zurück: Mit verstellter Uhr erneuert sich die Anmeldung, und das zeichnet
    // die Seite nebenbei neu; der Fehler bliebe dann unentdeckt.
    await setEndDate(gameId, berlinDate(-1));
    await returnToApp(page);
    await expect(page.getByRole('button', { name: 'Spiel beenden' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Ben entfernen' })).toHaveCount(0);
    await expect(page.getByText('Titel: Skiurlaub 2027', { exact: true })).toBeVisible();
  });

  test('Befund 4: beendet Tom, während Anna „Meine Spiele“ offen hat, steht beim Zurückkehren die Gewinnerin da', async ({
    page,
    context,
  }) => {
    const { gameId, annaId } = await runningGame(page, 'Anna');
    await page.reload();
    await expect(entry(page)).toContainText('Läuft');
    await checkFor(gameId, annaId, [1, 2, 3]);
    await adminClient().from('games').update({ ended_at: new Date().toISOString() }).eq('id', gameId);
    // Ohne Netz bleibt die Liste stehen, wie sie ist.
    await context.setOffline(true);
    await returnToApp(page);
    await expect(entry(page)).toContainText('Läuft');
    await context.setOffline(false);
    await returnToApp(page);
    await expect(entry(page)).toContainText('Beendet · Gewonnen: Anna');
  });
});
