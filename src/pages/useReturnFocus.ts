import { useEffect, useRef } from 'react';
import { cellNumber, type Cell } from '../lib/boardRules';

/**
 * Setzt den Fokus der Tastatur und der Vorlesefunktion, aber nur, wenn er gerade nirgends steht: Ist inzwischen etwas anderes
 * offen, bleibt er dort. Ohne Rollen, damit die Seite beim Schließen eines Fensters nicht springt.
 */
function focusIfLost(element: HTMLElement | null | undefined) {
  const { activeElement, body } = document;
  if (activeElement === null || activeElement === body) element?.focus({ preventScroll: true });
}

/**
 * Nach dem Schließen des Fensters eines Felds steht der Fokus wieder auf diesem Feld; gibt es es nicht mehr oder lässt es sich
 * nicht mehr antippen, auf dem Brett, ohne Brett auf der Überschrift der Seite (Issue 87, D4, G206). Ohne das stünde er im Nichts, weil das Fenster ganz verschwindet,
 * und VoiceOver begänne wieder oben auf der Seite. Liefert den Verweis für das Brett, dessen Kinder die Felder sind.
 */
export function useReturnFocus(open: Cell | null, size: number) {
  const board = useRef<HTMLDivElement>(null);
  const last = useRef<Cell | null>(null);
  useEffect(() => {
    const cell = last.current;
    last.current = open;
    if (open || !cell) return;
    const place = cell.row < size && cell.column < size ? board.current?.children[cellNumber(cell, size) - 1] : undefined;
    const rest = board.current ?? document.querySelector<HTMLElement>('main h1');
    focusIfLost(place instanceof HTMLButtonElement && !place.disabled ? place : rest);
  }, [open, size]);
  return board;
}

/**
 * Hat sich die Spielseite nach Start oder Ende neu aufgebaut (`rebuilt`), steht der Fokus auf ihrer Überschrift: Was ihn
 * vorher hatte, gibt es nicht mehr (Issue 87, G206). Liefert, was die Überschrift dafür braucht.
 */
export function useTitleFocus(rebuilt: boolean) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (rebuilt) focusIfLost(ref.current);
  }, [rebuilt]);
  return { ref, tabIndex: -1 };
}
