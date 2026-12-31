// Das Profil hinter dem Personen-Zeichen auf der Startseite (Issue #134).
import { expect, type Page } from '@playwright/test';

/** Das Personen-Zeichen oben auf der Startseite. */
export const profileButton = (page: Page) => page.getByRole('button', { name: 'Profil', exact: true });

/** Tippt auf das Personen-Zeichen; danach steht das Profil da. */
export async function openProfile(page: Page) {
  await profileButton(page).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Profil', exact: true })).toBeVisible();
}

/** „Zurück“ aus dem Profil; danach steht die Startseite wieder da. */
export async function closeProfile(page: Page) {
  await page.getByRole('button', { name: 'Zurück' }).click();
  await expect(profileButton(page)).toBeVisible();
}
