import type { BoardCell } from './playRules';
import type { Noun } from './photoRules';
import { isVideo } from './videoRules';

// Regeln zum Sichern von Fotos und Videos, die ohne Datenbank gelten (Issue #42, NAW-06): Pakete, Dateinamen und Wortlaut.

/** So viele Fotos und Videos gibt „Meine Fotos und Videos sichern“ auf einmal an das Teilen-Menü (S62). */
const PACK_SIZE = 20;

/** Die Fotos und Videos dieser Felder, die ältesten zuerst: So verschiebt ein neues kein schon gesichertes Paket. */
export function ownFiles(cells: BoardCell[]): string[] {
  const time = (cell: BoardCell) => Date.parse(cell.checkedAt ?? '') || 0;
  return [...cells].sort((a, b) => time(a) - time(b)).flatMap(({ photo }) => photo ?? []);
}

/** Teilt Dateien in Pakete zu je 20 auf; das letzte ist kleiner (S62). */
export function packsOf(files: string[]): string[][] {
  const count = Math.ceil(files.length / PACK_SIZE);
  return Array.from({ length: count }, (_, index) => files.slice(index * PACK_SIZE, (index + 1) * PACK_SIZE));
}

/** „12 Fotos und 3 Videos. Sie werden in Paketen zu je 20 gesichert.“; bei einem einzigen nur „1 Foto.“ */
export function countLine(files: string[]): string {
  const videos = files.filter(isVideo).length;
  const photos = files.length - videos;
  const parts = [photos > 0 ? `${photos} ${photos === 1 ? 'Foto' : 'Fotos'}` : '', videos > 0 ? `${videos} ${videos === 1 ? 'Video' : 'Videos'}` : ''];
  const counted = `${parts.filter(Boolean).join(' und ')}.`;
  return files.length === 1 ? counted : `${counted} Sie werden in Paketen zu je ${PACK_SIZE} gesichert.`;
}

const endingOf = (path: string) => path.slice(path.lastIndexOf('.') + 1);

/** Name einer gesicherten Datei; der Pfad im Speicher sagte niemandem etwas. In einem Paket hat jede ihre Nummer. */
export function fileName(path: string, number?: number): string {
  return `pisten-bingo${number === undefined ? '' : `-${number}`}.${endingOf(path)}`;
}

/** Art der Datei; daran erkennt das iPhone, ob es „Bild sichern“ oder „Video sichern“ anbietet. */
export function fileType(path: string): string {
  if (!isVideo(path)) return 'image/jpeg';
  return endingOf(path) === 'mov' ? 'video/quicktime' : 'video/mp4';
}

/** Ob ein Satz vom Foto oder vom Video spricht. */
export const nounOf = (path: string): Noun => (isVideo(path) ? 'Video' : 'Foto');

/** Meldung, wenn das Sichern scheitert (G45). */
export function saveFailed(noun: Noun): string {
  return `Das ${noun} konnte nicht gesichert werden. Versuch es noch einmal.`;
}

/** Dieselbe Meldung für ein Paket, z. B. „Paket 1 konnte nicht …“ (Wortlaut von der KI ergänzt). */
export function packFailed(number: number): string {
  return `Paket ${number} konnte nicht gesichert werden. Versuch es noch einmal.`;
}

/** Stand beim Laden: „Video wird geladen … 40 %“, bei einem Foto ohne Prozent, das geht schnell. */
export function loadingFile(noun: Noun, percent: number): string {
  return `${noun} wird geladen …${noun === 'Video' ? ` ${percent} %` : ''}`;
}

/** Stand beim Laden eines Pakets: „Paket 1 wird geladen … 3 von 20“. */
export function loadingPack(number: number, done: number, total: number): string {
  return `Paket ${number} wird geladen … ${done} von ${total}`;
}

/** Bitte um einen zweiten Tipp, wenn das Laden länger dauerte, als das Gerät nach einem Tipp auf das Teilen-Menü wartet. */
export function tapAgain(button: string): string {
  return `Fertig geladen. Tipp noch einmal auf „${button}“.`;
}
