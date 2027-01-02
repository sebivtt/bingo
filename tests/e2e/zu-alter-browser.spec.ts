// Zu alte Browser lesen einen klaren Satz statt einer leeren Seite (NFA-01, Issue #72, Szenarien S195, S196, V115,
// G209–G212). Ein altes iPhone gibt es hier nicht: Nachgestellt sind die Kennung des Browsers und was er nicht kann.
import { expect, test, type Browser, type Page } from '@playwright/test';
import { serveApp } from '../support/app-server';
import { contrastProblems } from '../support/contrast';

const IOS = 'Pisten-Bingo braucht iOS 16.4 oder neuer. Sieh in den Einstellungen unter ‚Allgemein‘ → ‚Softwareupdate‘ nach.';
const OTHER = 'Dieser Browser ist zu alt für Pisten-Bingo. Aktualisiere ihn oder öffne den Link auf einem anderen Gerät.';

const safari = (version: string) =>
  `Mozilla/5.0 (iPhone; CPU iPhone OS ${version.replace('.', '_')} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/${version} Mobile/15E148 Safari/604.1`;
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.1 Safari/605.1.15';
const OLD_CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/105.0.0.0 Safari/537.36';
const IN_WHATSAPP = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [WhatsApp/2.24]';
const IN_INSTAGRAM = `${IN_WHATSAPP.replace(' [WhatsApp/2.24]', '')} Instagram 312.0 (iPhone15,2; iOS 17_2; de_DE)`;

type Old = { userAgent: string; touchPoints?: number; missing: 'lookbehind' | 'color-mix'; dark?: boolean };

/** Eine Seite in einem Browser, dem `missing` fehlt. */
async function oldBrowser(browser: Browser, baseURL: string | undefined, { userAgent, touchPoints = 5, missing, dark = false }: Old): Promise<Page> {
  const context = await browser.newContext({
    userAgent,
    viewport: { width: 390, height: 844 },
    colorScheme: dark ? 'dark' : 'light',
    serviceWorkers: 'block',
    baseURL,
  });
  await context.addInitScript(
    ({ missing, touchPoints }) => {
      Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => touchPoints });
      if (missing === 'lookbehind') {
        window.RegExp = new Proxy(RegExp, {
          construct(target, [source, flags]: [string, string]) {
            if (String(source).includes('(?<')) throw new SyntaxError('Invalid regular expression: invalid group specifier name');
            return new target(source, flags);
          },
        });
      } else {
        const supports = CSS.supports.bind(CSS) as (...values: string[]) => boolean;
        CSS.supports = (...values: string[]) => !values.join(' ').includes('color-mix') && supports(...values);
      }
    },
    { missing, touchPoints },
  );
  return context.newPage();
}

/** Nur der Satz steht da, nichts von der App, und er ist lesbar. */
async function expectOnly(page: Page, sentence: string) {
  await expect(page.getByText(sentence)).toBeVisible();
  // Auch die App, die danach lädt, ersetzt ihn nicht.
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(500);
  await expect(page.getByText(sentence)).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('heading', { name: 'Pisten-Bingo' })).toBeVisible();
  await expect(page.getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('textbox')).toHaveCount(0);
  expect(await contrastProblems(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

for (const [name, path] of [
  ['die Startseite', '/'],
  ['den Einladungslink', '/einladung/ABCDEFGH'],
  ['einen Link zum Spiel', '/spiel/00000000-0000-4000-8000-000000000000'],
]) {
  test(`S195 Ben öffnet ${name} mit iOS 16.1: der Satz zu iOS 16.4`, async ({ browser, baseURL }) => {
    const page = await oldBrowser(browser, baseURL, { userAgent: safari('16.1'), missing: 'lookbehind' });
    await page.goto(path!);
    await expectOnly(page, IOS);
    await page.context().close();
  });
}

test('G209 iPad, das sich als Mac ausgibt: der Satz zu iOS 16.4', async ({ browser, baseURL }) => {
  const page = await oldBrowser(browser, baseURL, { userAgent: MAC, missing: 'lookbehind' });
  await page.goto('/');
  await expectOnly(page, IOS);
  await page.context().close();
});

test('G210 alter Browser am Computer: der allgemeine Satz', async ({ browser, baseURL }) => {
  const page = await oldBrowser(browser, baseURL, { userAgent: OLD_CHROME, touchPoints: 0, missing: 'color-mix' });
  await page.goto('/');
  await expectOnly(page, OTHER);
  await page.context().close();
});

for (const dark of [false, true]) {
  test(`G212 Farben und Layout der App fehlen${dark ? ', dunkle Darstellung' : ''}: Der Satz ist trotzdem lesbar`, async ({ browser, baseURL }) => {
    const page = await oldBrowser(browser, baseURL, { userAgent: safari('14.8'), missing: 'lookbehind', dark });
    await page.route(/\.css$/, (route) => route.abort());
    await page.goto('/');
    await expectOnly(page, IOS);
    await page.context().close();
  });
}

test.describe('neue Geräte', () => {
  for (const [name, userAgent] of [
    ['Safari mit iOS 16.4', safari('16.4')],
    ['in WhatsApp geöffnet', IN_WHATSAPP],
    ['in Instagram geöffnet', IN_INSTAGRAM],
  ]) {
    test(`S196, V115 ${name}: Die App startet, der Satz erscheint nie, auch nicht kurz`, async ({ browser, baseURL }) => {
      const context = await browser.newContext({ userAgent, viewport: { width: 390, height: 844 }, baseURL });
      await context.addInitScript(() => {
        const seen: string[] = [];
        Object.assign(window, { seen });
        new MutationObserver((changes) => {
          for (const { addedNodes } of changes) {
            for (const node of addedNodes) {
              // Im Skript selbst steht der Satz immer; zu sehen ist er dort nicht.
              if (node.nodeName === 'SCRIPT' || node.parentNode?.nodeName === 'SCRIPT') continue;
              const copy = node.cloneNode(true);
              if (copy instanceof Element) for (const script of copy.querySelectorAll('script')) script.remove();
              seen.push(copy.textContent ?? '');
            }
          }
        }).observe(document, { childList: true, subtree: true });
      });
      const page = await context.newPage();
      await page.goto('/');
      await expect(page.getByLabel('Deine Mail-Adresse')).toBeVisible();
      const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen.join('\n'));
      expect(seen).toContain('Deine Mail-Adresse');
      expect(seen).not.toMatch(/oder neuer|zu alt/);
      await context.close();
    });
  }

  test('G211 eine Programmdatei kommt nicht an: kein Satz über ein altes Gerät', async ({ page }) => {
    const server = await serveApp();
    try {
      server.loseScript();
      await page.goto(server.url);
      await page.waitForTimeout(1000);
      await expect(page.locator('#root')).toBeAttached();
      await expect(page.getByText(/oder neuer|zu alt/)).toHaveCount(0);
    } finally {
      server.close();
    }
  });
});
