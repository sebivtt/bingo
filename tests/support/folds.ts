// Die beiden aufklappbaren Zeilen: offene Anfragen im Spiel und der Hinweis zum Home-Bildschirm (Issue #135).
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
