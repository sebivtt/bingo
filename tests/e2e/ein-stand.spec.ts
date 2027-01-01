// Die ganze Spielseite zeigt, was gespeichert ist (Issue #185, Szenarien S166–S172, V102–V105, G177–G183), in
// iPhone-Größe mit WebKit gegen die lokale Supabase. Tom (Ersteller), Ben, Carla, alle Adressen, Aufgaben und Fotos sind erfunden.
import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { addPlayer, adminClient, fullBoard } from '../support/local-supabase';
import { cameraPhoto } from '../support/photo';
import { closeSettings, openSettings } from '../support/settings';
import {
  alert,
  button,
  cell,
  cells,
  dialog,
  gameEntry,
  heading,
  holdReads,
  must,
  openGame,
  playerList,
  returnToApp,
  runningGame,
  storedTask,
  taskId,
  taskText,
  test,
  type OpenGame,
} from '../support/stand';
import { openTab } from '../support/tabs';

const REMOVED = 'Du wurdest aus diesem Spiel entfernt.';
const GAME_OVER = 'Das Spiel ist vorbei.';
const TAKEN = 'Auf diesem Feld steht inzwischen eine andere Aufgabe.';
const CELL_GONE = 'Dieses Feld gibt es nicht mehr. Das Brett ist jetzt kleiner.';
const BOARD_READS = /\/rest\/v1\/(tasks|board_cells|evidence)\?/;

/** Ben hakt auf seinem Handy eine Aufgabe ab. */
const benChecks = async ({ gameId, people }: OpenGame, text = 'Aufgabe 1') =>
  must(people.Ben.ipad.rpc('check_cell', { task: await taskId(gameId, text) }));

/** Tom löscht am iPad die Aufgabe auf einem Feld. */
const clearOnIpad = async ({ gameId, people }: OpenGame, text: string) =>
  must(people.Tom.ipad.from('tasks').delete().eq('game_id', gameId).eq('text', text).select('id').single());

const addOnIpad = ({ gameId, people }: OpenGame, row: number, column: number, text: string) =>
  must(people.Tom.ipad.from('tasks').insert({ game_id: gameId, row_index: row, column_index: column, text, proof_types: ['none'] }));

const correctOnIpad = async ({ gameId, people }: OpenGame, text: string, next: string) =>
  must(people.Tom.ipad.from('tasks').update({ text: next }).eq('id', await taskId(gameId, text)));

const resizeOnIpad = ({ gameId, people }: OpenGame, size: number) => must(people.Tom.ipad.from('games').update({ size }).eq('id', gameId));

const ranking = (page: Page) => page.getByRole('list', { name: 'Rangliste' });

test.describe('nach dem Zurückkehren zeigt die Seite, was anderswo geschah', () => {
  test('S166 Ben ist beigetreten: Er steht unter „Mitspieler“', async ({ page }) => {
    const game = await openGame(page, { players: [] });
    await expect(playerList(page)).toHaveText('Tom');
    await addPlayer(game.gameId, game.people.Ben.id);
    await returnToApp(page);
    await expect(playerList(page)).toContainText('Ben');
  });

  test('S167 Link auf dem iPad erneuert: Das Handy zeigt und kopiert den neuen', async ({ page }) => {
    await page.addInitScript(() => {
      const copied: string[] = [];
      Object.assign(window, { copied });
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: (text: string) => (copied.push(text), Promise.resolve()) },
      });
    });
    const { gameId, people } = await openGame(page);
    const code = page.locator('.invite-code').filter({ visible: true });
    await expect(code).not.toBeEmpty();
    const { data, error } = await people.Tom.ipad.rpc('renew_invite', { game: gameId });
    if (error) throw error;
    await returnToApp(page);
    await expect(code).toHaveText(data as string);
    await button(page, 'Link kopieren').click();
    const copied = await page.evaluate(() => (window as unknown as { copied: string[] }).copied);
    expect(copied).toEqual([expect.stringContaining(data as string)]);
  });

  test('S170 eine Mitteilung auf dem iPad umgestellt: Der Schalter zeigt es', async ({ page }) => {
    const { gameId, people } = await openGame(page);
    await openSettings(page);
    const start = page.getByRole('switch', { name: 'Spielstart' });
    await expect(start).toBeChecked();
    await must(people.Tom.ipad.from('notification_settings').upsert({ game_id: gameId, user_id: people.Tom.id, on_start: false }));
    await returnToApp(page);
    await expect(start).not.toBeChecked();
  });

  test('S170 nur die Antwort auf das Umstellen ging verloren: Der Schalter zeigt danach, was gespeichert ist', async ({ page }) => {
    await openGame(page);
    await openSettings(page);
    const start = page.getByRole('switch', { name: 'Spielstart' });
    await page.route(
      /\/rest\/v1\/notification_settings/,
      async (route) => {
        expect((await route.fetch()).ok()).toBe(true);
        await route.abort('connectionfailed');
      },
      { times: 1 },
    );
    await start.click();
    await expect(alert(page)).toBeVisible();
    await returnToApp(page);
    await expect(start).not.toBeChecked();
  });
});

test.describe('S168 eine ältere Antwort ersetzt nie etwas Neueres', () => {
  test('Haken zurücknehmen gleich nach dem Zurückkehren: Das Feld bleibt offen', async ({ page }) => {
    const { gameId, people } = await openGame(page, { started: true });
    await must(people.Tom.ipad.rpc('check_cell', { task: await taskId(gameId, 'Aufgabe 1') }));
    await returnToApp(page);
    await expect(page.getByText('1 von 9 erledigt')).toBeVisible();
    await page.waitForTimeout(500);
    const reads = await holdReads(page, BOARD_READS);
    await returnToApp(page);
    await reads.read();
    await page.waitForTimeout(300);
    reads.letLaterPass();
    await cell(page, 1).click();
    await button(page, 'Doch nicht erledigt').click();
    await button(page, 'Zurücknehmen').click();
    await expect(page.getByText('0 von 9 erledigt')).toBeVisible();
    await reads.release();
    await expect(page.getByText('0 von 9 erledigt')).toBeVisible();
    await page.waitForTimeout(500);
    await expect(page.getByText('0 von 9 erledigt')).toBeVisible();
  });

  for (const started of [false, true]) {
    test(`Aufgabe ${started ? 'nach dem Start korrigieren' : 'vor dem Start ändern'}: Der neue Text bleibt`, async ({ page }) => {
      await openGame(page, { started });
      await expect(cell(page, 1)).toContainText('Aufgabe 1');
      await page.waitForTimeout(500);
      const reads = await holdReads(page, BOARD_READS);
      await returnToApp(page);
      await reads.read();
      await page.waitForTimeout(300);
      reads.letLaterPass();
      await cell(page, 1).click();
      if (started) await button(page, 'Aufgabe korrigieren').click();
      await taskText(page).fill('Kopfstand mit Skiern');
      await button(page, 'Speichern').click();
      await expect(dialog(page)).toHaveCount(0);
      await expect(cell(page, 1)).toContainText('Kopfstand mit Skiern');
      await reads.release();
      await page.waitForTimeout(500);
      await expect(cell(page, 1)).toContainText('Kopfstand mit Skiern');
    });
  }

  test('Foto ersetzen und löschen: Das neue bleibt, und nach dem Löschen ist das Feld offen', async ({ page }) => {
    const tasks = fullBoard(3, { keyword: false });
    tasks[0] = { ...tasks[0]!, proof_types: ['photo'] };
    const { gameId } = await openGame(page, { started: true, tasks });
    const stored = async () => {
      const { data } = await adminClient().from('evidence').select('path').eq('game_id', gameId).maybeSingle();
      return (data as { path: string } | null)?.path ?? null;
    };
    const choose = async (name: string, color: string) => {
      const chooser = page.waitForEvent('filechooser');
      await button(page, name).click();
      await (await chooser).setFiles({ name: 'foto.jpg', mimeType: 'image/jpeg', buffer: await cameraPhoto(page, color, 600, 450) });
    };
    await cell(page, 1).click();
    await choose('Foto hinzufügen', 'seagreen');
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByText('1 von 9 erledigt')).toBeVisible();
    const before = (await stored())!;
    await page.waitForTimeout(500);

    // `route.fetch` liest hier, solange noch das alte Foto gilt.
    const old = await holdReads(page, BOARD_READS);
    await returnToApp(page);
    await old.read();
    await page.waitForTimeout(300);
    old.letLaterPass();
    await cell(page, 1).click();
    await choose('Foto ersetzen', 'darkorange');
    await expect(dialog(page)).toHaveCount(0);
    const after = (await stored())!;
    expect(after).not.toBe(before);
    // Nach der alten Antwort darf niemand mehr nach dem gelöschten Foto fragen.
    await old.release();
    await page.waitForTimeout(500);
    await cell(page, 1).click();
    await expect(dialog(page).getByRole('img')).toHaveAttribute('src', new RegExp(after.split('/').at(-1)!));
    await button(page, 'Schließen').click();

    const older = await holdReads(page, BOARD_READS);
    await returnToApp(page);
    await older.read();
    await page.waitForTimeout(300);
    older.letLaterPass();
    await cell(page, 1).click();
    await button(page, 'Doch nicht erledigt').click();
    await button(page, 'Löschen').click();
    await expect(page.getByText('0 von 9 erledigt')).toBeVisible();
    await older.release();
    await page.waitForTimeout(500);
    await expect(page.getByText('0 von 9 erledigt')).toBeVisible();
    expect(await stored()).toBeNull();
  });
});

test('S169 „Wieder zulassen“, obwohl Ben über das iPad schon zugelassen und wieder dabei ist: Er steht unter „Mitspieler“', async ({ page }) => {
  const { gameId, people } = await openGame(page, { players: ['Carla'] });
  await must(adminClient().from('removed_players').insert({ game_id: gameId, user_id: people.Ben.id }));
  await returnToApp(page);
  await openSettings(page);
  // Falls die Seite beim Zurückkehren (noch) nicht nachlädt: neu öffnen, damit Ben unter „Entfernt“ steht.
  if (!(await button(page, 'Ben wieder zulassen').isVisible())) {
    await page.reload();
    await gameEntry(page).click();
    await openSettings(page);
  }
  await expect(button(page, 'Ben wieder zulassen')).toBeVisible();
  await must(people.Tom.ipad.rpc('readmit_player', { game: gameId, player: people.Ben.id }));
  await addPlayer(gameId, people.Ben.id);
  await button(page, 'Ben wieder zulassen').click();
  await expect(playerList(page).filter({ visible: true })).toContainText('Ben');
  await expect(playerList(page, 'Entfernt')).toHaveCount(0);
  await expect(alert(page)).toHaveCount(0);
});

test.describe('S171 im offenen Fenster nichts geändert: „Speichern“ lässt den Text vom iPad stehen', () => {
  for (const started of [true, false]) {
    test(started ? 'nach dem Start' : 'vor dem Start', async ({ page }) => {
      const game = await openGame(page, { started });
      await cell(page, 1).click();
      if (started) await button(page, 'Aufgabe korrigieren').click();
      await expect(taskText(page)).toHaveValue('Aufgabe 1');
      await correctOnIpad(game, 'Aufgabe 1', 'Neu vom iPad');
      await button(page, 'Speichern').click();
      await expect(dialog(page)).toHaveCount(0);
      await page.waitForTimeout(500);
      expect(await storedTask(game.gameId, 0, 0)).toBe('Neu vom iPad');
      await returnToApp(page);
      await expect(cell(page, 1)).toContainText('Neu vom iPad');
    });
  }

  test('nur den Nachweis geändert: Der Text vom iPad bleibt ebenfalls', async ({ page }) => {
    const game = await openGame(page);
    await cell(page, 1).click();
    await dialog(page).getByLabel('Foto', { exact: true }).check();
    await correctOnIpad(game, 'Aufgabe 1', 'Neu vom iPad');
    await button(page, 'Speichern').click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(cell(page, 1)).toContainText('Neu vom iPad');
    const { data } = await adminClient().from('tasks').select('text, proof_types').eq('game_id', game.gameId).eq('text', 'Neu vom iPad');
    expect(data).toEqual([{ text: 'Neu vom iPad', proof_types: ['photo'] }]);
  });
});

test.describe('S172 beim Antippen eines Reiters sieht die Seite nach', () => {
  test('„Rangliste“, „Verlauf“ und „Brett“ zeigen kurz darauf den neuen Stand, ohne Ladeanzeige', async ({ page }) => {
    const game = await openGame(page, { me: 'Carla', players: ['Ben', 'Carla'], started: true });
    await expect(runningGame(page)).toBeVisible();
    await benChecks(game, 'Aufgabe 1');
    await openTab(page, 'Rangliste');
    await expect(ranking(page)).toBeVisible();
    await expect(page.locator('[aria-busy]')).toHaveCount(0);
    await expect(ranking(page).getByRole('listitem').filter({ hasText: 'Ben' })).toContainText('1 Feld');

    await benChecks(game, 'Aufgabe 2');
    await openTab(page, 'Verlauf');
    await expect(page.getByText('Ben hat ‚Aufgabe 2‘ geschafft')).toBeVisible();

    await correctOnIpad(game, 'Aufgabe 3', 'Neu vom iPad');
    await openTab(page, 'Brett');
    await expect(cell(page, 3)).toContainText('Neu vom iPad');
  });

  test('der Reiter erscheint sofort mit dem bekannten Stand, auch wenn die Antwort dauert', async ({ page }) => {
    const game = await openGame(page, { me: 'Carla', players: ['Ben', 'Carla'], started: true });
    await expect(runningGame(page)).toBeVisible();
    await page.waitForTimeout(500);
    await benChecks(game);
    const reads = await holdReads(page, /\/rest\/v1\/rpc\/leaderboard/);
    await openTab(page, 'Rangliste');
    await expect(ranking(page).getByRole('listitem').filter({ hasText: 'Ben' })).toContainText('0 Felder');
    await expect(page.locator('[aria-busy]')).toHaveCount(0);
    await reads.read();
    await reads.release();
    await expect(ranking(page).getByRole('listitem').filter({ hasText: 'Ben' })).toContainText('1 Feld');
  });

  test('G180 ohne Netz bleibt der bekannte Stand; ist es zurück, stimmt er von selbst', async ({ page, context }) => {
    const game = await openGame(page, { me: 'Carla', players: ['Ben', 'Carla'], started: true });
    await expect(runningGame(page)).toBeVisible();
    await page.waitForTimeout(500);
    await context.setOffline(true);
    await benChecks(game);
    await openTab(page, 'Rangliste');
    await expect(ranking(page).getByRole('listitem').filter({ hasText: 'Ben' })).toContainText('0 Felder');
    await expect(page.getByText(/^Ohne Netz · /).filter({ visible: true })).toBeVisible();
    await context.setOffline(false);
    await expect(ranking(page).getByRole('listitem').filter({ hasText: 'Ben' })).toContainText('1 Feld');
    await expect(alert(page)).toHaveCount(0);
  });

  test('G181 schnell hin und her: Es gilt die neueste Antwort, auch wenn eine ältere später kommt', async ({ page }) => {
    const game = await openGame(page, { me: 'Carla', players: ['Ben', 'Carla'], started: true });
    await expect(runningGame(page)).toBeVisible();
    await page.waitForTimeout(500);
    const reads = await holdReads(page, /\/rest\/v1\/rpc\/leaderboard/);
    await openTab(page, 'Rangliste');
    await reads.read();
    reads.letLaterPass();
    await benChecks(game);
    await openTab(page, 'Verlauf');
    await openTab(page, 'Rangliste');
    const ben = ranking(page).getByRole('listitem').filter({ hasText: 'Ben' });
    await expect(ben).toContainText('1 Feld');
    await reads.release();
    await expect(ben).toContainText('1 Feld');
  });

  test('V105 ohne Tippen und ohne Zurückkehren fragt die offene Seite nichts nach', async ({ page }) => {
    await page.clock.install();
    await openGame(page, { me: 'Carla', players: ['Ben', 'Carla'], started: true });
    await expect(runningGame(page)).toBeVisible();
    await page.waitForTimeout(1500);
    const asked: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/rest/v1/')) asked.push(request.url());
    });
    for (let minute = 0; minute < 10; minute += 1) await page.clock.runFor(60_000);
    await page.waitForTimeout(500);
    expect(asked).toEqual([]);
  });
});

test.describe('nicht mehr dabei, schon vorbei oder unvollständig: Die Datenbank lehnt ab, und die Seite zeigt warum', () => {
  test('V102 Ben wurde entfernt und hakt ab: „Meine Spiele“ mit der Meldung', async ({ page }) => {
    const { gameId, people } = await openGame(page, { me: 'Ben', started: true });
    await cell(page, 1).click();
    await must(people.Tom.ipad.rpc('remove_player', { game: gameId, player: people.Ben.id }));
    await button(page, 'Erledigt').click();
    await expect(heading(page, 'Hallo Ben')).toBeVisible();
    await expect(alert(page)).toContainText(REMOVED);
    await expect(gameEntry(page)).toHaveCount(0);
    await expect(page.getByText('Freifeld')).toHaveCount(0);
    const { data } = await adminClient().from('board_cells').select('checked_at').eq('game_id', gameId).eq('user_id', people.Ben.id);
    expect(data).toEqual([]);
  });

  test('V102 dasselbe beim Umstellen einer Mitteilung und beim Antippen eines Reiters', async ({ page }) => {
    const { gameId, people } = await openGame(page, { me: 'Ben', started: true });
    await openSettings(page);
    await must(people.Tom.ipad.rpc('remove_player', { game: gameId, player: people.Ben.id }));
    await page.getByRole('switch', { name: 'Spielstart' }).click();
    await expect(heading(page, 'Hallo Ben')).toBeVisible();
    await expect(alert(page)).toContainText(REMOVED);

    await must(people.Tom.ipad.rpc('readmit_player', { game: gameId, player: people.Ben.id }));
    await addPlayer(gameId, people.Ben.id);
    await returnToApp(page);
    await gameEntry(page).click();
    await expect(runningGame(page)).toBeVisible();
    await must(people.Tom.ipad.rpc('remove_player', { game: gameId, player: people.Ben.id }));
    await openTab(page, 'Verlauf');
    await expect(heading(page, 'Hallo Ben')).toBeVisible();
  });

  test('V103 Tom hat das Spiel am iPad beendet, Ben hakt ab: erst der Grund, nach dem Schließen das beendete Spiel', async ({ page }) => {
    const { gameId, people } = await openGame(page, { me: 'Ben', started: true });
    await cell(page, 1).click();
    await must(people.Tom.ipad.rpc('end_game', { game: gameId }));
    await button(page, 'Erledigt').click();
    await expect(dialog(page).getByRole('alert')).toHaveText(GAME_OVER);
    await page.waitForTimeout(1000);
    await expect(dialog(page).getByRole('alert')).toHaveText(GAME_OVER);
    await button(page, 'Schließen').click();
    await expect(page.locator('.result')).toBeVisible();
    await expect(page.getByText('0 von 9 erledigt')).toBeVisible();
    await cell(page, 2).click();
    await expect(dialog(page)).toContainText(GAME_OVER);
    await expect(button(page, 'Erledigt')).toHaveCount(0);
  });

  test('V104 „Starten“, nachdem am iPad ein Feld geleert wurde: „Noch 1 Feld ohne Aufgabe“, das Feld ist leer zu sehen', async ({ page }) => {
    const game = await openGame(page);
    await button(page, 'Spiel starten').click();
    await clearOnIpad(game, 'Aufgabe 3');
    await button(page, 'Starten').click();
    await expect(dialog(page).getByRole('alert')).toHaveText('Noch 1 Feld ohne Aufgabe');
    await button(page, 'Abbrechen').click();
    await expect(cell(page, 3)).toHaveAccessibleName(/leer/);
    await expect(page.getByText('Noch 1 Feld ohne Aufgabe')).toBeVisible();
    await expect(button(page, 'Spiel starten')).toHaveCount(0);
    const { data } = await adminClient().from('games').select('started_at').eq('id', game.gameId).single();
    expect(data).toEqual({ started_at: null });
  });
});

test.describe('Brett am iPad verändert', () => {
  test('G177 verkleinert, Tom füllt das leere Feld 16: Der Satz steht im Fenster, danach ist das Brett 3×3', async ({ page }) => {
    const tasks = fullBoard(4, { keyword: false }).slice(0, 15);
    const game = await openGame(page, { size: 4, tasks });
    await cell(page, 16).click();
    await taskText(page).fill('Kopfstand mit Skiern');
    await resizeOnIpad(game, 3);
    await button(page, 'Speichern').click();
    await expect(dialog(page).getByRole('alert')).toHaveText(CELL_GONE);
    // Das Brett dahinter ist schon neu; das Fenster heißt weiter wie beim Öffnen.
    await expect(cells(page)).toHaveCount(9);
    await expect(page.getByRole('dialog', { name: 'Feld 16' })).toBeVisible();
    await expect(taskText(page)).toHaveValue('Kopfstand mit Skiern');
    await button(page, 'Abbrechen').click();
    await expect(cells(page)).toHaveCount(9);
    await expect(alert(page)).toHaveCount(0);
  });

  test('G177 kommt die Ablehnung erst nach „Abbrechen“, steht der Satz am Brett', async ({ page }) => {
    const game = await openGame(page, { size: 4, tasks: fullBoard(4, { keyword: false }).slice(0, 15) });
    await cell(page, 16).click();
    await taskText(page).fill('Kopfstand mit Skiern');
    await resizeOnIpad(game, 3);
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    await page.route(/\/rest\/v1\/tasks/, async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      const response = await route.fetch();
      await held;
      await route.fulfill({ response });
    });
    await button(page, 'Speichern').click();
    await button(page, 'Abbrechen').click();
    answer();
    await expect(alert(page)).toHaveText(CELL_GONE);
    await expect(cells(page)).toHaveCount(9);
  });

  test('G178 verkleinert, Tom ändert das gefüllte Feld 16: gespeichert, danach unter „Nicht mehr auf dem Brett“', async ({ page }) => {
    const game = await openGame(page, { size: 4 });
    await cell(page, 16).click();
    await taskText(page).fill('Kopfstand mit Skiern');
    await resizeOnIpad(game, 3);
    await button(page, 'Speichern').click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(cells(page)).toHaveCount(9);
    await expect(page.getByRole('list', { name: 'Nicht mehr auf dem Brett' })).toContainText('Kopfstand mit Skiern');
    await expect(alert(page)).toHaveCount(0);
  });

  test('G179 „Zurückholen“, während das iPad das freie Feld gefüllt hat: der Satz, und das Brett zeigt die andere Aufgabe', async ({ page }) => {
    const tasks = [...fullBoard(3, { keyword: false }).slice(0, 8), { row_index: null, column_index: null, text: 'Glühwein getrunken' }];
    const game = await openGame(page, { tasks });
    await addOnIpad(game, 2, 2, 'Neu vom iPad');
    await button(page, 'Zurückholen').click();
    await expect(alert(page)).toHaveText(TAKEN);
    await expect(cell(page, 9)).toContainText('Neu vom iPad');
    await expect(page.getByRole('list', { name: 'Nicht mehr auf dem Brett' })).toContainText('Glühwein getrunken');
  });
});

test.describe('G182 was offen oder angefangen ist, bleibt beim Nachladen stehen', () => {
  test('eine Karte und ein angefangener Text im Spiel', async ({ page }) => {
    const game = await openGame(page, { started: true });
    await cell(page, 1).click();
    await button(page, 'Aufgabe korrigieren').click();
    await taskText(page).fill('Kopfstand mit');
    await benChecks(game);
    await correctOnIpad(game, 'Aufgabe 3', 'Neu vom iPad');
    await returnToApp(page);
    await expect(cells(page).nth(2)).toContainText('Neu vom iPad');
    await expect(taskText(page)).toHaveValue('Kopfstand mit');
  });

  test('das Spiel startet inzwischen: Das Fenster bleibt, erst nach dem Schließen erscheint das laufende Spiel', async ({ page }) => {
    const { gameId, people } = await openGame(page);
    await cell(page, 1).click();
    await taskText(page).fill('Kopfstand mit');
    await must(people.Tom.ipad.rpc('start_game', { game: gameId }));
    await returnToApp(page);
    await page.waitForTimeout(1500);
    await expect(taskText(page)).toHaveValue('Kopfstand mit');
    await button(page, 'Abbrechen').click();
    await expect(runningGame(page)).toBeVisible();
    await expect(page.getByText('0 von 9 erledigt')).toBeVisible();
  });

  test('ein angefangener Titel in den Einstellungen', async ({ page }) => {
    const { gameId, people } = await openGame(page);
    await openSettings(page);
    await page.getByLabel('Titel').fill('Skiurlaub 20');
    await must(people.Tom.ipad.rpc('start_game', { game: gameId }));
    await returnToApp(page);
    await page.waitForTimeout(1500);
    await expect(page.getByLabel('Titel')).toHaveValue('Skiurlaub 20');
    await page.getByLabel('Titel').fill('Skiurlaub 2028');
    await closeSettings(page);
    await expect(runningGame(page)).toBeVisible();
    await expect(heading(page, 'Skiurlaub 2028')).toBeVisible();
  });
});

test('G183 beide Geräte haben denselben Text geändert: Das zuletzt Gespeicherte gilt', async ({ page }) => {
  const game = await openGame(page, { started: true });
  await cell(page, 1).click();
  await button(page, 'Aufgabe korrigieren').click();
  await correctOnIpad(game, 'Aufgabe 1', 'Neu vom iPad');
  await taskText(page).fill('Neu vom Handy');
  await button(page, 'Speichern').click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(cell(page, 1)).toContainText('Neu vom Handy');
  expect(await storedTask(game.gameId, 0, 0)).toBe('Neu vom Handy');
  await returnToApp(page);
  await page.waitForTimeout(500);
  await expect(cell(page, 1)).toContainText('Neu vom Handy');
});

test('offene Anfragen kommen beim Antippen von „Brett“ dazu, und eine beantwortete verschwindet', async ({ page }) => {
  const tasks = fullBoard(3, { keyword: false });
  tasks[0] = { ...tasks[0]!, proof_types: ['confirmation'] };
  const { gameId, people } = await openGame(page, { me: 'Carla', players: ['Ben', 'Carla'], started: true, tasks });
  await expect(runningGame(page)).toBeVisible();
  const entry = randomUUID();
  await must(people.Ben.ipad.rpc('request_confirmation', { task: await taskId(gameId, 'Aufgabe 1'), entry }));
  await openTab(page, 'Brett');
  await expect(button(page, '1 Anfrage wartet auf dich')).toBeVisible();
  await must(people.Tom.ipad.rpc('answer_request', { request: entry, confirm: true }));
  await openTab(page, 'Brett');
  await expect(button(page, '1 Anfrage wartet auf dich')).toHaveCount(0);
});
