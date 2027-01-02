// Die aufklappbaren Zeilen: offene Anfragen im Spiel, der Hinweis zum Home-Bildschirm (Issue #135) und „Weitere
// Einstellungen“ bei „Neues Spiel“ (#138).
import { expect, type Page } from '@playwright/test';

/** „2 Anfragen warten auf dich“ im Spiel. */
export const requestsLine = (page: Page) => page.getByRole('button', { name: /Anfragen? warte(t|n) auf dich$/ });

/** Klappt die offenen Anfragen im Spiel auf. */
export async function unfoldRequests(page: Page) {
  await requestsLine(page).click();
  await expect(requestsLine(page)).toHaveAttribute('aria-expanded', 'true');
}

/** „Leg Pisten-Bingo auf deinen Home-Bildschirm“ auf der Startseite und im Spiel. */
export const installLine = (page: Page) =>
  page.getByRole('button', { name: 'Leg Pisten-Bingo auf deinen Home-Bildschirm', exact: true });

/** Klappt den Hinweis zum Home-Bildschirm auf. */
export async function unfoldInstallHint(page: Page) {
  await installLine(page).click();
  await expect(installLine(page)).toHaveAttribute('aria-expanded', 'true');
}

/** „Weitere Einstellungen“ bei „Neues Spiel“. */
export const moreSettingsLine = (page: Page) => page.getByRole('button', { name: 'Weitere Einstellungen', exact: true });

/** Klappt bei „Neues Spiel“ die weiteren Einstellungen auf. */
export async function unfoldMoreSettings(page: Page) {
  await moreSettingsLine(page).click();
  await expect(moreSettingsLine(page)).toHaveAttribute('aria-expanded', 'true');
}
