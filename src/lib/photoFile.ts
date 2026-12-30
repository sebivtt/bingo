import { photoSize } from './photoRules';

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
 * Verkleinert ein Foto und macht ein JPEG daraus, auch aus HEIC, dem Format der iPhone-Kamera (NAW-03, S38). Das Bild
 * wird dafür neu gemalt; dabei bleiben Ortsangaben und andere Metadaten zurück, und die Ausrichtung stimmt schon.
 * Liefert `null`, wenn die Datei kein Foto ist.
 */
export async function shrinkPhoto(file: File): Promise<Blob | null> {
  const url = URL.createObjectURL(file);
  try {
    const image = await readImage(url);
    if (!image || image.naturalWidth === 0) return null;
    const { width, height } = photoSize(image.naturalWidth, image.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return null;
    // JPEG kennt keine durchsichtigen Stellen; ohne Untergrund würden sie schwarz.
    context.fillStyle = 'white';
    context.fillRect(0, 0, width, height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, width, height);
    return await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', QUALITY));
  } finally {
    URL.revokeObjectURL(url);
  }
}
