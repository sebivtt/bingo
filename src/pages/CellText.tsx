import { useLayoutEffect, useRef } from 'react';
import { isShortKeyword, needsKeyword, type Task } from '../lib/boardRules';

/** Die sichtbaren Zeilen eines Texts; hinter dem „…“ rechnet Safari unsichtbar weiter. */
function linesOf(text: HTMLElement): DOMRect[] {
  const range = document.createRange();
  range.selectNodeContents(text);
  const { bottom } = text.getBoundingClientRect();
  return [...range.getClientRects()].filter((line) => line.top < bottom - 1);
}

/** Ob rechts etwas abgeschnitten ist oder, bei einem Stichwort, unten etwas fehlt (dort steht sonst „…“). */
function isCut(text: HTMLElement, whole: boolean): boolean {
  const { right } = text.getBoundingClientRect();
  return linesOf(text).some((line) => line.right > right + 0.5) || (whole && text.scrollHeight > text.clientHeight + 1);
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

/** Rand des Felds, in dem kein Text stehen darf: so breit wie der Rahmen einer vollen Reihe (src/index.css, `.cell`). */
const FRAME = 3;

/** Ob der Text in größerer Schrift ganz ins Feld passt; Wörter werden dann nicht getrennt, zu lange ragen also hinaus. */
function hasRoom(text: HTMLElement, cell: HTMLElement): boolean {
  const box = cell.getBoundingClientRect();
  // Ist der Text zu hoch, schiebt er das Band „wartet“ unten aus dem Feld.
  const band = cell.querySelector('.cell-waiting');
  const bottom = band ? band.getBoundingClientRect().bottom : text.getBoundingClientRect().bottom + FRAME;
  if (bottom > box.bottom + 0.5) return false;
  return linesOf(text).every((line) => line.left >= box.left + FRAME - 0.5 && line.right <= box.right - FRAME + 0.5);
}

/** Um so viel wächst die Schrift je Stufe, als Anteil der üblichen Größe im Feld. */
const STEP = 0.05;
/** Weniger Stufen sieht man kaum; dann bleibt die Aufgabe, wie sie ist, und das Brett ruhiger. */
const MIN_STEPS = 2;

/**
 * Macht eine Aufgabe so groß, wie das Feld es erlaubt, höchstens wie den übrigen Text (Issue 186). Was größer nicht ganz und
 * ohne Trennung hineinpasst, bleibt, wie es ist. Der Wert ist ein Vielfaches der üblichen Größe, damit die Schrift der
 * Textgröße des iPhones weiter folgt; die Obergrenze setzt das Stylesheet.
 */
function growText(text: HTMLElement) {
  delete text.dataset.grown;
  const cell = text.closest<HTMLElement>('[data-cell]');
  // Was schon in üblicher Schrift mit „…“ endet, ist eine lange Aufgabe und bleibt, wie sie ist.
  if (!cell || isCut(text, true)) return;
  const limit = parseFloat(getComputedStyle(document.documentElement).fontSize) / parseFloat(getComputedStyle(text).fontSize);
  const grow = (step: number) => text.style.setProperty('--cell-growth', String(1 + step * STEP));
  // `fits` passt sicher, `tooBig` nicht.
  let fits = MIN_STEPS - 1;
  let tooBig = Math.ceil((limit - 1) / STEP) + 1;
  text.dataset.grown = '';
  while (tooBig - fits > 1) {
    const middle = Math.floor((fits + tooBig) / 2);
    grow(middle);
    if (hasRoom(text, cell)) fits = middle;
    else tooBig = middle;
  }
  grow(fits);
  if (fits < MIN_STEPS) delete text.dataset.grown;
}

type Props = {
  text: string;
  /** Ein Stichwort muss ganz dastehen; eine Aufgabe darf mit „…“ enden. */
  whole?: boolean;
  /** Kurzes Stichwort in größerer Schrift (#86). */
  short?: boolean;
  /** So groß, wie das Feld es erlaubt (Issue 186). */
  grows?: boolean;
};

/** Der Text auf einem Feld; er misst nach, ob er hineinpasst (Größen in src/index.css). */
export function CellText({ text, whole = false, short = false, grows = false }: Props) {
  const ref = useRef<HTMLSpanElement>(null);
  const fit = (element: HTMLElement) => {
    delete element.dataset.grown;
    fitText(element, whole);
    if (grows && !element.dataset.fit) growText(element);
  };

  // Nach jedem Zeichnen, weil auch Haken und „wartet“ den Platz ändern; vor dem Anzeigen, damit nichts springt.
  useLayoutEffect(() => {
    if (ref.current) fit(ref.current);
  });

  // Dreht man das Handy oder ändert die Textgröße, ändert sich die Größe des Texts, ohne dass React neu zeichnet.
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(() => fit(element));
    observer.observe(element);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `fit` ist bei jedem Zeichnen neu, hängt aber nur davon ab
  }, [whole, grows]);

  return (
    <span ref={ref} className={short ? 'cell-text short' : 'cell-text'}>
      {text}
    </span>
  );
}

/** Was auf einem Feld mit Aufgabe steht: bei 6×6 und 7×7 das Stichwort (SPL-06), das nie wächst, sonst die Aufgabe. */
export function TaskText({ task, size, grows }: { task: Task; size: number; grows: boolean }) {
  const keyword = needsKeyword(size) ? task.keyword : null;
  if (keyword) return <CellText text={keyword} whole short={isShortKeyword(keyword)} />;
  return <CellText text={task.text} grows={grows && !needsKeyword(size)} />;
}
