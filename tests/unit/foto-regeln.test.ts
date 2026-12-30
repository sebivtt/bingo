// Regeln und Wortlaut zu Foto und Verlauf ohne Datenbank (Issue #9). Alle Namen und Aufgaben sind erfunden.
import { describe, expect, it } from 'vitest';
import { FEED_MESSAGES, feedLine, feedTime, type FeedEntry } from '../../src/lib/feedRules';
import {
  PHOTO_MESSAGES,
  deletePhotoQuestion,
  photoSize,
  removePhotoQuestion,
  removedByLabel,
} from '../../src/lib/photoRules';
import { needsPhoto } from '../../src/lib/playRules';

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

  it('nur Felder mit genau „Foto“ gehen per Foto; mehrere Nachweise kommen mit #50 (V36)', () => {
    expect(needsPhoto(['photo'])).toBe(true);
    for (const types of [['none'], ['video'], ['confirmation'], ['photo', 'confirmation']] as const) {
      expect(needsPhoto([...types]), types.join()).toBe(false);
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
