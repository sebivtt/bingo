// Der Einstellungsbereich im Spiel hinter dem Zahnrad (Issue #133).
import { expect, type Page } from '@playwright/test';

/** Das Zahnrad oben auf der Spielseite. */
export const settingsButton = (page: Page) => page.getByRole('button', { name: 'Einstellungen', exact: true });

/** Tippt auf das Zahnrad; danach stehen die Einstellungen da. */
export async function openSettings(page: Page) {
  await settingsButton(page).click();
  await expect(page.getByRole('heading', { name: 'Einstellungen', exact: true })).toBeVisible();
}

/** „Zurück“ aus den Einstellungen; danach steht das Spiel wieder da. */
export async function closeSettings(page: Page) {
  await page.getByRole('button', { name: 'Zurück' }).click();
  await expect(settingsButton(page)).toBeVisible();
}
