// Lesbarkeit für die Rauchtests zum Erscheinungsbild (Issues #38 und #112).
import type { Page } from '@playwright/test';

/**
 * Lesbarkeit nach WCAG AA (V1): Jeder sichtbare Text und jedes Eingabefeld hat genug Kontrast zu seinem Hintergrund,
 * 4,5 : 1, große Schrift (ab 24 px oder ab 18,66 px fett) 3 : 1. Ausgegraute Knöpfe sind nach WCAG ausgenommen.
 * Liefert die Stellen, die das nicht schaffen.
 */
export function contrastProblems(page: Page) {
  return page.evaluate(() => {
    const parse = (color: string) => (color.match(/[\d.]+/g) ?? []).map(Number);
    const luminance = ([r, g, b]: number[]) => {
      const [R, G, B] = [r!, g!, b!].map((value) => {
        const v = value / 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * R! + 0.7152 * G! + 0.0722 * B!;
    };
    const background = (start: Element) => {
      for (let element: Element | null = start; element; element = element.parentElement) {
        const color = parse(getComputedStyle(element).backgroundColor);
        if (color.length === 3 || (color.length === 4 && color[3] === 1)) return color;
      }
      return [255, 255, 255];
    };
    const problems: string[] = [];
    const elements = [...document.querySelectorAll('body *')].filter((element) => {
      const hasText = [...element.childNodes].some((node) => node.nodeType === 3 && node.textContent!.trim() !== '');
      const box = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      const visible = box.width > 0 && box.height > 0 && style.visibility !== 'hidden' && style.opacity !== '0';
      return (hasText || element instanceof HTMLInputElement) && visible && !(element as HTMLButtonElement).disabled;
    });
    for (const element of elements) {
      const style = getComputedStyle(element);
      const size = parseFloat(style.fontSize);
      const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
      const [a, b] = [luminance(parse(style.color)), luminance(background(element))];
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      if (ratio < (large ? 3 : 4.5)) {
        problems.push(`${element.tagName} „${element.textContent!.trim().slice(0, 40)}“: ${ratio.toFixed(2)}`);
      }
    }
    return problems;
  });
}
