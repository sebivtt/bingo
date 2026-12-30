import { photoSize, withoutMetadata } from './photoRules';

/** Güte des JPEG: Bei 1600 Pixeln bleiben Fotos damit meist deutlich unter 500 KB und sehen auf dem Handy gut aus. */
const QUALITY = 0.8;

/** Lädt eine Datei als Bild; `null`, wenn der Browser sie nicht als Bild lesen kann (G21). */
async function readImage(url: string): Promise<HTMLImageElement | null> {
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
    return image;
  } catch {
    return null;
  }
}

/**
 * Malt ein Bild oder das gezeigte Bild eines Videos neu und macht ein JPEG ohne Metadaten daraus; `null`, wenn der
 * Browser das nicht kann.
 */
export async function toJpeg(
  source: CanvasImageSource,
  { width, height }: { width: number; height: number },
  quality = QUALITY,
): Promise<Blob | null> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return null;
  // JPEG kennt keine durchsichtigen Stellen; ohne Untergrund würden sie schwarz.
  context.fillStyle = 'white';
  context.fillRect(0, 0, width, height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, width, height);
  const jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
  return jpeg && new Blob([withoutMetadata(new Uint8Array(await jpeg.arrayBuffer()))], { type: 'image/jpeg' });
}

/**
 * Verkleinert ein Foto und macht ein JPEG daraus, auch aus HEIC, dem Format der iPhone-Kamera (NAW-03, S38). Das Bild
 * wird dafür neu gemalt; dabei bleiben Ortsangaben zurück, und die Ausrichtung stimmt schon. Was der Browser selbst an
 * Metadaten hineinschreibt, kommt danach heraus.
 * Liefert `null`, wenn die Datei kein Foto ist.
 */
export async function shrinkPhoto(file: File): Promise<Blob | null> {
  // Safari liest auch manche Videos als Bild; sie würden sonst mit ihrem ersten Bild angenommen (G21).
  if (file.type.startsWith('video/')) return null;
  const url = URL.createObjectURL(file);
  try {
    const image = await readImage(url);
    if (!image || image.naturalWidth === 0) return null;
    return await toJpeg(image, photoSize(image.naturalWidth, image.naturalHeight));
  } finally {
    URL.revokeObjectURL(url);
  }
}
