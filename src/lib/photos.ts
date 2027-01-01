import { MESSAGES, type ActionResult } from './auth';
import { alreadyAnswered } from './confirmationRules';
import { answerWithin } from './connection';
import { run } from './games';
import { PHOTO_MESSAGES } from './photoRules';
import { PLAY_MESSAGES } from './playRules';
import { uploadBookmark, type EvidenceFile } from './queueStore';
import { callOrRefuse, type CallResult, type Refusals } from './refusals';
import { supabase } from './supabase';
import { uploadSmall, uploadWithProgress } from './upload';
import { VIDEO_MESSAGES, isVideo, thumbnailOf } from './videoRules';
import { problemOf } from './waitingRules';

// Zugang der App zu den Fotos (Issue #9); was für Videos (#10) genauso gilt, auch. Die Datei liegt im Speicher, welche zu
// welchem Feld gehört, in der Datenbank; beide prüfen die Rechte selbst (supabase/migrations/20261230120000_photos.sql und
// 20261230150000_videos.sql).

/** Fotos und Vorschaubilder liegen im einen Speicher, Videos im anderen (#10). */
const bucketOf = (path: string) => (isVideo(path) ? 'evidence-videos' : 'evidence');
const files = (bucket = 'evidence') => supabase.storage.from(bucket);

/** Teilt Pfade nach ihrem Speicher auf; ohne leere Teile. */
function byBucket(paths: string[]): [string, string[]][] {
  return ['evidence', 'evidence-videos'].flatMap((bucket): [string, string[]][] => {
    const own = paths.filter((path) => bucketOf(path) === bucket);
    return own.length > 0 ? [[bucket, own]] : [];
  });
}

/** Wie lange ein Link zu einem Foto oder Video gilt, in Sekunden (Akzeptanzkriterium „etwa eine Stunde“). */
const LINK_SECONDS = 3600;

/** Ablehnungen der Datenbank; sie heißen bei Videos genauso, nur der Satz in der App ist ein anderer (#10). */
const refusals = (messages: { uploadFailed: string; changed: string }): Refusals => ({
  photo_missing: () => messages.uploadFailed,
  photo_changed: () => messages.changed,
  photo_gone: () => messages.changed,
  game_ended: () => PLAY_MESSAGES.gameOver,
  // Jemand hat bestätigt, während es hochlud (#50, M14).
  already_confirmed: (name) => alreadyAnswered('confirmed', name),
});

/** Ein Foto oder Video zu einem eigenen Feld, fertig zum Hochladen. */
export type NewEvidence = {
  /** Feste Kennung, zugleich der Dateiname: Noch einmal gesendet, gibt es trotzdem nur eine Datei (#41, G36). */
  id: string;
  gameId: string;
  userId: string;
  taskId: string;
  /** Wann man „Verwenden“ getippt hat; das zählt (#7, #41). */
  phoneTime: string;
  evidence: EvidenceFile;
  /** Das bisherige Foto oder Video, falls es eins gibt. */
  replaces: string | null;
  /** Wartende Vorgänger, die vielleicht doch schon angekommen sind (#41, S56). */
  replacedFiles?: string[];
};

/** Ergebnis einer Änderung; `refused`: Inzwischen gilt etwas anderes, die Anzeige gehört neu geladen. */
export type PhotoResult = { error: ActionResult; refused: boolean };

/** Ergebnis des Hochladens: die Datei, bei Videos ihre Länge, und seit wann das Feld erledigt ist. */
export type SaveResult = PhotoResult & { photo: string; seconds: number | null; checkedAt: string | null; reason: string | null };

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

/**
 * Lädt Vorschaubild und Datei hoch; das kleine Vorschaubild zuerst: Scheitert schon das, spart sich die App das große Video.
 * Ein neues Video geht nach einem Abbruch dort weiter, wo es war; ein ersetztes wartet nicht auf Netz und beginnt von vorn
 * (#74).
 */
async function upload(photo: string, { id, evidence, replaces }: NewEvidence, onProgress: (percent: number) => void): Promise<ActionResult> {
  const { file, thumbnail } = evidence;
  // Zwischenspeicher sollen ein Foto höchstens so lange behalten, wie ein Link gilt: Es kann gelöscht werden (V33).
  const cacheSeconds = LINK_SECONDS;
  if (thumbnail) {
    const path = thumbnailOf(photo);
    const { error } = await run(() => uploadSmall(bucketOf(path), path, thumbnail, cacheSeconds));
    if (error) return error;
  }
  const bookmark = isVideo(photo) && !replaces ? uploadBookmark(id) : undefined;
  return (await run(() => uploadWithProgress(bucketOf(photo), photo, file, { cacheSeconds, onProgress, bookmark }))).error;
}

type Saved = CallResult<string>;

/**
 * Trägt ein Foto oder Video ein. Gilt beim Server schon ein anderes und ist es einer der wartenden Vorgänger, kam der doch
 * an, und nur die Antwort ging verloren: Dann tritt das neue an seine Stelle (#41, S56). `null`: keine Antwort.
 */
async function register(save: (replaces: string | null) => Promise<Saved | null>, replaces: string | null, earlier: string[]) {
  const first = await save(replaces);
  if (first?.reason !== 'photo_changed') return { saved: first, replaced: replaces };
  for (const file of earlier) {
    const saved = await save(file);
    if (!saved || saved.data || saved.error === MESSAGES.offline) return { saved, replaced: file };
  }
  return { saved: first, replaced: replaces };
}

/** So lange darf die Datenbank nach dem Hochladen für ihre Antwort brauchen, in Millisekunden. */
const ANSWER_MS = 20_000;

/**
 * Lädt ein Foto oder Video hoch und ordnet es seinem Feld zu; erst damit ist es erledigt (S31, S39, S42). Nahm der
 * Speicher die Datei nicht an, fragt die App trotzdem die Datenbank: Sie weiß, warum, z. B. weil das Spiel vorbei ist
 * (V35). Dasselbe noch einmal zu senden, schadet nicht (#41, G36).
 */
export async function sendEvidence(entry: NewEvidence, onProgress: (percent: number) => void): Promise<SaveResult> {
  const { id, gameId, userId, taskId, phoneTime, evidence, replaces } = entry;
  const { ending, seconds } = evidence;
  const folder = `${gameId}/${userId}/${taskId}`;
  const photo = `${folder}/${id}.${ending}`;
  const [name, args, messages] = isVideo(photo)
    ? (['add_video', { video: photo, seconds }, VIDEO_MESSAGES] as const)
    : (['add_photo', { photo }, PHOTO_MESSAGES] as const);
  const failed = (error: string, refused = false, reason: string | null = null) => {
    return { photo, seconds, checkedAt: null, error, refused, reason };
  };
  if ((await upload(photo, entry, onProgress)) === MESSAGES.offline) {
    // Ersetzen wartet nicht auf Netz (#41): Was schon im Speicher liegt, braucht niemand mehr (G30).
    if (replaces) void deleteEvidence(photo);
    return failed(MESSAGES.offline);
  }
  const save = (old: string | null) =>
    answerWithin(callOrRefuse<string>(name, { task: taskId, replaces: old, phone_time: phoneTime, ...args }, refusals(messages)), ANSWER_MS);
  const earlier = (entry.replacedFiles ?? []).map((file) => `${folder}/${file}`);
  const { saved, replaced } = await register(save, replaces, earlier);
  if (!saved) return failed(MESSAGES.offline);
  if (saved.data) {
    if (replaced) void deleteEvidence(replaced);
    return { photo, seconds, checkedAt: saved.data, error: null, refused: false, reason: null };
  }
  // Nur nach einer klaren Ablehnung: Ging bloß die Antwort verloren, gilt die Datei vielleicht schon.
  if (saved.refused || problemOf(saved.reason)) void deleteEvidence(photo);
  const clear = saved.error === MESSAGES.offline || saved.refused;
  return failed(clear ? saved.error! : messages.uploadFailed, saved.refused, saved.reason);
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

/**
 * Links, deren Bild nicht geladen hat. In derselben Sekunde liefert Supabase denselben noch einmal; gemerkt, bliebe das Bild
 * bis zu seinem Ablauf kaputt (Issue 185). Für einen sofortigen neuen Versuch taugt er trotzdem.
 */
const broken = new Set<string>();

/** Vergisst einen Link, dessen Bild nicht geladen hat; ein neuer ist für den Browser ein neuer Versuch. */
export function forgetLink(url: string): void {
  broken.add(url);
  for (const [photo, link] of links) if (link.url === url) links.delete(photo);
}

/** Zeitlich begrenzte Links zu Fotos, Videos und Vorschaubildern; was sich gerade nicht holen lässt, fehlt im Ergebnis. */
export async function photoLinks(photos: string[]): Promise<Map<string, string>> {
  const now = Date.now();
  const missing = photos.filter((photo) => (links.get(photo)?.until ?? 0) < now);
  const fresh = new Map<string, string>();
  if (missing.length > 0) {
    const signed = await Promise.all(
      byBucket(missing).map(([bucket, own]) => run(() => files(bucket).createSignedUrls(own, LINK_SECONDS))),
    );
    for (const { path, signedUrl } of signed.flatMap(({ data }) => data ?? [])) {
      if (!path || !signedUrl) continue;
      fresh.set(path, signedUrl);
      if (!broken.has(signedUrl)) links.set(path, { url: signedUrl, until: now + LINK_SECONDS * 1000 - LINK_MARGIN_MS });
    }
  }
  return new Map(
    photos.flatMap((photo): [string, string][] => {
      const link = links.get(photo);
      const url = fresh.get(photo) ?? (link && link.until >= now ? link.url : undefined);
      return url ? [[photo, url]] : [];
    }),
  );
}
