// „Neues Spiel“ kurz, der Rest unter „Weitere Einstellungen“ (Issue #138, Szenarien S205–S207, G224–G227), in
// iPhone-Größe mit WebKit gegen die lokale Supabase. Tom und alle Adressen sind erfunden.
import { devices, expect, test, type Page } from '@playwright/test';
import { adminClient, createAccount, latestMail, uniqueEmail } from '../support/local-supabase';
import { showComponent } from '../support/component';
import { moreSettingsLine, unfoldMoreSettings } from '../support/folds';

const OFFLINE = 'Keine Verbindung. Versuch es gleich noch einmal.';

/** Meldet Tom mit neuem Konto an und öffnet „Neues Spiel“; liefert die Kennung des Kontos. */
async function openNewGame(page: Page): Promise<string> {
  const email = uniqueEmail('tom');
  const id = await createAccount(email, 'Tom');
  await page.goto('/');
  await page.getByLabel('Deine Mail-Adresse').fill(email);
  await page.getByRole('button', { name: 'Code schicken' }).click();
  await page.getByLabel('Code', { exact: true }).fill((await latestMail(email)).code);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await page.getByRole('button', { name: 'Neues Spiel' }).click();
  await expect(page.getByRole('heading', { name: 'Neues Spiel' })).toBeVisible();
  return id;
}

async function gamesOf(userId: string) {
  const { data, error } = await adminClient().from('games').select('*').eq('creator_id', userId);
  if (error) throw error;
  return data;
}

const create = (page: Page) => page.getByRole('button', { name: 'Spiel anlegen' });
const freeCell = (page: Page) => page.getByLabel('Freifeld in der Mitte');
const proofTypes = (page: Page) => page.getByRole('group', { name: 'Nachweis für neue Felder' });
/** Alles, was unter „Weitere Einstellungen“ steht. */
const folded = (page: Page) => [
  freeCell(page),
  page.getByLabel('Jeder bekommt eine eigene Anordnung'),
  page.getByLabel('Mitspieler sehen die Aufgaben schon vor dem Start'),
  proofTypes(page),
];

/** Titel der Spielseite nach dem Anlegen. */
const expectCreated = (page: Page, title: string) => expect(page.getByRole('heading', { name: title })).toBeVisible();

test('sofort zu sehen: Titel, Größe mit Vorschau, Enddatum, „Weitere Einstellungen“, „Spiel anlegen“, in dieser Reihenfolge', async ({ page }) => {
  await openNewGame(page);
  const shown = [
    page.getByLabel('Titel'),
    page.getByLabel('Größe'),
    page.getByTestId('brett'),
    page.getByLabel('Enddatum (freiwillig)'),
    moreSettingsLine(page),
    create(page),
  ];
  const tops: number[] = [];
  for (const element of shown) {
    await expect(element).toBeInViewport({ ratio: 1 });
    tops.push((await element.boundingBox())!.y);
  }
  expect(tops).toEqual([...tops].sort((a, b) => a - b));
  for (const element of folded(page)) await expect(element).toBeHidden();
});

test('S205 Titel tippen und anlegen: 5×5 mit den heutigen Voreinstellungen', async ({ page }) => {
  const tomId = await openNewGame(page);
  await expect(moreSettingsLine(page)).toHaveAttribute('aria-expanded', 'false');
  await page.getByLabel('Titel').fill('Hüttenabend');
  await create(page).click();
  await expectCreated(page, 'Hüttenabend');
  expect(await gamesOf(tomId)).toMatchObject([
    {
      title: 'Hüttenabend',
      size: 5,
      free_cell: false,
      shuffle_per_player: true,
      tasks_visible_before_start: false,
      default_proof_types: ['none'],
      ends_on: null,
    },
  ]);
});

test('S206 Freifeld einschalten, zuklappen, anlegen: Es ist da, und die Vorschau zeigte es auch zugeklappt', async ({ page }) => {
  const tomId = await openNewGame(page);
  await page.getByLabel('Titel').fill('Hüttenabend');
  await unfoldMoreSettings(page);
  await freeCell(page).check();
  await proofTypes(page).getByLabel('Foto', { exact: true }).check();
  await moreSettingsLine(page).click();
  await expect(freeCell(page)).toBeHidden();
  await expect(page.getByTestId('brett').getByText('Frei', { exact: true })).toBeVisible();
  await expect(page.getByText('Nötig sind 24 Aufgaben.')).toBeVisible();
  // Wieder aufgeklappt steht alles noch so da.
  await unfoldMoreSettings(page);
  await expect(freeCell(page)).toBeChecked();
  await expect(proofTypes(page).getByLabel('Foto', { exact: true })).toBeChecked();
  await moreSettingsLine(page).click();
  await create(page).click();
  await expectCreated(page, 'Hüttenabend');
  expect(await gamesOf(tomId)).toMatchObject([{ size: 5, free_cell: true, default_proof_types: ['photo'] }]);
});

test('S207 die Zeile sagt, ob sie auf- oder zugeklappt ist; Zugeklapptes wird nicht vorgelesen und nicht angesprungen', async ({ page }) => {
  await openNewGame(page);
  const line = moreSettingsLine(page);
  // `getByRole` findet nur, was auch die Vorlesefunktion findet.
  const switches = page.getByRole('switch');
  await expect(line).toHaveAttribute('aria-expanded', 'false');
  await expect(switches).toHaveCount(0);
  await expect(proofTypes(page)).toHaveCount(0);
  await expect(page.locator('form').getByRole('checkbox')).toHaveCount(0);
  // Anspringen lässt sich nur, was den Fokus annimmt.
  const takesFocus = () =>
    page.locator('form input[type=checkbox]').evaluateAll((all) =>
      all.filter((box) => {
        (box as HTMLInputElement).focus();
        return document.activeElement === box;
      }).length,
    );
  await expect(page.locator('form input[type=checkbox]')).toHaveCount(7);
  expect(await takesFocus()).toBe(0);

  await line.click();
  await expect(line).toHaveAttribute('aria-expanded', 'true');
  await expect(switches).toHaveCount(3);
  await expect(proofTypes(page)).toBeVisible();
  // Nicht 7: Bei „Keiner“ und gerader Größe können einzelne gesperrt sein.
  expect(await takesFocus()).toBeGreaterThan(3);
  await line.click();
  await expect(line).toHaveAttribute('aria-expanded', 'false');
  await expect(switches).toHaveCount(0);
});

test('G224 Freifeld bei 5×5, dann 4×4: aus und gesperrt, auch zugeklappt', async ({ page }) => {
  const tomId = await openNewGame(page);
  await page.getByLabel('Titel').fill('Hüttenabend');
  await unfoldMoreSettings(page);
  await freeCell(page).check();
  await moreSettingsLine(page).click();
  await page.getByLabel('Größe').selectOption('4');
  await expect(page.getByText('Nötig sind 16 Aufgaben.')).toBeVisible();
  await expect(page.getByText('Frei', { exact: true })).toHaveCount(0);
  await unfoldMoreSettings(page);
  await expect(freeCell(page)).not.toBeChecked();
  await expect(freeCell(page)).toBeDisabled();
  await moreSettingsLine(page).click();
  await create(page).click();
  await expectCreated(page, 'Hüttenabend');
  expect(await gamesOf(tomId)).toMatchObject([{ size: 4, free_cell: false }]);
});

for (const open of [false, true]) {
  test(`G225 Anlegen ohne Netz, ${open ? 'aufgeklappt' : 'zugeklappt'}: Alles bleibt, auch der Bereich`, async ({ page, context }) => {
    const tomId = await openNewGame(page);
    await page.getByLabel('Titel').fill('Hüttenabend');
    await unfoldMoreSettings(page);
    await freeCell(page).check();
    if (!open) await moreSettingsLine(page).click();
    await context.setOffline(true);
    await create(page).click();
    await expect(page.getByRole('alert')).toHaveText(OFFLINE);
    await expect(moreSettingsLine(page)).toHaveAttribute('aria-expanded', String(open));
    await expect(page.getByLabel('Titel')).toHaveValue('Hüttenabend');
    await expect(page.getByText('Nötig sind 24 Aufgaben.')).toBeVisible();
    await context.setOffline(false);
    await create(page).click();
    await expectCreated(page, 'Hüttenabend');
    expect(await gamesOf(tomId)).toMatchObject([{ title: 'Hüttenabend', free_cell: true }]);
  });
}

test('G226 eine Meldung zu einer zugeklappten Einstellung klappt den Bereich auf; eine andere nicht', async ({ page }) => {
  // In der App gibt es so eine Meldung noch nicht, deshalb der Baustein allein mit zwei Knöpfen, die Meldungen auslösen.
  await showComponent(
    page,
    `import { createElement as h, useState } from 'react';
     import { createRoot } from 'react-dom/client';
     import { NewGameFields } from '/src/pages/GameSettingsFields.tsx';
     import { NEW_GAME } from '/src/lib/gameRules.ts';
     function Demo() {
       const [message, setMessage] = useState(null);
       const show = (field) => () => setMessage({ field, text: 'Meldung zu ' + field });
       const fields = { settings: NEW_GAME, message, minEndDate: '2027-01-03', onChange() {}, onTitleInput() {}, onTitleDone() {} };
       return h('div', null, h(NewGameFields, fields),
         h('button', { onClick: show('title') }, 'Titel melden'), h('button', { onClick: show('settings') }, 'Einstellung melden'));
     }
     createRoot(document.getElementById('root')).render(h(Demo));`,
  );
  const line = moreSettingsLine(page);
  await expect(line).toHaveAttribute('aria-expanded', 'false');
  await page.getByRole('button', { name: 'Titel melden' }).click();
  await expect(page.getByRole('alert')).toHaveText('Meldung zu title');
  await expect(line).toHaveAttribute('aria-expanded', 'false');

  const report = page.getByRole('button', { name: 'Einstellung melden' });
  await report.click();
  await expect(page.getByRole('alert')).toHaveText('Meldung zu settings');
  await expect(line).toHaveAttribute('aria-expanded', 'true');
  // Wer sie gelesen hat, darf wieder zuklappen; die nächste Meldung klappt erneut auf.
  await line.click();
  await expect(line).toHaveAttribute('aria-expanded', 'false');
  await report.click();
  await expect(line).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('alert')).toBeVisible();
});

test.describe('G227 iPhone SE', () => {
  test.use({ viewport: devices['iPhone SE'].viewport });

  test('größte Schrift: Auf- wie zugeklappt ragt nichts hinaus', async ({ page }) => {
    await openNewGame(page);
    for (const size of ['16px', '33px', '53px']) {
      await page.evaluate((value) => (document.documentElement.style.fontSize = value), size);
      for (const state of ['false', 'true']) {
        if ((await moreSettingsLine(page).getAttribute('aria-expanded')) !== state) await moreSettingsLine(page).click();
        await expect(moreSettingsLine(page)).toHaveAttribute('aria-expanded', state);
        const outside = await page.evaluate(() => {
          const card = document.querySelector('form')!.getBoundingClientRect();
          const wide = [...document.querySelectorAll('form *')].filter((element) => {
            const box = element.getBoundingClientRect();
            // Felder schneiden ihren Inhalt selbst ab; dann zählt nur ihr Rand (wie in `gestaltung.spec.ts`, G2).
            const textTooWide = element.scrollWidth > element.clientWidth + 1 && getComputedStyle(element).overflowX === 'visible';
            return box.width > 0 && (box.left < card.left - 1 || box.right > card.right + 1 || textTooWide);
          });
          const scrolls = document.documentElement.scrollWidth > document.documentElement.clientWidth;
          return [...wide.map((element) => `${element.tagName} „${element.textContent!.slice(0, 30)}“`), ...(scrolls ? ['Seite'] : [])];
        });
        expect(outside, `${size}, aufgeklappt: ${state}`).toEqual([]);
      }
    }
  });
});
