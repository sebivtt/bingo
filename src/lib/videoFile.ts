import { toJpeg } from './photoFile';
import { photoSize } from './photoRules';
import { withoutVideoMetadata } from './videoMetadata';
import { VIDEO_MESSAGES, videoProblem, wholeSeconds } from './videoRules';

/** Ein Video, wie es von der Aufnahme in der App oder aus der Mediathek kommt. */
export type VideoSource = {
  file: Blob;
  /** Länge der Aufnahme in der App; `null` bei der Mediathek, dann liest die App sie aus der Datei. */
  seconds: number | null;
};

/** Fertig zum Hochladen. */
export type PreparedVideo = { video: Blob; ending: 'mp4' | 'mov'; thumbnail: Blob; seconds: number };

/** Pixel an der langen Seite des Vorschaubilds; reicht für den Verlauf und die Karte. */
const THUMBNAIL_SIDE = 640;

/** So lange darf das Lesen eines Videos dauern, in Millisekunden; danach gilt es als nicht lesbar. */
const PATIENCE = 15_000;

/** Wartet auf ein Ereignis des Videos; `false` bei einem Fehler oder wenn es zu lange dauert. */
function happens(video: HTMLVideoElement, event: string): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), PATIENCE);
    const settle = (result: boolean) => () => {
      clearTimeout(timer);
      resolve(result);
    };
    video.addEventListener(event, settle(true), { once: true });
    video.addEventListener('error', settle(false), { once: true });
  });
}

/** Ein Bild aus dem Anfang des Videos; nicht das allererste, das ist oft noch dunkel oder verwackelt. */
async function thumbnailFrom(video: HTMLVideoElement, loaded: Promise<boolean>): Promise<Blob | null> {
  if (!(await loaded)) return null;
  video.pause();
  const sought = happens(video, 'seeked');
  video.currentTime = Number.isFinite(video.duration) ? Math.min(0.5, video.duration / 2) : 0.5;
  if (!(await sought)) return null;
  return toJpeg(video, photoSize(video.videoWidth, video.videoHeight, THUMBNAIL_SIDE), 0.7);
}

/** Ob die Datei wie ein MP4 oder MOV beginnt; dann ist sie ein Video, auch wenn dieses Gerät sie nicht lesen kann. */
async function looksLikeVideo(file: Blob): Promise<boolean> {
  return (await file.slice(4, 8).text()) === 'ftyp';
}

/** Die Datei zum Hochladen: Aufnahmen unverändert, Videos aus der Mediathek ohne Ortsangaben (S42). */
async function fileToUpload({ file, seconds }: VideoSource): Promise<Pick<PreparedVideo, 'video' | 'ending'> | null> {
  if (seconds !== null) return { video: new Blob([file], { type: 'video/mp4' }), ending: 'mp4' };
  const clean = withoutVideoMetadata(new Uint8Array(await file.arrayBuffer()));
  if (!clean) return null;
  // Die Kennung „qt“ am Anfang unterscheidet MOV vom sonst gleich aufgebauten MP4.
  const quicktime = String.fromCharCode(...clean.subarray(8, 10)) === 'qt';
  return { video: new Blob([clean], { type: quicktime ? 'video/quicktime' : 'video/mp4' }), ending: quicktime ? 'mov' : 'mp4' };
}

/**
 * Prüft ein Video (G25–G27), macht das Vorschaubild und entfernt Ortsangaben. Liefert die Meldung, wenn es nicht geht.
 */
export async function prepareVideo(source: VideoSource): Promise<PreparedVideo | { problem: string }> {
  const url = URL.createObjectURL(source.file);
  const video = document.createElement('video');
  // Stumm und mit `autoplay`, weil das iPhone sonst erst nach einem Tipp auf „Abspielen“ Bilder lädt.
  Object.assign(video, { muted: true, playsInline: true, autoplay: true, preload: 'auto' });
  const known = happens(video, 'loadedmetadata');
  const loaded = happens(video, 'loadeddata');
  video.src = url;
  try {
    if (!(await known) || video.videoWidth === 0) {
      return { problem: (await looksLikeVideo(source.file)) ? VIDEO_MESSAGES.unusable : VIDEO_MESSAGES.notAVideo };
    }
    const seconds = source.seconds ?? video.duration;
    const problem = videoProblem(seconds, source.file.size);
    if (problem) return { problem };
    const thumbnail = await thumbnailFrom(video, loaded);
    const upload = await fileToUpload(source);
    if (!thumbnail || !upload) return { problem: VIDEO_MESSAGES.unusable };
    return { ...upload, thumbnail, seconds: wholeSeconds(seconds) };
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}
