// Regeln zu Fotos, die ohne Datenbank gelten (Issue #9, NAW-01, NAW-03): Größe und Wortlaut. Wer hochladen, ansehen und
// löschen darf, prüfen Datenbank und Speicher selbst (supabase/migrations/20261230120000_photos.sql).

/** Statt eines Fotos oder Videos, das ohne Netz nicht zu sehen ist (Issue #40, G34). */
export const OFFLINE_EVIDENCE = 'Ohne Netz nicht verfügbar';

/** Wortlaut aus dem Issue #9, „Beispiel“; `changed` und `unavailable` hat die KI ergänzt. */
export const PHOTO_MESSAGES = {
  uploading: 'Foto wird hochgeladen …',
  uploadFailed: 'Das Foto konnte nicht hochgeladen werden. Versuch es noch einmal.',
  notAPhoto: 'Diese Datei ist kein Foto.',
  changed: 'Das Foto hat sich inzwischen geändert.',
  unavailable: 'Das Foto lädt gerade nicht.',
} as const;

/** Höchstens so viele Pixel an der langen Seite; mehr braucht kein Handy, und der Speicher ist knapp. */
const LONG_SIDE_MAX = 1600;

/** Größe eines Fotos nach dem Verkleinern; kleinere bleiben, wie sie sind. */
export function photoSize(width: number, height: number, longSide = LONG_SIDE_MAX): { width: number; height: number } {
  const scale = Math.min(1, longSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Abschnitte eines JPEG mit Metadaten: Exif und XMP, Photoshop, Kommentare. Das Farbprofil gehört nicht dazu. */
const METADATA_MARKERS = [0xe1, 0xed, 0xfe];

/** Ab hier folgen in einem JPEG nur noch die Bilddaten. */
const START_OF_PICTURE = 0xda;

/**
 * Entfernt Metadaten aus einem fertigen JPEG (S38). Die Ortsangaben sind durch das Neumalen schon weg; Safari schreibt
 * beim Speichern aber einen eigenen Block hinein (Farbraum und Größe), und was darin steht, bestimmt der Browser.
 */
export function withoutMetadata(jpeg: Uint8Array): Uint8Array<ArrayBuffer> {
  const kept: number[][] = [];
  // Hinter der Kennung des Dateiformats (2 Byte) reihen sich Abschnitte: 0xFF, Art, Länge (2 Byte, zählt sich mit).
  let position = 2;
  while (jpeg[position] === 0xff && jpeg[position + 1] !== START_OF_PICTURE) {
    const next = position + 2 + (jpeg[position + 2] ?? 0) * 256 + (jpeg[position + 3] ?? 0);
    if (!METADATA_MARKERS.includes(jpeg[position + 1] ?? 0)) kept.push([position, next]);
    position = next;
  }
  const parts = [jpeg.subarray(0, 2), ...kept.map(([from, to]) => jpeg.subarray(from, to)), jpeg.subarray(position)];
  const result = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

/** Wovon ein Satz spricht; Videos (#10) haben denselben Wortlaut wie Fotos. */
export type Noun = 'Foto' | 'Video';

/** Beschreibung eines Fotos für die Vorlesefunktion, z. B. „Foto zu ‚Kopfstand mit Skiern‘“. */
export function photoLabel(taskText: string, noun: Noun = 'Foto'): string {
  return `${noun} zu ‚${taskText}‘`;
}

/** Rückfrage vor dem Löschen des eigenen Fotos; nach dem Spielende bleibt der Haken (S35). */
export function deletePhotoQuestion(taskText: string, ended: boolean, noun: Noun = 'Foto'): string {
  return ended ? `${noun} löschen?` : `${noun} löschen und Haken bei ‚${taskText}‘ zurücknehmen?`;
}

/** „Annas“, nach einem Zischlaut mit Auslassungszeichen: „Jonas’“. */
function possessive(name: string): string {
  return /(s|ß|x|z|ce)$/i.test(name) ? `${name}’` : `${name}s`;
}

/** Rückfrage des Erstellers vor dem Entfernen eines fremden Fotos (S34); nach dem Spielende bleibt der Haken (S35). */
export function removePhotoQuestion(name: string, ended: boolean, noun: Noun = 'Foto'): string {
  const question = `${possessive(name)} ${noun} entfernen?`;
  return ended ? question : `${question} Das Feld ist dann wieder offen.`;
}

/** Hinweis an die Person, deren Foto der Ersteller entfernt hat (S34). */
export function removedByLabel(creatorName: string, noun: Noun = 'Foto'): string {
  return `${creatorName} hat dein ${noun} entfernt.`;
}
