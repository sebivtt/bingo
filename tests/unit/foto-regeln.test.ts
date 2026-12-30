// Regeln und Wortlaut zu Foto und Verlauf ohne Datenbank (Issue #9). Alle Namen und Aufgaben sind erfunden.
import { describe, expect, it } from 'vitest';
import { FEED_MESSAGES, feedLine, feedTime, refreshAmount, type FeedEntry } from '../../src/lib/feedRules';
import {
  PHOTO_MESSAGES,
  deletePhotoQuestion,
  photoSize,
  removePhotoQuestion,
  removedByLabel,
  withoutMetadata,
} from '../../src/lib/photoRules';
import { allowsProof } from '../../src/lib/playRules';

describe('Foto verkleinern (NAW-03)', () => {
  it('höchstens 1600 Pixel an der langen Seite, hoch wie quer, Seitenverhältnis bleibt', () => {
    expect(photoSize(4032, 3024)).toEqual({ width: 1600, height: 1200 });
    expect(photoSize(3024, 4032)).toEqual({ width: 1200, height: 1600 });
  });

  it('kleinere Fotos werden nicht vergrößert, ganz schmale verschwinden nicht', () => {
    expect(photoSize(800, 600)).toEqual({ width: 800, height: 600 });
    expect(photoSize(1600, 1600)).toEqual({ width: 1600, height: 1600 });
    expect(photoSize(10000, 2)).toEqual({ width: 1600, height: 1 });
  });
});

/** Ein Abschnitt eines JPEG: Kennung, Länge, Inhalt. */
const segment = (marker: number, content: string) => {
  const body = new TextEncoder().encode(content);
  return [0xff, marker, 0, body.length + 2, ...body];
};

describe('Metadaten entfernen (S38)', () => {
  // Safari schreibt beim Verkleinern selbst wieder einen Exif-Block und einen von Photoshop ins Bild.
  const picture = [...segment(0xdb, 'Tabelle'), 0xff, 0xda, 0, 2, 1, 0xff, 0, 0xe1, 2, 0xff, 0xd9];

  it('Exif, Photoshop und Kommentare gehen, das Bild selbst bleibt Byte für Byte', () => {
    const kept = segment(0xe0, 'JFIF');
    const jpeg = [0xff, 0xd8, ...kept, ...segment(0xe1, 'Exif'), ...segment(0xed, 'Photoshop'), ...segment(0xfe, 'Kommentar'), ...picture];
    expect([...withoutMetadata(new Uint8Array(jpeg))]).toEqual([0xff, 0xd8, ...kept, ...picture]);
  });

  it('das Farbprofil bleibt, sonst stimmten die Farben nicht', () => {
    const jpeg = [0xff, 0xd8, ...segment(0xe2, 'ICC_PROFILE'), ...picture];
    expect([...withoutMetadata(new Uint8Array(jpeg))]).toEqual(jpeg);
  });
});

describe('Wortlaut der Karte', () => {
  it('Meldungen aus dem Issue', () => {
    expect(PHOTO_MESSAGES).toMatchObject({
      uploading: 'Foto wird hochgeladen …',
      uploadFailed: 'Das Foto konnte nicht hochgeladen werden. Versuch es noch einmal.',
      notAPhoto: 'Diese Datei ist kein Foto.',
    });
  });

  it('Rückfrage vor „Doch nicht erledigt“, nach dem Spielende nur zum Foto', () => {
    expect(deletePhotoQuestion('Kopfstand mit Skiern', false)).toBe('Foto löschen und Haken bei ‚Kopfstand mit Skiern‘ zurücknehmen?');
    expect(deletePhotoQuestion('Kopfstand mit Skiern', true)).toBe('Foto löschen?');
  });

  it('Rückfrage des Erstellers mit dem Namen, auch wenn er auf einen Zischlaut endet', () => {
    expect(removePhotoQuestion('Anna', false)).toBe('Annas Foto entfernen? Das Feld ist dann wieder offen.');
    expect(removePhotoQuestion('Anna', true)).toBe('Annas Foto entfernen?');
    expect(removePhotoQuestion('Jonas', true)).toBe('Jonas’ Foto entfernen?');
    expect(removePhotoQuestion('Max', true)).toBe('Max’ Foto entfernen?');
  });

  it('Hinweis an den Hochladenden', () => {
    expect(removedByLabel('Tom')).toBe('Tom hat dein Foto entfernt.');
  });

  it('nur Felder, die ein Foto erlauben, gehen per Foto, auch neben anderen Nachweisen (V36, #50)', () => {
    for (const types of [['photo'], ['photo', 'confirmation'], ['photo', 'video']] as const) {
      expect(allowsProof([...types], 'photo'), types.join()).toBe(true);
    }
    for (const types of [['none'], ['video'], ['confirmation'], ['video', 'confirmation']] as const) {
      expect(allowsProof([...types], 'photo'), types.join()).toBe(false);
    }
  });
});

describe('Verlauf', () => {
  const entry = (change: Partial<FeedEntry>): FeedEntry => ({
    key: 'x',
    kind: 'cell',
    happenedAt: '2027-03-08T13:32:00Z',
    playerName: 'Anna',
    taskText: 'Kopfstand mit Skiern',
    confirmed: false,
    confirmedBy: null,
    photo: null,
    ...change,
  });

  it('S36 eine Zeile je Eintrag', () => {
    expect(feedLine(entry({}))).toBe('Anna hat ‚Kopfstand mit Skiern‘ geschafft');
    expect(feedLine(entry({ taskText: 'Als Erster am Lift', confirmed: true, confirmedBy: 'Carla' }))).toBe(
      'Anna hat ‚Als Erster am Lift‘ geschafft · bestätigt von Carla',
    );
    expect(feedLine(entry({ confirmed: true }))).toBe('Anna hat ‚Kopfstand mit Skiern‘ geschafft · bestätigt');
    expect(feedLine(entry({ kind: 'bingo', playerName: 'Ben', taskText: null }))).toBe('Ben hat ein Bingo!');
  });

  it('Uhrzeit nach deutscher Zeit: heute, gestern, davor mit Datum', () => {
    const now = new Date('2027-03-08T20:00:00Z');
    expect(feedTime('2027-03-08T13:32:00Z', now)).toBe('heute 14:32');
    expect(feedTime('2027-03-07T08:10:00Z', now)).toBe('gestern 09:10');
    expect(feedTime('2027-03-06T08:10:00Z', now)).toBe('06.03. 09:10');
    // 23:30 Uhr in London ist in Deutschland schon der nächste Tag.
    expect(feedTime('2027-03-07T23:30:00Z', now)).toBe('heute 00:30');
  });

  it('leerer Verlauf', () => {
    expect(FEED_MESSAGES.empty).toBe('Noch nichts geschafft. Los geht’s!');
  });
});

describe('Verlauf neu laden (G24)', () => {
  it('so weit, wie er aufgeklappt war, mindestens 20', () => {
    expect(refreshAmount(0)).toBe(20);
    expect(refreshAmount(20)).toBe(20);
    expect(refreshAmount(60)).toBe(60);
  });

  it('nie so viele, dass die Datenbank den Eintrag kappt, an dem die App „Mehr laden“ erkennt', () => {
    // Die Datenbank liefert höchstens 200 auf einmal; die App fragt nach einem mehr, als sie zeigt.
    expect(refreshAmount(200) + 1).toBe(200);
    expect(refreshAmount(740) + 1).toBe(200);
  });
});
