import { MESSAGES, type ActionResult } from './auth';
import { alreadyAnswered } from './confirmationRules';
import { run } from './games';
import { shrinkPhoto } from './photoFile';
import { PHOTO_MESSAGES } from './photoRules';
import { PLAY_MESSAGES } from './playRules';
import { callOrRefuse, type Refusals } from './refusals';
import { supabase } from './supabase';
import { VIDEO_MESSAGES, isVideo, thumbnailOf } from './videoRules';

// Zugang der App zu den Fotos (Issue #9); was für Videos (#10) genauso gilt, auch. Die Datei liegt im Speicher, welche zu
// welchem Feld gehört, in der Datenbank; beide prüfen die Rechte selbst (supabase/migrations/20261230120000_photos.sql und
// 20261230150000_videos.sql).

/** Fotos und Vorschaubilder liegen im einen Speicher, Videos im anderen (#10). */
export const bucketOf = (path: string) => (isVideo(path) ? 'evidence-videos' : 'evidence');
const files = (bucket = 'evidence') => supabase.storage.from(bucket);

/** Teilt Pfade nach ihrem Speicher auf; ohne leere Teile. */
function byBucket(paths: string[]): [string, string[]][] {
  return ['evidence', 'evidence-videos'].flatMap((bucket): [string, string[]][] => {
    const own = paths.filter((path) => bucketOf(path) === bucket);
    return own.length > 0 ? [[bucket, own]] : [];
  });
}

/** Wie lange ein Link zu einem Foto oder Video gilt, in Sekunden (Akzeptanzkriterium „etwa eine Stunde“). */
export const LINK_SECONDS = 3600;

/** Ablehnungen der Datenbank; sie heißen bei Videos genauso, nur der Satz in der App ist ein anderer (#10). */
const refusals = (messages: { uploadFailed: string; changed: string }): Refusals => ({
  photo_missing: () => messages.uploadFailed,
  photo_changed: () => messages.changed,
  photo_gone: () => messages.changed,
  game_ended: () => PLAY_MESSAGES.gameOver,
  // Jemand hat bestätigt, während es hochlud (#50, M14).
  already_confirmed: (name) => alreadyAnswered('confirmed', name),
});

/** Zu welchem eigenen Feld ein Foto oder Video gehört; `replaces` ist das bisherige, falls es eins gibt. */
export type PhotoTarget = { gameId: string; userId: string; taskId: string; replaces: string | null };

/** Ergebnis einer Änderung; `refused`: Inzwischen gilt etwas anderes, die Anzeige gehört neu geladen. */
export type PhotoResult = { error: ActionResult; refused: boolean };

/** Ergebnis des Hochladens: die Datei, bei Videos ihre Länge, und seit wann das Feld erledigt ist. */
export type SaveResult = PhotoResult & { photo: string; seconds: number | null; checkedAt: string | null };

/**
 * Löscht freigegebene Dateien aus dem Speicher. Scheitert das (z. B. im Funkloch), ist für die Person nichts zu tun:
 * Sehen kann die Dateien schon niemand mehr, und `deleteLeftovers` holt es beim nächsten Öffnen nach.
 */
async function deleteFiles(paths: string[]): Promise<void> {
  await Promise.all(byBucket(paths).map(([bucket, own]) => run(() => files(bucket).remove(own))));
}

/** Löscht ein freigegebenes Foto oder ein Video samt Vorschaubild. */
export const deleteEvidence = (path: string) => deleteFiles(isVideo(path) ? [path, thumbnailOf(path)] : [path]);

/**
 * Löscht Dateien, die zu keinem Foto oder Video mehr gehören: nach einem gescheiterten Löschen, nach dem Entfernen oder
 * Austreten und nach dem Löschen eines Kontos (S60–S63). Läuft im Hintergrund, wiederholbar und ohne Meldung (G44).
 */
export async function deleteLeftovers(): Promise<void> {
  const { data } = await run(() => supabase.rpc('evidence_leftovers'));
  await deleteFiles((data ?? []) as string[]);
}

/** Name für eine neue Datei zu diesem Feld; nichts wird je überschrieben. */
export const newPath = ({ gameId, userId, taskId }: PhotoTarget, ending: string) =>
  `${gameId}/${userId}/${taskId}/${crypto.randomUUID()}.${ending}`;

/**
 * Ordnet eine hochgeladene Datei ihrem Feld zu; erst damit ist es erledigt. Es zählt der Zeitpunkt auf dem Handy, sobald
 * hochgeladen ist (S31). Nahm der Speicher die Datei nicht an, fragt die App trotzdem die Datenbank: Sie weiß, warum,
 * z. B. weil das Spiel vorbei ist (V35). `call` ist die Funktion der Datenbank mit ihren eigenen Angaben.
 */
export async function register(
  target: PhotoTarget,
  { photo, seconds }: { photo: string; seconds: number | null },
  call: { name: string; args: Record<string, unknown> },
  messages: { uploadFailed: string; changed: string },
): Promise<SaveResult> {
  const { taskId, replaces } = target;
  const saved = await callOrRefuse<string>(
    call.name,
    { task: taskId, replaces, phone_time: new Date().toISOString(), ...call.args },
    refusals(messages),
  );
  if (saved.data) {
    if (replaces) void deleteEvidence(replaces);
    return { photo, seconds, checkedAt: saved.data, error: null, refused: false };
  }
  // Nur nach einer klaren Ablehnung: Ging bloß die Antwort verloren, gilt die Datei vielleicht schon.
  if (saved.refused) void deleteEvidence(photo);
  const error = saved.error === MESSAGES.offline || saved.refused ? saved.error! : messages.uploadFailed;
  return { photo, seconds, checkedAt: null, error, refused: saved.refused };
}

/** „Foto hinzufügen“ und „Foto ersetzen“: verkleinern, hochladen, dann dem Feld zuordnen. */
export async function savePhoto(target: PhotoTarget, file: File): Promise<SaveResult> {
  const photo = newPath(target, 'jpg');
  const failed = (error: string) => ({ photo, seconds: null, checkedAt: null, error, refused: false });
  const image = await shrinkPhoto(file);
  if (!image) return failed(PHOTO_MESSAGES.notAPhoto);
  // Zwischenspeicher sollen ein Foto höchstens so lange behalten, wie ein Link gilt: Es kann gelöscht werden (V33).
  const uploaded = await run(() =>
    files().upload(photo, image, { contentType: 'image/jpeg', cacheControl: String(LINK_SECONDS) }),
  );
  if (uploaded.error === MESSAGES.offline) return failed(MESSAGES.offline);
  return register(target, { photo, seconds: null }, { name: 'add_photo', args: { photo } }, PHOTO_MESSAGES);
}

/** Löscht das eigene Foto oder Video oder entfernt als Ersteller ein fremdes; im laufenden Spiel ist das Feld danach offen. */
export async function removePhoto(photo: string): Promise<PhotoResult> {
  const messages = isVideo(photo) ? VIDEO_MESSAGES : PHOTO_MESSAGES;
  const { error, refused } = await callOrRefuse('remove_photo', { photo }, refusals(messages));
  if (!error) void deleteEvidence(photo);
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

/** Zeitlich begrenzte Links zu Fotos, Videos und Vorschaubildern; was sich gerade nicht holen lässt, fehlt im Ergebnis. */
export async function photoLinks(photos: string[]): Promise<Map<string, string>> {
  const now = Date.now();
  const missing = photos.filter((photo) => (links.get(photo)?.until ?? 0) < now);
  if (missing.length > 0) {
    const signed = await Promise.all(
      byBucket(missing).map(([bucket, own]) => run(() => files(bucket).createSignedUrls(own, LINK_SECONDS))),
    );
    for (const { path, signedUrl } of signed.flatMap(({ data }) => data ?? [])) {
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
