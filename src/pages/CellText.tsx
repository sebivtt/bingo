import { useLayoutEffect, useRef } from 'react';
import { isShortKeyword, needsKeyword, type Task } from '../lib/boardRules';

/** Ob rechts etwas abgeschnitten ist oder, bei einem Stichwort, unten etwas fehlt (dort steht sonst „…“). */
function isCut(text: HTMLElement, whole: boolean): boolean {
  const box = text.getBoundingClientRect();
  const range = document.createRange();
  range.selectNodeContents(text);
  const lines = [...range.getClientRects()].filter((line) => line.top < box.bottom - 1);
  return lines.some((line) => line.right > box.right + 0.5) || (whole && text.scrollHeight > text.clientHeight + 1);
}

/**
 * Passt die wenigen Texte an, für die die Größen aus dem Stylesheet nicht reichen (#86): erst kleinere Schrift
 * (`tight`), dann Umbruch an beliebiger Stelle (`break`). Nötig, weil Safari ein Wort vor der ersten Trennstelle nicht
 * umbricht, auch wenn das Stück davor zu breit ist (z. B. „Schwimm-bad“); das Stylesheet allein erkennt das nicht.
 */
function fitText(text: HTMLElement, whole: boolean) {
  delete text.dataset.fit;
  for (const step of ['tight', 'break']) {
    if (!isCut(text, whole)) return;
    text.dataset.fit = step;
  }
}

/**
 * Was auf einem Feld steht: bei 6×6 und 7×7 das Stichwort (SPL-06), sonst die Aufgabe; ohne Aufgabe nichts. Kurze
 * Stichwörter bekommen eine größere Schrift (#86; Größen in src/index.css).
 */
export function CellText({ task, size }: { task: Task | undefined; size: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const keyword = needsKeyword(size) ? task?.keyword : null;
  const whole = Boolean(keyword);
  const filled = task !== undefined;

  // Nach jedem Zeichnen, weil auch Haken und „wartet“ den Platz ändern; vor dem Anzeigen, damit nichts springt.
  useLayoutEffect(() => {
    if (ref.current) fitText(ref.current, whole);
  });

  // Dreht man das Handy oder ändert die Textgröße, ändert sich die Größe des Texts, ohne dass React neu zeichnet.
  useLayoutEffect(() => {
    const text = ref.current;
    if (!text) return;
    const observer = new ResizeObserver(() => fitText(text, whole));
    observer.observe(text);
    return () => observer.disconnect();
  }, [whole, filled]);

  if (!task) return null;
  return (
    <span ref={ref} className={keyword && isShortKeyword(keyword) ? 'cell-text short' : 'cell-text'}>
      {keyword || task.text}
    </span>
  );
}
