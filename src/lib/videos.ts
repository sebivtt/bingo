import { MESSAGES } from './auth';
import { run } from './games';
import { LINK_SECONDS, bucketOf, deleteEvidence, newPath, register, type PhotoTarget, type SaveResult } from './photos';
import { supabase } from './supabase';
import { uploadWithProgress } from './upload';
import { prepareVideo, type VideoSource } from './videoFile';
import { VIDEO_MESSAGES, thumbnailOf } from './videoRules';

/**
 * Lädt ein Video hoch, aus der Aufnahme in der App oder aus der Mediathek (Issue #10, S39, S42, S43): prüfen,
 * Vorschaubild, hochladen, dann dem Feld zuordnen, nach denselben Regeln wie ein Foto. Bricht es vorher ab, löscht die
 * App, was schon im Speicher liegt (G30).
 */
export async function saveVideo(
  target: PhotoTarget,
  source: VideoSource,
  onProgress: (percent: number) => void,
): Promise<SaveResult> {
  const prepared = await prepareVideo(source);
  if ('problem' in prepared) return { photo: '', seconds: null, checkedAt: null, error: prepared.problem, refused: false };
  const { video, ending, thumbnail, seconds } = prepared;
  const photo = newPath(target, ending);
  // Das kleine Vorschaubild zuerst: Scheitert schon das, spart sich die App das große Video.
  const small = await run(() =>
    supabase.storage
      .from('evidence')
      .upload(thumbnailOf(photo), thumbnail, { contentType: 'image/jpeg', cacheControl: String(LINK_SECONDS) }),
  );
  const uploaded = small.error
    ? small
    : await run(() => uploadWithProgress(bucketOf(photo), photo, video, LINK_SECONDS, onProgress));
  if (uploaded.error === MESSAGES.offline) {
    void deleteEvidence(photo);
    return { photo, seconds, checkedAt: null, error: MESSAGES.offline, refused: false };
  }
  return register(target, { photo, seconds }, { name: 'add_video', args: { video: photo, seconds } }, VIDEO_MESSAGES);
}
