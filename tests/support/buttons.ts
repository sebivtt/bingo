// Aussehen der Knöpfe für die Rauchtests (Issue #112): welche Art laut Tabelle im Issue, und was der Browser zeigt.
import type { Locator, Page } from '@playwright/test';

/** Die Arten aus der Tabelle; dazu, was es nicht mehr geben darf. */
export type Look = 'übernehmen' | 'weg hier' | 'endgültig' | 'hauptknopf' | 'neutral' | 'nur Schrift';

type Seen = { name: string; look: Look; disabled: boolean; besideCancel: boolean; besideKeep: boolean; inQueueNews: boolean };

/** Laut Issue keine Knöpfe in diesem Sinn: Reiter, Brett, Spielkarten, Namen, Fotos und Videos, Aufnahmeknopf. */
export const NO_BUTTONS = '[role="tab"], [data-cell], .game-entry, .player-board-link, .photo-button, .record';

const CONFIRM = ['Speichern', 'Speichern und weiter', 'Erledigt', 'Bestätigen', 'Verwenden', 'Spiel anlegen', 'Kopieren'];
const FINAL = ['Austreten', 'Spiel beenden', 'Spiel löschen', 'Feld leeren', 'Verwerfen', 'Beenden', 'Löschen'];
const MAIN = [
  'Anmelden', 'Beitreten', 'Code schicken', 'Einladen', 'Einschalten', 'Foto hinzufügen', 'In Fotos sichern', 'Mitteilungen einschalten',
  'Neues Spiel', 'Nochmal hochladen', 'Nochmal versuchen', 'Sichern', 'Spiel starten', 'Starten', 'Um Bestätigung bitten',
  'Erneut um Bestätigung bitten', 'Video aufnehmen', 'Weiter', 'Zurücknehmen',
];
const NEUTRAL = [
  'Als Vorlage kopieren', 'Andere Mail-Adresse', 'Anfrage zurückziehen', 'Aufgabe korrigieren', 'Aus Mediathek wählen', 'Doch nicht erledigt',
  'Einstellungen', 'Enddatum entfernen', 'Foto ersetzen', 'Foto entfernen', 'Foto löschen', 'Kamera wechseln', 'Leg Pisten-Bingo auf deinen Home-Bildschirm',
  'Link erneuern', 'Link kopieren', 'Mehr laden', 'Meine Fotos und Videos sichern', 'Neu aufnehmen', 'Profil', 'Schließen', 'So lassen', 'Später',
  'Spiel beitreten', 'Tauschen', 'Video aus Mediathek wählen', 'Video entfernen', 'Video ersetzen', 'Video löschen', 'Weitere Einstellungen', 'Wieder zulassen', 'Zurück', 'Zurückholen',
];

/** Gleiche Beschriftung, aber je nach Stelle andere Wirkung. */
const BY_PLACE: Record<string, (button: Seen) => Look> = {
  // Erst neben „Abbrechen“ endgültig; der Knopf, der die Rückfrage öffnet, ist neutral (Protokoll, Nr. 7).
  Entfernen: ({ besideCancel }) => (besideCancel ? 'endgültig' : 'neutral'),
  'Nicht senden': ({ besideCancel }) => (besideCancel ? 'endgültig' : 'neutral'),
  Abmelden: ({ besideCancel }) => (besideCancel ? 'endgültig' : 'neutral'),
  // Öffnet erst den Grund, dann schickt es ihn ab.
  Ablehnen: ({ besideCancel }) => (besideCancel ? 'hauptknopf' : 'neutral'),
  // Beim doppelten Namen die Hauptsache, im Profil eine von mehreren Möglichkeiten.
  'Name ändern': ({ besideKeep }) => (besideKeep ? 'hauptknopf' : 'neutral'),
  Verstanden: ({ inQueueNews }) => (inQueueNews ? 'neutral' : 'hauptknopf'),
};

const BY_NAME = new Map<string, Look>([
  ['Abbrechen', 'weg hier'],
  ...CONFIRM.map((name) => [name, 'übernehmen'] as const),
  ...FINAL.map((name) => [name, 'endgültig'] as const),
  ...MAIN.map((name) => [name, 'hauptknopf'] as const),
  ...NEUTRAL.map((name) => [name, 'neutral'] as const),
]);

/** Knöpfe mit wechselnden Zahlen in der Beschriftung. */
const BY_PATTERN: [RegExp, Look][] = [
  [/^Paket \d+ sichern$/, 'hauptknopf'],
  [/^Neuen Code schicken/, 'neutral'],
  [/Anfragen? warte(t|n) auf dich$/, 'neutral'],
];

/** Welche Art die Tabelle vorsieht; `null`, wenn der Knopf hier noch nicht eingeordnet ist. */
const expectedLook = (button: Seen): Look | null =>
  BY_PLACE[button.name]?.(button) ?? BY_NAME.get(button.name) ?? BY_PATTERN.find(([pattern]) => pattern.test(button.name))?.[1] ?? null;

/** Alle sichtbaren Knöpfe mit ihrem Aussehen, an Farbe und Rahmen abgelesen. */
export function visibleButtons(page: Page): Promise<Seen[]> {
  return page.evaluate((noButtons) => {
    const numbers = (color: string) => (color.match(/[\d.]+/g) ?? []).map(Number);
    const hue = ([r = 0, g = 0, b = 0]: number[]) => {
      if (g > r + 30 && g > b + 30) return 'grün';
      if (r > g + 60 && r > b + 60) return 'rot';
      return b > r + 90 && b > g + 90 ? 'blauviolett' : 'grau';
    };
    const lookOf = (button: Element): Look => {
      const style = getComputedStyle(button);
      const fill = numbers(style.backgroundColor);
      const frame = /inset/.test(style.boxShadow) ? numbers(style.boxShadow.slice(0, style.boxShadow.indexOf(')'))) : null;
      if (fill.length === 4 && fill[3] === 0) {
        // Hell ein kräftiges, dunkel ein helles Rot: Beim Rahmen zählt nur, dass Rot überwiegt.
        const red = (color: number[]) => color[0]! > color[1]! + 60 && color[0]! > color[2]! + 60;
        return frame && red(frame) && red(numbers(style.color)) ? 'weg hier' : 'nur Schrift';
      }
      const kinds = { grün: 'übernehmen', rot: 'endgültig', blauviolett: 'hauptknopf' } as const;
      const color = hue(fill);
      if (color !== 'grau') return kinds[color];
      return frame ? 'neutral' : 'nur Schrift';
    };
    const nameOf = (button: Element) => (button.getAttribute('aria-label') ?? button.textContent ?? '').trim();
    // Liegt ein Fenster darüber, zählt nur, was darin steht; der Rest war vorher dran.
    const open = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document;
    return [...open.querySelectorAll('button')]
      .filter((button) => !button.matches(noButtons) && button.checkVisibility() && button.getBoundingClientRect().width > 0)
      .map((button) => {
        const beside = [...button.parentElement!.querySelectorAll(':scope > button')].map(nameOf);
        return {
          // In der Mitspielerliste nennt der vorgelesene Name die Person; auf dem Knopf steht nur, was er tut.
          name: button.closest('.player-list') ? button.textContent!.trim() : nameOf(button),
          look: lookOf(button),
          disabled: button.disabled,
          besideCancel: beside.includes('Abbrechen'),
          besideKeep: beside.includes('So lassen'),
          inQueueNews: button.closest('.queue-news') !== null,
        };
      });
  }, NO_BUTTONS);
}

/** Welche Knöpfe anders aussehen, als die Tabelle verlangt. */
export async function lookProblems(page: Page): Promise<string[]> {
  return (await visibleButtons(page))
    .map((button) => ({ ...button, expected: expectedLook(button) }))
    .filter(({ look, expected }) => look !== expected)
    .map(({ name, look, expected }) => `„${name}“ ist „${look}“, soll „${expected ?? 'in buttons.ts eingeordnet'}“ sein`);
}

export const lookOf = async (page: Page, name: string) => (await visibleButtons(page)).find((button) => button.name === name)?.look;

/** Was sich beim Antippen ändern darf. */
export const pressStyle = (button: Locator) =>
  button.evaluate((element) => {
    const { transform, filter, boxShadow, transitionDuration } = getComputedStyle(element);
    return { transform, filter, boxShadow, transitionDuration };
  });

/** Legt den Finger auf den Knopf, ohne ihn zu heben. */
export async function pressDown(page: Page, button: Locator) {
  await button.scrollIntoViewIfNeeded();
  const box = (await button.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
}

/** Zieht den Finger weg und hebt ihn dort; das zählt nicht als Tipp. */
export async function pressAway(page: Page) {
  await page.mouse.move(0, 0);
  await page.mouse.up();
}
