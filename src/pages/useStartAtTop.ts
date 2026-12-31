import { useLayoutEffect } from 'react';

/**
 * Zeigt eine Seite beim Öffnen von oben. Für Seiten, deren Knopf auf der Startseite unter den Spielen steht (Issue 134):
 * Sonst begännen sie so weit unten, wie man dort gerollt war.
 */
export function useStartAtTop() {
  // Mit geschweiften Klammern: `scrollTo` liefert in neuem Chrome einen Wert, den React sonst als Aufräumfunktion aufriefe (#90).
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, []);
}
