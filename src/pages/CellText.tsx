import { isShortKeyword, needsKeyword, type Task } from '../lib/boardRules';

/**
 * Was auf einem Feld steht: bei 6×6 und 7×7 das Stichwort (SPL-06), sonst die Aufgabe; ohne Aufgabe nichts. Kurze
 * Stichwörter bekommen eine größere Schrift (#86; Größen in src/index.css).
 */
export function CellText({ task, size }: { task: Task | undefined; size: number }) {
  if (!task) return null;
  const keyword = needsKeyword(size) ? task.keyword : null;
  if (!keyword) return <span className="cell-text">{task.text}</span>;
  return <span className={isShortKeyword(keyword) ? 'cell-text short' : 'cell-text'}>{keyword}</span>;
}
