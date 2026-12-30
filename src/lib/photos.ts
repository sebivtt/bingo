import { MESSAGES, type ActionResult } from './auth';
import { run } from './games';
import { shrinkPhoto } from './photoFile';
import { PHOTO_MESSAGES } from './photoRules';
import { PLAY_MESSAGES } from './playRules';
import { callOrRefuse, type Refusals } from './refusals';
import { supabase } from './supabase';

// Zugang der App zu den Fotos (Issue #9). Die Datei liegt im Speicher, welches Foto zu welchem Feld gehört, in der
// Datenbank; beide prüfen die Rechte selbst (supabase/migrations/20261230120000_photos.sql).

const files = () => supabase.storage.from('evidence');

/** Wie lange ein Link zu einem Foto gilt, in Sekunden (Akzeptanzkriterium „etwa eine Stunde“). */
const LINK_SECONDS = 3600;

const REFUSALS: Refusals = {
  photo_missing: () => PHOTO_MESSAGES.uploadFailed,
  photo_changed: () => PHOTO_MESSAGES.changed,
  photo_gone: () => PHOTO_MESSAGES.changed,
  game_ended: () => PLAY_MESSAGES.gameOver,
};

/** Zu welchem eigenen Feld ein Foto gehört; `replaces` ist das bisherige, falls es eins gibt. */
export type PhotoTarget = { gameId: string; userId: string; taskId: string; replaces: string | null };

/** Ergebnis einer Änderung; `refused`: Inzwischen gilt etwas anderes, die Anzeige gehört neu geladen. */
export type PhotoResult = { error: ActionResult; refused: boolean };

/**
 * Löscht freigegebene Dateien aus dem Speicher. Scheitert das (z. B. im Funkloch), ist für die Person nichts zu tun:
 * Sehen kann die Dateien schon niemand mehr, und `deleteLeftovers` holt es beim nächsten Öffnen nach.
 */
async function deleteFiles(paths: string[]): Promise<void> {
  await run(() => files().remove(paths));
}

/**
 * Löscht Dateien, die zu keinem Foto mehr gehören: nach einem gescheiterten Löschen, nach dem Entfernen oder Austreten
 * und nach dem Löschen eines Kontos (S60, S61). Läuft im Hintergrund, wiederholbar und ohne Meldung (G44).
 */
export async function deleteLeftovers(): Promise<void> {
  const { data } = await run(() => supabase.rpc('evidence_leftovers'));
  const paths = (data ?? []) as string[];
  if (paths.length > 0) await deleteFiles(paths);
}

/**
 * „Foto hinzufügen“ und „Foto ersetzen“: verkleinern, hochladen, dann dem Feld zuordnen; erst damit ist es erledigt. Es
 * zählt der Zeitpunkt auf dem Handy, sobald das Foto hochgeladen ist (S31). Nimmt der Speicher das Foto nicht an, fragt
 * die App trotzdem die Datenbank: Sie weiß, warum, z. B. weil das Spiel vorbei ist (V35).
 */
export async function savePhoto(
  target: PhotoTarget,
  file: File,
): Promise<PhotoResult & { photo: string; checkedAt: string | null }> {
  const { gameId, userId, taskId, replaces } = target;
  const photo = `${gameId}/${userId}/${taskId}/${crypto.randomUUID()}.jpg`;
  const failed = (error: string, refused = false) => ({ photo, checkedAt: null, error, refused });
  const image = await shrinkPhoto(file);
  if (!image) return failed(PHOTO_MESSAGES.notAPhoto);
  // Zwischenspeicher sollen ein Foto höchstens so lange behalten, wie ein Link gilt: Es kann gelöscht werden (V33).
  const uploaded = await run(() =>
    files().upload(photo, image, { contentType: 'image/jpeg', cacheControl: String(LINK_SECONDS) }),
  );
  if (uploaded.error === MESSAGES.offline) return failed(MESSAGES.offline);
  const saved = await callOrRefuse<string>(
    'add_photo',
    { task: taskId, photo, replaces, phone_time: new Date().toISOString() },
    REFUSALS,
  );
  if (saved.data) {
    if (replaces) void deleteFiles([replaces]);
    return { photo, checkedAt: saved.data, error: null, refused: false };
  }
  // Nur nach einer klaren Ablehnung: Ging bloß die Antwort verloren, gilt das Foto vielleicht schon.
  if (saved.refused) void deleteFiles([photo]);
  return failed(saved.error === MESSAGES.offline || saved.refused ? saved.error! : PHOTO_MESSAGES.uploadFailed, saved.refused);
}

/** Löscht das eigene Foto oder entfernt als Ersteller ein fremdes; im laufenden Spiel ist das Feld danach offen. */
export async function removePhoto(photo: string): Promise<PhotoResult> {
  const { error, refused } = await callOrRefuse('remove_photo', { photo }, REFUSALS);
  if (!error) void deleteFiles([photo]);
  return { error, refused };
}

/** So lange vorher holt die App einen neuen, damit er beim Ansehen nicht gerade abläuft. */
const LINK_MARGIN_MS = 10 * 60_000;

/**
 * Schon geholte Links. Ein neuer Link hieße für den Browser ein neues Bild; so lädt dasselbe Foto beim Zurückkehren in
 * die App nicht jedes Mal neu (Datenvolumen, docs/betrieb.md).
 */
const links = new Map<string, { url: string; until: number }>();

/** Vergisst einen Link, dessen Bild nicht geladen hat; ein neuer ist für den Browser ein neuer Versuch. */
export function forgetLink(url: string): void {
  for (const [photo, link] of links) if (link.url === url) links.delete(photo);
}

/** Zeitlich begrenzte Links zu Fotos; ein Foto, das sich gerade nicht holen lässt, fehlt im Ergebnis. */
export async function photoLinks(photos: string[]): Promise<Map<string, string>> {
  const now = Date.now();
  const missing = photos.filter((photo) => (links.get(photo)?.until ?? 0) < now);
  if (missing.length > 0) {
    const { data } = await run(() => files().createSignedUrls(missing, LINK_SECONDS));
    for (const { path, signedUrl } of data ?? []) {
      if (path && signedUrl) links.set(path, { url: signedUrl, until: now + LINK_SECONDS * 1000 - LINK_MARGIN_MS });
    }
  }
  return new Map(
    photos.flatMap((photo): [string, string][] => {
      const link = links.get(photo);
      return link && link.until >= now ? [[photo, link.url]] : [];
    }),
  );
}
