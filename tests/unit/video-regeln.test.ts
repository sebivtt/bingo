// Regeln und Wortlaut zu Videos ohne Datenbank (Issue #10). Alle Namen, Aufgaben, Orte und Videos sind erfunden.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { deletePhotoQuestion, removePhotoQuestion, removedByLabel } from '../../src/lib/photoRules';
import { allowsProof } from '../../src/lib/playRules';
import { withoutVideoMetadata } from '../../src/lib/videoMetadata';
import { VIDEO_MESSAGES, clock, thumbnailOf, uploadingVideo, videoProblem } from '../../src/lib/videoRules';

const MARK = 'ERFUNDENER-ORT-47N-11E';
const fixture = (name: string) => readFileSync(new URL(`../support/videos/${name}`, import.meta.url));
const box = (type: string, body: Uint8Array | string = '') => {
  const content = Buffer.from(body);
  const head = Buffer.alloc(8);
  head.writeUInt32BE(content.length + 8, 0);
  head.write(type, 4, 'latin1');
  return Buffer.concat([head, content]);
};

/** Bilder und Töne einer Spur, Stück für Stück, wie ein Abspieler sie aus der Datei liest. */
function chunks(file: Buffer, handler: 'vide' | 'soun'): Buffer[] {
  const track = file.indexOf(`mhlr${handler}`);
  const at = (type: string) => file.indexOf(type, track) + 8;
  const [stsc, stsz, stco] = [at('stsc'), at('stsz'), at('stco')];
  const uniform = file.readUInt32BE(stsz);
  let sample = 0;
  return Array.from({ length: file.readUInt32BE(stco) }, (_, chunk) => {
    let perChunk = 0;
    for (let entry = 0; entry < file.readUInt32BE(stsc); entry += 1) {
      if (file.readUInt32BE(stsc + 4 + entry * 12) <= chunk + 1) perChunk = file.readUInt32BE(stsc + 8 + entry * 12);
    }
    let size = 0;
    for (let index = 0; index < perChunk; index += 1, sample += 1) size += uniform || file.readUInt32BE(stsz + 8 + sample * 4);
    const start = file.readUInt32BE(stco + 4 + chunk * 4);
    return file.subarray(start, start + size);
  });
}

describe('Video aus der Mediathek (NAW-02, NAW-03)', () => {
  it('höchstens 30 Sekunden, mit der kleinen Ungenauigkeit beim Kürzen', () => {
    expect(videoProblem(25, 18_000_000)).toBeNull();
    expect(videoProblem(30.04, 18_000_000)).toBeNull();
    expect(videoProblem(31, 18_000_000)).toBe(VIDEO_MESSAGES.tooLong);
    expect(videoProblem(45, 170_000_000)).toBe(VIDEO_MESSAGES.tooLong);
  });

  it('höchstens 25 MB', () => {
    expect(videoProblem(20, 25 * 1024 * 1024)).toBeNull();
    expect(videoProblem(20, 25 * 1024 * 1024 + 1)).toBe(VIDEO_MESSAGES.tooBig);
  });
});

describe('Ortsangaben und andere Zusatzangaben entfernen (S42)', () => {
  const original = fixture('fahrt-25s.mov');
  const clean = Buffer.from(withoutVideoMetadata(original)!);

  it('Ort und Gerät sind weg, im Kopf der Datei und in der eigenen Spur', () => {
    expect(original.includes(MARK)).toBe(true);
    expect(original.includes('Erfundenes Handy')).toBe(true);
    for (const text of [MARK, 'Erfundenes Handy', 'location.ISO6709', 'mhlrmeta']) expect(clean.includes(text)).toBe(false);
  });

  it('auch der Zeitpunkt der Aufnahme ist weg', () => {
    const created = (file: Buffer) => file.readUInt32BE(file.indexOf('mvhd') + 8);
    expect(created(original)).toBeGreaterThan(0);
    expect(created(clean)).toBe(0);
  });

  it('Bild und Ton bleiben Byte für Byte, die Datei gleich groß', () => {
    expect(clean).toHaveLength(original.length);
    for (const kind of ['vide', 'soun'] as const) {
      expect(chunks(original, kind).length).toBeGreaterThan(5);
      expect(chunks(clean, kind)).toEqual(chunks(original, kind));
    }
  });

  it('Angaben in unbekannten Blöcken am Ende der Datei gehen auch', () => {
    const extended = Buffer.concat([original, box('uuid', MARK), box('free', MARK)]);
    expect(Buffer.from(withoutVideoMetadata(extended)!).includes(MARK)).toBe(false);
  });

  it('auch unbekannte Blöcke mitten in der Beschreibung gehen (Prüfung, Befund 3)', () => {
    const start = original.indexOf('moov') - 4;
    const end = start + original.readUInt32BE(start);
    for (const type of ['loci', 'smta', 'xyz ']) {
      const extra = box(type, MARK);
      const extended = Buffer.concat([original.subarray(0, end), extra, original.subarray(end)]);
      extended.writeUInt32BE(end - start + extra.length, start);
      const cleaned = withoutVideoMetadata(extended);
      expect(cleaned).not.toBeNull();
      expect(Buffer.from(cleaned!).includes(MARK)).toBe(false);
    }
  });

  it('was sich nicht sicher säubern lässt, kommt nicht durch', () => {
    const cut = original.subarray(0, original.length - 100);
    for (const file of [Buffer.from('kein Video'), Buffer.alloc(0), cut, box('ftyp', 'qt  '), Buffer.concat([original, box('moof', MARK)])]) {
      expect(withoutVideoMetadata(file)).toBeNull();
    }
  });
});

describe('Wortlaut (Issue #10, „Beispiel“)', () => {
  it('Zeit und Fortschritt', () => {
    expect([clock(0), clock(12), clock(30)]).toEqual(['0:00', '0:12', '0:30']);
    expect(uploadingVideo(40)).toBe('Video wird hochgeladen … 40 %');
  });

  it('S44, S46 Rückfrage beim eigenen Video', () => {
    expect(deletePhotoQuestion('Rückwärts fahren', false, 'Video')).toBe('Video löschen und Haken bei ‚Rückwärts fahren‘ zurücknehmen?');
    expect(deletePhotoQuestion('Rückwärts fahren', true, 'Video')).toBe('Video löschen?');
  });

  it('S45, S46 Rückfrage des Erstellers und Hinweis an die Person', () => {
    expect(removePhotoQuestion('Ben', false, 'Video')).toBe('Bens Video entfernen? Das Feld ist dann wieder offen.');
    expect(removePhotoQuestion('Ben', true, 'Video')).toBe('Bens Video entfernen?');
    expect(removedByLabel('Tom', 'Video')).toBe('Tom hat dein Video entfernt.');
  });
});

describe('Felder und Dateien', () => {
  it('V41 nur Felder, die ein Video erlauben, gehen per Video, auch neben anderen Nachweisen (#50)', () => {
    for (const types of [['video'], ['photo', 'video']] as const) expect(allowsProof([...types], 'video')).toBe(true);
    for (const types of [['none'], ['photo'], ['confirmation'], ['photo', 'confirmation']] as const) expect(allowsProof([...types], 'video')).toBe(false);
  });

  it('das Vorschaubild liegt neben dem Video', () => {
    expect(thumbnailOf('a/b/c/d.mp4')).toBe('a/b/c/d.thumb.jpg');
    expect(thumbnailOf('a/b/c/d.mov')).toBe('a/b/c/d.thumb.jpg');
  });
});
