// Die Reiter der Spielseite nach dem Start (Issue #132).
import type { Page } from '@playwright/test';

/** Tippt auf einen Reiter; danach ist nur noch sein Inhalt zu sehen. */
export const openTab = (page: Page, name: 'Brett' | 'Rangliste' | 'Verlauf') =>
  page.getByRole('tab', { name, exact: true }).click();
