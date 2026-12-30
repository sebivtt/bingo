// Regeln zu Videos, die ohne Datenbank gelten (Issue #10, NAW-02, NAW-03): Länge, Größe und Wortlaut. Wer hochladen,
// ansehen und löschen darf, prüfen Datenbank und Speicher selbst (supabase/migrations/20261230150000_videos.sql).

/** Wortlaut aus dem Issue #10, „Beispiel“; `changed`, `unavailable`, `unusable` und `cannotRecord` hat die KI ergänzt. */
export const VIDEO_MESSAGES = {
  tooLong: 'Das Video ist länger als 30 Sekunden. Kürze es in der Fotos-App oder nimm es hier auf.',
  tooBig: 'Das Video ist zu groß (höchstens 25 MB). Nimm es hier auf.',
  notAVideo: 'Diese Datei ist kein Video.',
  uploadFailed: 'Das Video konnte nicht hochgeladen werden. Versuch es noch einmal.',
  cameraDenied: 'Bitte erlaube den Zugriff auf Kamera und Mikrofon in den Einstellungen.',
  changed: 'Das Video hat sich inzwischen geändert.',
  unavailable: 'Das Video lädt gerade nicht.',
  unusable: 'Dieses Video lässt sich hier nicht verwenden. Nimm es hier auf.',
  cannotRecord: 'Hier lässt sich gerade kein Video aufnehmen. Wähle eins aus der Mediathek.',
} as const;

/** Meldung zu einem zu langen oder zu großen Video; `null`, wenn es passt. */
export function videoProblem(_seconds: number, _bytes: number): string | null {
  return null;
}

/** Zeit wie auf der Karte: „0:12“. */
export function clock(_seconds: number): string {
  return '';
}

/** „Video wird hochgeladen … 40 %“. */
export function uploadingVideo(_percent: number): string {
  return '';
}

/** Das Vorschaubild zu einem Video; es liegt unter demselben Namen bei den Fotos. */
export function thumbnailOf(_video: string): string {
  return '';
}
