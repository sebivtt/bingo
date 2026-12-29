const MIN_LENGTH = 2;
const MAX_LENGTH = 20;

/** Ergebnis der Prüfung eines Anzeigenamens; `name` ist immer die bereinigte Fassung. */
export type DisplayNameCheck = { ok: boolean; name: string };

/**
 * Länge eines Texts in Zeichen, wie man sie sieht: Ein Emoji wie ⛷️ zählt als eines, obwohl es intern aus mehreren
 * besteht. Gilt für Anzeigename, Titel (#32) und Ablehnungsgrund (#8).
 */
export function textLength(text: string): number {
  return [...new Intl.Segmenter('de', { granularity: 'grapheme' }).segment(text)].length;
}

/** Prüft einen Anzeigenamen (Issue #3, F4): Leerzeichen am Rand fallen weg, danach 2–20 Zeichen (`textLength`). */
export function checkDisplayName(input: string): DisplayNameCheck {
  const name = input.trim();
  const length = textLength(name);
  return { ok: length >= MIN_LENGTH && length <= MAX_LENGTH, name };
}
