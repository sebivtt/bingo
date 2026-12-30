import type { BoardCell } from './playRules';
import type { Noun } from './photoRules';

// Regeln zum Sichern von Fotos und Videos, die ohne Datenbank gelten (Issue #42, NAW-06): Pakete und Wortlaut.

/** So viele Fotos und Videos gibt „Meine Fotos und Videos sichern“ auf einmal an das Teilen-Menü (S62). */
export const PACK_SIZE = 20;

export function ownFiles(cells: BoardCell[]): string[] {
  return cells.length > 0 ? [] : [];
}

export function packsOf(files: string[]): string[][] {
  return [files];
}

export function countLine(files: string[]): string {
  return String(files.length);
}

export function fileName(path: string, number?: number): string {
  return `${path}${number ?? ''}`;
}

export function fileType(path: string): string {
  return path;
}

export function saveFailed(noun: Noun): string {
  return noun;
}
