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

/** Höchstens so lange nimmt die App auf (NAW-02). */
export const MAX_SECONDS = 30;

/** Höchstens so groß; dieselbe Grenze prüft der Speicher selbst (V42). */
const MAX_BYTES = 25 * 1024 * 1024;

/** Auf 30 Sekunden gekürzte Videos sind oft ein paar Bilder länger. */
const TOLERANCE_SECONDS = 0.5;

/** Meldung zu einem zu langen oder zu großen Video; `null`, wenn es passt. */
export function videoProblem(seconds: number, bytes: number): string | null {
  if (seconds > MAX_SECONDS + TOLERANCE_SECONDS) return VIDEO_MESSAGES.tooLong;
  return bytes > MAX_BYTES ? VIDEO_MESSAGES.tooBig : null;
}

/** Länge in ganzen Sekunden, wie sie gespeichert und angezeigt wird: mindestens 1, höchstens 30. */
export function wholeSeconds(seconds: number): number {
  return Math.min(MAX_SECONDS, Math.max(1, Math.round(seconds)));
}

/** Zeit wie auf der Karte: „0:12“. */
export function clock(seconds: number): string {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** „Video wird hochgeladen … 40 %“. */
export function uploadingVideo(percent: number): string {
  return `Video wird hochgeladen … ${percent} %`;
}

/** Ob eine Datei im Speicher ein Video ist; sonst ist sie ein Foto oder Vorschaubild. */
export function isVideo(path: string): boolean {
  return /\.(mp4|mov)$/.test(path);
}

/** Das Vorschaubild zu einem Video; es liegt unter demselben Namen bei den Fotos. */
export function thumbnailOf(video: string): string {
  return video.replace(/\.(mp4|mov)$/, '.thumb.jpg');
}
