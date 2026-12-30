// Wortlaut zum Löschen der Fotos und Videos nach dem Spielende (Issue #43), ohne Datenbank.
import { describe, expect, it } from 'vitest';
import { deadlineNotice, expiredLabel } from '../../src/lib/expiryRules';

const at = (time: string) => new Date(time);
const NOTICE = 'Fotos und Videos sind noch bis 11.04.2027 da. Sichere sie vorher.';

describe('Hinweis mit Datum (S64)', () => {
  it('steht vom Spielende bis zum Ende des 30. Tags nach deutscher Zeit da', () => {
    expect(deadlineNotice('2027-04-11', at('2027-03-12T20:00:00Z'))).toBe(NOTICE);
    // 23:59 Uhr in Deutschland, Sommerzeit.
    expect(deadlineNotice('2027-04-11', at('2027-04-11T21:59:00Z'))).toBe(NOTICE);
  });

  it('ist ab Mitternacht danach weg, auch wenn die App noch offen ist', () => {
    expect(deadlineNotice('2027-04-11', at('2027-04-11T22:00:00Z'))).toBeNull();
  });

  it('G47, G48 fehlt ohne letzten Tag, auch in einem alten gespeicherten Stand', () => {
    for (const none of [null, undefined]) expect(deadlineNotice(none, at('2027-03-12T20:00:00Z'))).toBeNull();
  });
});

it('S67 nach dem Löschen: eigener Satz für Foto und Video', () => {
  expect(expiredLabel('Foto')).toBe('Foto nach 30 Tagen gelöscht');
  expect(expiredLabel('Video')).toBe('Video nach 30 Tagen gelöscht');
});
