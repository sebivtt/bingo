// Erfundene Fotos für die Rauchtests (Issue #9): eine Farbfläche, im Browser gemalt, mit erfundenen Ortsangaben.
import type { Page } from '@playwright/test';

/** Steht an der Stelle der Ortsangaben; darf nach dem Hochladen nirgends mehr vorkommen. */
export const LOCATION_MARK = 'ERFUNDENER-ORT-47N-11E';

/** Metadaten („EXIF“) wie von einer Kamera: hochkant gehalten (Ausrichtung 6) und mit Ortsangabe im Text. */
function cameraMetadata(): Buffer {
  const text = Buffer.from(`${LOCATION_MARK}\0`, 'latin1');
  const tiff = Buffer.alloc(38);
  tiff.write('MM', 0, 'latin1');
  tiff.writeUInt16BE(42, 2);
  tiff.writeUInt32BE(8, 4);
  tiff.writeUInt16BE(2, 8);
  // Bildbeschreibung (Text, liegt hinter dem Verzeichnis), dann Ausrichtung 6: um 90 Grad gedreht aufgenommen.
  tiff.writeUInt16BE(0x010e, 10);
  tiff.writeUInt16BE(2, 12);
  tiff.writeUInt32BE(text.length, 14);
  tiff.writeUInt32BE(38, 18);
  tiff.writeUInt16BE(0x0112, 22);
  tiff.writeUInt16BE(3, 24);
  tiff.writeUInt32BE(1, 26);
  tiff.writeUInt16BE(6, 30);
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff, text]);
  const head = Buffer.alloc(4);
  head.writeUInt16BE(0xffe1, 0);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([head, body]);
}

/** Ein JPEG in dieser Größe und Farbe, wie es eine Kamera speichert; angezeigt wird es wegen der Ausrichtung hochkant. */
export async function cameraPhoto(page: Page, color = 'seagreen', width = 2400, height = 1800): Promise<Buffer> {
  const encoded = await page.evaluate(
    ([fill, w, h]) => {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const context = canvas.getContext('2d')!;
      context.fillStyle = fill;
      context.fillRect(0, 0, w, h);
      return canvas.toDataURL('image/jpeg').split(',')[1]!;
    },
    [color, width, height] as const,
  );
  const jpeg = Buffer.from(encoded, 'base64');
  return Buffer.concat([jpeg.subarray(0, 2), cameraMetadata(), jpeg.subarray(2)]);
}
