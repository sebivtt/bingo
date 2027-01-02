import { request, type Answer } from './request';
import { uploadResumable, type Bookmark, type Result } from './resumable';
import { screenDuringUpload } from './screen';

/** Ob der Speicher die Datei schon hat: Beim ersten Versuch ging nur die Antwort verloren (#41, G36). */
function alreadyThere({ status, text }: Answer): boolean {
  return status === 409 || /"statusCode":\s*"409"/.test(text);
}

export type Options = {
  /** So lange dürfen Zwischenspeicher die Datei behalten. */
  cacheSeconds: number;
  /** Fortschritt in ganzen Prozent. */
  onProgress?: (percent: number) => void;
  /** Für Videos: Damit geht es nach einem Abbruch weiter statt von vorn (#74). */
  bookmark?: Bookmark;
};

type Screen = ReturnType<typeof screenDuringUpload>;

/** In einem Stück, so, wie es die Bibliothek von Supabase tut. Ein abgebrochenes Hochladen hinterlässt dabei nichts. */
async function uploadWhole(bucket: string, path: string, file: Blob, options: Options, screen: Screen | null): Promise<Error | null> {
  const body = new FormData();
  body.append('cacheControl', String(options.cacheSeconds));
  body.append('', file);
  const answer = await request('POST', `object/${bucket}/${path}`, {
    headers: { 'x-upsert': 'false' },
    body,
    onProgress: (sent, total) => {
      screen?.moved();
      options.onProgress?.(total > 0 ? Math.floor((sent / total) * 100) : 0);
    },
  });
  if (answer.status < 300 || alreadyThere(answer)) return null;
  // Mit der Nummer, damit der technische Hinweis sie nennt (Issue 83).
  return Object.assign(new Error(`Speicher: ${answer.status}`), { status: answer.status });
}

/**
 * In Stücken und fortsetzbar. Sendet ein zweites Fenster der App gerade dasselbe Video, kämen sich beide in die Quere; dann
 * nimmt dieses den Weg in einem Stück, und es gilt, was zuerst fertig ist (G195).
 */
async function uploadInPieces(bucket: string, path: string, file: Blob, options: Options & { bookmark: Bookmark }, screen: Screen): Promise<Result> {
  const upload = () =>
    uploadResumable({
      ...{ bucket, path, file, cacheSeconds: options.cacheSeconds, bookmark: options.bookmark },
      onPosition: (bytes) => options.onProgress?.(Math.min(100, Math.floor((bytes / file.size) * 100))),
      onMoved: screen.moved,
      onArrived: screen.arrived,
    });
  // Vor iOS 15.4 gibt es diese Absprache zwischen Fenstern nicht; der Speicher nimmt trotzdem nie etwas Falsches an.
  if (!('locks' in navigator)) return upload();
  return navigator.locks.request(`upload:${path}`, { ifAvailable: true }, (lock) => (lock ? upload() : 'declined'));
}

/** Ein Vorschaubild: klein, ohne Fortschritt. Es sagt nichts darüber, ob das Video danach vorankommt. */
export async function uploadSmall(bucket: string, path: string, file: Blob, cacheSeconds: number): Promise<{ data: true | null; error: unknown }> {
  const error = await uploadWhole(bucket, path, file, { cacheSeconds }, null);
  return { data: error ? null : true, error };
}

/**
 * Lädt ein Foto oder Video in den Speicher und lässt dabei den Bildschirm an. Geht es in Stücken nicht, dann in einem
 * (G190). Dieselbe Datei noch einmal ist kein Fehler: Ihr Name gehört fest zu einem Inhalt. Wirft, wenn das Netz weg ist.
 */
export async function uploadWithProgress(bucket: string, path: string, file: Blob, options: Options): Promise<{ data: true | null; error: unknown }> {
  const { bookmark } = options;
  const screen = screenDuringUpload();
  let complete = false;
  try {
    const result = bookmark ? await uploadInPieces(bucket, path, file, { ...options, bookmark }, screen) : 'declined';
    const stop = result === 'refused' || (result === 'declined' && (await bookmark?.discarded()));
    const error = stop ? new Error('Speicher: nicht (mehr) erlaubt') : result === 'done' ? null : await uploadWhole(bucket, path, file, options, screen);
    complete = error === null;
    return { data: complete || null, error };
  } finally {
    screen.ended(complete);
  }
}
