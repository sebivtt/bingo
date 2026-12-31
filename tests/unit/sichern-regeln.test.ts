// Regeln und Wortlaut zum Sichern von Fotos und Videos ohne Datenbank (Issue #42). Alle Dateien sind erfunden.
import { describe, expect, it } from 'vitest';
import type { BoardCell } from '../../src/lib/playRules';
import { countLine, fileName, fileType, ownFiles, packsOf, saveFailed } from '../../src/lib/savingRules';

const many = (count: number, ending: string) => Array.from({ length: count }, (_, index) => `${index}.${ending}`);
const cell = (photo: string | null, checkedAt: string | null): BoardCell => ({ taskId: photo ?? 'ohne', row: 0, column: 0, checkedAt, photo });

describe('Pakete (S62)', () => {
  it('45 Fotos und Videos ergeben 3 Pakete: 20, 20 und 5, jedes genau einmal', () => {
    const files = many(45, 'jpg');
    expect(packsOf(files).map((pack) => pack.length)).toEqual([20, 20, 5]);
    expect(packsOf(files).flat()).toEqual(files);
  });

  it('genau 20 sind ein Paket, 21 sind zwei, keine sind keins', () => {
    expect([20, 21, 0].map((count) => packsOf(many(count, 'jpg')).length)).toEqual([1, 2, 0]);
  });

  it('nur Felder mit Foto oder Video, die ältesten zuerst: Ein neues Foto verschiebt kein fertiges Paket', () => {
    const cells = [cell('spaet.jpg', '2027-03-08T10:00:00Z'), cell(null, '2027-03-07T09:00:00Z'), cell('frueh.mov', '2027-03-07T10:00:00Z')];
    expect(ownFiles(cells)).toEqual(['frueh.mov', 'spaet.jpg']);
  });
});

describe('Wortlaut aus dem Issue', () => {
  it('„12 Fotos und 3 Videos. Sie werden in Paketen zu je 20 gesichert.“', () => {
    expect(countLine([...many(12, 'jpg'), ...many(2, 'mov'), ...many(1, 'mp4')])).toBe(
      '12 Fotos und 3 Videos. Sie werden in Paketen zu je 20 gesichert.',
    );
  });

  it('Einzahl, und nur eine Art, wenn es die andere nicht gibt', () => {
    expect(countLine(['a.jpg', 'b.mp4'])).toBe('1 Foto und 1 Video. Sie werden in Paketen zu je 20 gesichert.');
    expect(countLine(many(2, 'jpg'))).toBe('2 Fotos. Sie werden in Paketen zu je 20 gesichert.');
    expect(countLine(['a.jpg'])).toBe('1 Foto.');
    expect(countLine(['b.mov'])).toBe('1 Video.');
  });

  it('G45 eigene Meldung für Foto und Video', () => {
    expect(saveFailed('Foto')).toBe('Das Foto konnte nicht gesichert werden. Versuch es noch einmal.');
    expect(saveFailed('Video')).toBe('Das Video konnte nicht gesichert werden. Versuch es noch einmal.');
  });
});

describe('Dateien für das Teilen-Menü', () => {
  it('Name und Art nennen weder Spiel noch Person; im Paket trägt jede ihre Nummer', () => {
    expect(fileName('spiel/person/aufgabe/kennung.jpg')).toBe('pisten-bingo.jpg');
    expect(fileName('spiel/person/aufgabe/kennung.mov', 21)).toBe('pisten-bingo-21.mov');
    expect(['a.jpg', 'a.mp4', 'a.mov'].map(fileType)).toEqual(['image/jpeg', 'video/mp4', 'video/quicktime']);
  });
});
