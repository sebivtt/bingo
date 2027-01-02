// Flächen zum Antippen (Issue #87, D7): mindestens 44 Punkte hoch, und keine liegt auf einer anderen (G208).
import type { Page } from '@playwright/test';

/** Kleinstes und normales iPhone; kleinste, übliche und große Textgröße. */
const WIDTHS = [320, 390];
const TEXT_SIZES = ['14px', '17px', '33px'];

/**
 * Was sich schlecht antippen lässt, in allen Breiten und Textgrößen. Ausgenommen sind nur die Felder des Bretts: Bei 7×7
 * gibt die Breite des iPhones nicht mehr her. Bei Schaltern zählt die ganze Zeile. Danach ist die Seite wie vorher.
 */
export async function tapProblems(page: Page): Promise<string[]> {
  const before = page.viewportSize()!;
  const textSize = await page.evaluate(() => document.documentElement.style.fontSize);
  const problems: string[] = [];
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: before.height });
    for (const size of TEXT_SIZES) {
      await page.evaluate((value) => (document.documentElement.style.fontSize = value), size);
      problems.push(...(await page.evaluate(measure)).map((problem) => `${width} Punkte, Schrift ${size}: ${problem}`));
    }
  }
  await page.setViewportSize(before);
  await page.evaluate((value) => (document.documentElement.style.fontSize = value), textSize);
  return problems;
}

/** Läuft im Browser. */
function measure(): string[] {
  // Liegt ein Fenster darüber, lässt sich nur antippen, was darin steht.
  const area = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document;
  const controls = [...area.querySelectorAll('button, a[href], input, select, textarea')]
    .filter((element) => !element.matches('[data-cell]') && element.checkVisibility())
    .map((element) => (element.matches('[type="checkbox"]') ? (element.closest('label') ?? element) : element));
  const targets = controls
    .map((element) => ({
      name: `${element.tagName.toLowerCase()} „${(element.getAttribute('aria-label') ?? element.textContent ?? '').trim().slice(0, 40)}“`,
      box: element.getBoundingClientRect(),
    }))
    .filter(({ box }) => box.width > 0);
  const small = targets.filter(({ box }) => box.height < 43.9).map(({ name, box }) => `${name} ist ${box.height.toFixed(1)} hoch`);
  const overlap = (a: DOMRect, b: DOMRect) =>
    Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
  const covered = targets.flatMap((one, index) =>
    targets.slice(index + 1).filter((other) => overlap(one.box, other.box)).map((other) => `${one.name} liegt auf ${other.name}`),
  );
  return [...small, ...covered];
}
