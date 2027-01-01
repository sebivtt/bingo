import { request, type Answer } from './request';

// Fortsetzbares Hochladen (Issue #74) nach dem Verfahren „TUS“ von Supabase, in drei einfachen Anfragen: anlegen (POST),
// nachfragen, wie viel schon da ist (HEAD), und ein Stück senden (PATCH). Nach einem Abbruch geht es an der Stelle weiter,
// die der Speicher nennt.

/** Größe eines Stücks; Supabase verlangt genau 6 MB. */
const PIECE_BYTES = 6 * 1024 * 1024;

const PATH = 'upload/resumable';
const VERSION = { 'tus-resumable': '1.0.0' };

/** Merkt sich die Kennung eines angefangenen Hochladens, auch über das Schließen der App hinaus. */
export type Bookmark = {
  read: () => Promise<string | null>;
  write: (upload: string) => Promise<void>;
  /** Ob der Eintrag dazu inzwischen gelöscht ist (abgemeldet, „Nicht senden“); dann soll nichts mehr hinaus (G193). */
  discarded: () => Promise<boolean>;
};

/**
 * `done`: Alles ist da. `refused`: Man darf es nicht (mehr). `declined`: So geht es gerade nicht; dann bleibt der Weg in
 * einem Stück.
 */
export type Result = 'done' | 'refused' | 'declined';

export type Upload = {
  bucket: string;
  path: string;
  file: Blob;
  cacheSeconds: number;
  bookmark: Bookmark;
  /** Wie viele Bytes der Speicher hat, samt denen, die gerade hinausgehen. */
  onPosition: (bytes: number) => void;
  /** Der Browser meldet Fortschritt. */
  onMoved: () => void;
  /** Der Speicher hat ein Stück bestätigt. */
  onArrived: () => void;
};

const isDone = ({ status, text }: Answer) => status === 409 && /already exists/i.test(text);

function metadata({ bucket, path, file, cacheSeconds }: Upload): string {
  // Lauter einfache Zeichen: Kennungen und der Dateityp.
  const entries = { bucketName: bucket, objectName: path, contentType: file.type, cacheControl: String(cacheSeconds) };
  return Object.entries(entries).map(([key, value]) => `${key} ${btoa(value)}`).join(',');
}

/** Legt ein Hochladen an und merkt es sich. Liegt die Datei schon fertig im Speicher, sagt er das hier (G191). */
async function begin(upload: Upload): Promise<{ id: string } | Result> {
  const headers = { ...VERSION, 'upload-length': String(upload.file.size), 'upload-metadata': metadata(upload), 'x-upsert': 'false' };
  const answer = await request('POST', PATH, { headers });
  if (isDone(answer)) return 'done';
  if (answer.status === 403) return 'refused';
  // Nur die Kennung am Ende, nie die ganze Adresse: Die Anmeldung geht so immer nur an den eigenen Speicher.
  const id = answer.status === 201 && answer.header('location')?.split('/').pop();
  if (!id) return 'declined';
  await upload.bookmark.write(id);
  return { id };
}

/** Wie viel der Speicher hat; `unknown`: Er kennt das Hochladen nicht (mehr). `null`: Er ist gestört. */
async function positionOf(id: string): Promise<number | 'unknown' | null> {
  const answer = await request('HEAD', `${PATH}/${id}`, { headers: VERSION });
  if (answer.status >= 500) return null;
  const position = answer.status < 300 ? answer.header('upload-offset') : null;
  return position === null ? 'unknown' : Number(position);
}

/** Setzt ein gemerktes Hochladen fort oder beginnt ein neues. */
async function start(upload: Upload): Promise<{ id: string; position: number } | Result> {
  const id = await upload.bookmark.read();
  const position = id ? await positionOf(id) : 'unknown';
  if (position === null) return 'declined';
  // „Alles da“ kann auch heißen, dass der Speicher die Stücke schon weggeräumt hat. Sicher weiß er es erst beim Anlegen.
  if (id && position !== 'unknown' && position < upload.file.size) return { id, position };
  const begun = await begin(upload);
  return typeof begun === 'string' ? begun : { ...begun, position: 0 };
}

/** Sendet ab `position` ein Stück; liefert, wie viel der Speicher danach hat. */
async function sendPiece(upload: Upload, id: string, position: number): Promise<number | Result> {
  const answer = await request('PATCH', `${PATH}/${id}`, {
    headers: { ...VERSION, 'upload-offset': String(position), 'content-type': 'application/offset+octet-stream' },
    body: upload.file.slice(position, position + PIECE_BYTES, 'application/offset+octet-stream'),
    onProgress: (sent) => {
      upload.onMoved();
      upload.onPosition(position + sent);
    },
  });
  if (isDone(answer)) return 'done';
  if (answer.status === 403) return 'refused';
  const next = answer.status < 300 ? answer.header('upload-offset') : null;
  return next === null ? 'declined' : Number(next);
}

/**
 * Lädt eine Datei in Stücken hoch und setzt dabei fort, was von früher schon da ist. Lehnt der Speicher ein Stück ab, fragt
 * es einmal nach, wo es weitergeht. Wirft nur, wenn das Netz weg ist.
 */
export async function uploadResumable(upload: Upload): Promise<Result> {
  const started = await start(upload);
  if (typeof started === 'string') return started;
  const { id } = started;
  let { position } = started;
  let askedAgain = false;
  while (position < upload.file.size) {
    upload.onPosition(position);
    let next = await sendPiece(upload, id, position);
    if (next === 'declined' && !askedAgain) {
      askedAgain = true;
      const known = await positionOf(id);
      if (typeof known !== 'number') return 'declined';
      // Alles da, und doch gescheitert: Ob die Datei fertig ist, sagt wie in `start` erst das Anlegen.
      if (known >= upload.file.size) return (await begin(upload)) === 'done' ? 'done' : 'declined';
      position = known;
      continue;
    }
    if (typeof next === 'number' && next <= position) next = 'declined';
    if (typeof next !== 'number') return next;
    askedAgain = false;
    position = next;
    upload.onArrived();
  }
  return 'done';
}

/** Löscht, was von einem angefangenen Hochladen beim Speicher liegt. Ohne Netz verfällt es dort von selbst (G193). */
export async function abandonUpload(id: string): Promise<void> {
  await request('DELETE', `${PATH}/${id}`, { headers: VERSION }).catch(() => undefined);
}
