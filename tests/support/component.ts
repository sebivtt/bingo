// Ein einzelner Baustein der App auf einer leeren Seite: für Fälle, die es in der App noch nicht gibt (Issue #138, G226).
import type { Page } from '@playwright/test';
import { build, type Rolldown } from 'vite';

const ENTRY = 'virtual:baustein';

/** Baut `code` mit den Werkzeugen der App und führt ihn auf einer leeren Seite mit `<div id="root">` aus. */
export async function showComponent(page: Page, code: string): Promise<void> {
  const built = (await build({
    configFile: false,
    publicDir: false,
    logLevel: 'error',
    plugins: [
      {
        name: 'baustein',
        resolveId: (id) => (id === ENTRY ? id : null),
        load: (id) => (id === ENTRY ? code : null),
      },
    ],
    build: { write: false, rolldownOptions: { input: ENTRY } },
  })) as Rolldown.RolldownOutput;
  await page.setContent('<!doctype html><html lang="de"><body><div id="root"></div></body></html>');
  await page.addScriptTag({ type: 'module', content: built.output[0].code });
}
