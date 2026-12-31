// Hinweis „Zum Home-Bildschirm hinzufügen“ (Issue #73, Szenarien S1–S5, G1–G5, V1), in iPhone-Größe gegen die lokale
// Supabase, mit nachgestellten Browser-Kennungen. Tom, Anna, Ben, Carla und alle Adressen sind erfunden.
import { devices, expect, test, type Page } from '@playwright/test';
import { addPlayer, adminClient, createAccount, createGameFor, latestMail, uniqueEmail } from '../support/local-supabase';
import { unfoldInstallHint } from '../support/folds';
import { openProfile } from '../support/profile';
import { settingsButton } from '../support/settings';

const EMBEDDED = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15';
const SIGNED_OUT = 'Du wurdest zu einem Bingo eingeladen. Melde dich an, um mitzuspielen.';
const OPEN_IN_SAFARI = 'Öffne diese Seite am besten in Safari. Hier bleibst du nicht angemeldet.';

const card = (page: Page) => page.getByRole('region', { name: 'Leg Pisten-Bingo auf deinen Home-Bildschirm' });

/** Meldet ein Konto über das Mail-Feld an, das gerade zu sehen ist. */
async function enterMailAndCode(page: Page, email: string) {
  await page.getByLabel('Deine Mail-Adresse').fill(email);
  await page.getByRole('button', { name: 'Code schicken' }).click();
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(email)).code);
  await page.getByRole('button', { name: 'Anmelden' }).click();
}

/** Meldet ein neues Konto mit Namen an, das schon in `games` Spielen ist; danach ist „Meine Spiele“ zu sehen. */
async function signIn(page: Page, name: string, games = 0) {
  const email = uniqueEmail(name.toLowerCase());
  const id = await createAccount(email, name);
  for (let i = 0; i < games; i += 1) await addPlayer((await tomsGame()).gameId, id);
  await page.goto('/');
  await enterMailAndCode(page, email);
  await expect(page.getByRole('heading', { name: `Hallo ${name}`, exact: true })).toBeVisible();
}

/** Ein Spiel von Tom (nicht angemeldet) mit Einladungscode. */
async function tomsGame() {
  const gameId = await createGameFor(await createAccount(uniqueEmail('tom'), 'Tom'));
  const { data } = await adminClient().from('game_invites').select('code').eq('game_id', gameId).single();
  return { gameId, code: (data as { code: string }).code };
}

const gameEntry = (page: Page) => page.getByRole('button', { name: /^Skiurlaub 2027/ });

/** Die Spielseite ist fertig geladen. */
async function openGame(page: Page) {
  await gameEntry(page).click();
  await expect(settingsButton(page)).toBeVisible();
}

/** G107 aus #135: Vom Spiel zurück ins Profil; auch dort stehen die Schritte nicht. */
async function expectNoStepsInProfile(page: Page) {
  await page.getByRole('button', { name: 'Zurück' }).click();
  await openProfile(page);
  await expect(page.getByRole('button', { name: 'Name ändern' })).toBeVisible();
  await expect(page.getByText(/Home-Bildschirm/)).toHaveCount(0);
}

/** Bei normaler und doppelter Schrift scrollt nichts waagerecht, und nichts ragt aus `area`. */
async function expectFits(page: Page, area: string) {
  for (const size of ['100%', '200%']) {
    await page.evaluate((value) => (document.documentElement.style.fontSize = value), size);
    const problems = await page.evaluate((selector) => {
      const root = document.documentElement;
      const box = document.querySelector(selector)!;
      const edge = box.getBoundingClientRect();
      const outside = [...box.querySelectorAll('*')].filter((element) => {
        // Zugeklappt (#135) sind die Schritte nicht zu sehen; aufgeklappt prüft der Test sie eigens.
        if (!element.checkVisibility()) return false;
        const { left, right, bottom } = element.getBoundingClientRect();
        return left < edge.left - 1 || right > edge.right + 1 || bottom > edge.bottom + 1 || element.scrollWidth > element.clientWidth + 1;
      });
      return [...(root.scrollWidth > root.clientWidth ? ['Seite'] : []), ...outside.map((element) => element.textContent)];
    }, area);
    expect(problems, size).toEqual([]);
  }
  await page.evaluate(() => (document.documentElement.style.fontSize = ''));
}

/** Hält fest, was die App in die Zwischenablage legt. */
async function recordClipboard(page: Page) {
  await page.addInitScript(() => {
    const copied: string[] = [];
    Object.assign(window, { copied });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: (text: string) => (copied.push(text), Promise.resolve()) } });
  });
  return () => page.evaluate(() => (window as unknown as { copied: string[] }).copied);
}

test.describe('Safari auf dem iPhone', () => {
  test('S1 Anna tritt bei: oben im Spiel steht die Karte mit den drei Schritten', async ({ page }) => {
    const { code } = await tomsGame();
    await signIn(page, 'Anna');
    await page.goto(`/einladung/${code}`);
    await expect(page.getByRole('button', { name: 'Beitreten' })).toBeVisible();
    await expect(card(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Beitreten' }).click();
    await expect(card(page)).toBeVisible();
    await unfoldInstallHint(page);
    for (const text of [
      'Dann startet es wie eine App, und du bleibst angemeldet.',
      // In iOS 27 steckt „Teilen“ im Menü neben der Adresse und „Zum Home-Bildschirm“ hinter „Mehr anzeigen“.
      'Auf ‚Teilen‘ tippen. Fehlt der Knopf, erst auf das Menü neben der Adresse.',
      '‚Zum Home-Bildschirm‘ wählen, wenn nötig nach ‚Mehr anzeigen‘',
      '‚Hinzufügen‘ tippen',
      'Beim ersten Öffnen meldest du dich dort noch einmal an.',
    ]) {
      await expect(card(page).getByText(text)).toBeVisible();
    }
    // Oben: über allem, was das Spiel zeigt.
    const cardBox = (await card(page).boundingBox())!;
    const players = (await page.getByText('Mitspieler', { exact: true }).first().boundingBox())!;
    expect(cardBox.y + cardBox.height).toBeLessThanOrEqual(players.y);
  });

  test('S2 „Verstanden“ schließt sie überall, auch nach dem Neuladen', async ({ page }) => {
    await signIn(page, 'Anna', 1);
    await expect(card(page)).toBeVisible();
    await openGame(page);
    await unfoldInstallHint(page);
    await card(page).getByRole('button', { name: 'Verstanden' }).click();
    await expect(card(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Zurück' }).click();
    await expect(gameEntry(page)).toBeVisible();
    await expect(card(page)).toHaveCount(0);
    await page.reload();
    await expect(gameEntry(page)).toBeVisible();
    await expect(card(page)).toHaveCount(0);
  });

  test('G2 angemeldet, aber in keinem Spiel: keine Karte', async ({ page }) => {
    await signIn(page, 'Carla');
    await expect(page.getByText('Noch keine Spiele.')).toBeVisible();
    await expect(card(page)).toHaveCount(0);
  });

  test('G3 Speicher gesperrt: Die Karte lässt sich schließen und kommt beim nächsten Öffnen wieder', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
      // Nur der Eintrag dieses Hinweises ist gesperrt; ohne den übrigen Speicher wäre man nach dem Neuladen abgemeldet.
      for (const name of ['getItem', 'setItem'] as const) {
        const original = Storage.prototype[name] as (...args: string[]) => string | null;
        Object.defineProperty(Storage.prototype, name, {
          value(this: Storage, ...args: string[]) {
            if (args[0]!.includes('install-hint')) throw new DOMException('gesperrt', 'SecurityError');
            return original.apply(this, args);
          },
        });
      }
    });
    await signIn(page, 'Anna', 1);
    await unfoldInstallHint(page);
    await card(page).getByRole('button', { name: 'Verstanden' }).click();
    await expect(card(page)).toHaveCount(0);
    // Solange die App offen bleibt, auch im Spiel nicht.
    await openGame(page);
    await expect(card(page)).toHaveCount(0);
    await page.reload();
    await expect(card(page)).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('auf der Einladungsseite und beim Mail-Feld steht kein Hinweis auf Safari', async ({ page }) => {
    await page.goto(`/einladung/${(await tomsGame()).code}`);
    await expect(page.getByText(SIGNED_OUT)).toBeVisible();
    await expect(page.getByText(OPEN_IN_SAFARI)).toHaveCount(0);
    await page.getByRole('button', { name: 'Anmelden' }).click();
    await expect(page.getByLabel('Deine Mail-Adresse')).toBeVisible();
    await expect(page.getByText(OPEN_IN_SAFARI)).toHaveCount(0);
  });

  test('große Schrift auf dem kleinsten iPhone: nichts ragt aus der Karte', async ({ page }) => {
    await page.setViewportSize(devices['iPhone SE'].viewport);
    await signIn(page, 'Anna', 1);
    await expect(card(page)).toBeVisible();
    await expectFits(page, '.install-card');
    await unfoldInstallHint(page);
    await expectFits(page, '.install-card');
  });
});

test.describe('vom Home-Bildschirm gestartet', () => {
  // Dort fehlt „Safari“ in der Kennung wie im eingebauten Browser; den Unterschied macht nur `navigator.standalone`.
  test.use({ userAgent: EMBEDDED });

  test('S3 weder Karte noch Hinweis auf Safari', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
    await page.goto('/');
    await expect(page.getByLabel('Deine Mail-Adresse')).toBeVisible();
    await expect(page.getByText(OPEN_IN_SAFARI)).toHaveCount(0);
    await signIn(page, 'Anna', 1);
    await expect(gameEntry(page)).toBeVisible();
    await expect(card(page)).toHaveCount(0);
    await openGame(page);
    await expect(card(page)).toHaveCount(0);
    await expectNoStepsInProfile(page);
  });
});

test.describe('eingebauter Browser eines Messengers', () => {
  test.use({ userAgent: EMBEDDED });

  test('S4, V1 Hinweis auf Safari auf der Einladungsseite und beim Mail-Feld, ohne Titel und Namen', async ({ page }) => {
    const copied = await recordClipboard(page);
    const { code } = await tomsGame();
    await page.goto(`/einladung/${code}`);
    const link = `${new URL(page.url()).origin}/einladung/${code}`;
    await expect(page.getByText(SIGNED_OUT)).toBeVisible();
    await expect(page.getByText(OPEN_IN_SAFARI)).toBeVisible();
    await expect(page.getByText('Skiurlaub 2027')).toHaveCount(0);
    await expect(page.getByText('Tom')).toHaveCount(0);
    await page.getByRole('button', { name: 'Link kopieren' }).click();
    await expect(page.getByRole('status')).toHaveText('Kopiert. Füge ihn in Safari ein.');
    expect(await copied()).toEqual([link]);

    await page.getByRole('button', { name: 'Anmelden' }).click();
    await expect(page.getByLabel('Deine Mail-Adresse')).toBeVisible();
    await expect(page.getByText(OPEN_IN_SAFARI)).toBeVisible();
    await page.getByRole('button', { name: 'Link kopieren' }).click();
    await expect(page.getByRole('status')).toBeVisible();
    expect(await copied()).toEqual([link, link]);
  });

  test('ohne Einladung kopiert „Link kopieren“ die Adresse der App', async ({ page }) => {
    const copied = await recordClipboard(page);
    await page.goto('/');
    await page.getByRole('button', { name: 'Link kopieren' }).click();
    await expect(page.getByRole('status')).toBeVisible();
    expect(await copied()).toEqual([`${new URL(page.url()).origin}/`]);
  });

  test('Speicher gesperrt: „Link kopieren“ kopiert trotzdem die Einladung (Prüfung, Befund 1)', async ({ page }) => {
    const copied = await recordClipboard(page);
    await page.addInitScript(() => {
      for (const name of ['getItem', 'setItem', 'removeItem'] as const) {
        Object.defineProperty(Storage.prototype, name, {
          value() {
            throw new DOMException('gesperrt', 'SecurityError');
          },
        });
      }
    });
    const { code } = await tomsGame();
    await page.goto(`/einladung/${code}`);
    await page.getByRole('button', { name: 'Link kopieren' }).click();
    await expect(page.getByRole('status')).toBeVisible();
    expect(await copied()).toEqual([`${new URL(page.url()).origin}/einladung/${code}`]);
  });

  test.describe('dunkel', () => {
    test.use({ colorScheme: 'dark' });
    test('die Linie über dem Hinweis hebt sich von der Karte ab (Prüfung, Befund 2)', async ({ page }) => {
      await page.goto('/');
      await expect(page.getByText(OPEN_IN_SAFARI)).toBeVisible();
      const line = await page.locator('.safari-hint').evaluate((element) => getComputedStyle(element).borderTopColor);
      expect(line).not.toBe(await page.locator('.card').evaluate((element) => getComputedStyle(element).backgroundColor));
    });
  });

  test('S5 Ben meldet sich trotzdem an und tritt bei; die Karte erscheint dort nicht', async ({ page }) => {
    const email = uniqueEmail('ben');
    await createAccount(email, 'Ben');
    await page.goto(`/einladung/${(await tomsGame()).code}`);
    await page.getByRole('button', { name: 'Anmelden' }).click();
    await enterMailAndCode(page, email);
    await page.getByRole('button', { name: 'Beitreten' }).click();
    await expect(settingsButton(page)).toBeVisible();
    await expect(card(page)).toHaveCount(0);
  });

  test('G4 „Link kopieren“ scheitert: Der Link steht zum Markieren da, auch bei großer Schrift ganz', async ({ page }) => {
    await page.setViewportSize(devices['iPhone SE'].viewport);
    await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
    const { code } = await tomsGame();
    await page.goto(`/einladung/${code}`);
    const link = `${new URL(page.url()).origin}/einladung/${code}`;
    await expectFits(page, '.card');
    await page.getByRole('button', { name: 'Link kopieren' }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByText(link, { exact: true })).toBeVisible();
    await page.getByText(link, { exact: true }).click();
    expect(await page.evaluate(() => window.getSelection()!.toString().trim())).toBe(link);
    await expectFits(page, '.card');
  });
});

test.describe('andere Geräte', () => {
  /** Weder auf der Einladungsseite noch in „Meine Spiele“ oder im Spiel erscheint etwas. */
  async function expectNoHint(page: Page) {
    await page.goto(`/einladung/${(await tomsGame()).code}`);
    await expect(page.getByText(SIGNED_OUT)).toBeVisible();
    await expect(page.getByText(OPEN_IN_SAFARI)).toHaveCount(0);
    await page.evaluate(() => localStorage.clear());
    await signIn(page, 'Carla', 1);
    await expect(gameEntry(page)).toBeVisible();
    await expect(card(page)).toHaveCount(0);
    await openGame(page);
    await expect(card(page)).toHaveCount(0);
    await expectNoStepsInProfile(page);
  }

  test.describe('Android', () => {
    test.use({ userAgent: devices['Pixel 7'].userAgent });
    test('G1 Chrome auf Android: weder Karte noch Hinweis @chromium', async ({ page }) => expectNoHint(page));
  });

  test.describe('Computer', () => {
    test.use({ userAgent: DESKTOP, hasTouch: false, isMobile: false });
    test('G1 Safari auf dem Mac: weder Karte noch Hinweis', async ({ page }) => expectNoHint(page));
  });

  test.describe('iPad', () => {
    test.use({ userAgent: DESKTOP, viewport: { width: 820, height: 1180 } });
    test('G5 iPad, das sich als Mac ausgibt: die Karte erscheint', async ({ page }) => {
      await page.addInitScript(() => Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 }));
      await signIn(page, 'Anna', 1);
      await expect(card(page)).toBeVisible();
    });
  });
});
