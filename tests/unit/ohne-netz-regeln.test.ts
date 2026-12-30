// Regeln zum letzten Stand ohne Netz (Issue #40, Szenarien S48, G33, G35), ohne Browser und Datenbank.
import { describe, expect, it } from 'vitest';
import { OFFLINE_EVIDENCE } from '../../src/lib/photoRules';
import { offlineLine, vanishedGames } from '../../src/lib/savedRules';

const at = (time: string) => new Date(time).getTime();
const NOW = new Date('2027-03-08T16:00:00+01:00');

describe('Hinweis oben in der App ohne Netz', () => {
  it('S48 nennt den Zeitpunkt des Stands: heute, gestern, davor mit Datum', () => {
    expect(offlineLine(at('2027-03-08T14:32:00+01:00'), NOW)).toBe('Ohne Netz · Stand von heute 14:32');
    expect(offlineLine(at('2027-03-07T18:05:00+01:00'), NOW)).toBe('Ohne Netz · Stand von gestern 18:05');
    expect(offlineLine(at('2027-03-06T09:10:00+01:00'), NOW)).toBe('Ohne Netz · Stand von 06.03. 09:10');
  });

  it('G33 ohne gespeicherten Stand: „Noch nichts geladen“', () => {
    expect(offlineLine(null, NOW)).toBe('Ohne Netz · Noch nichts geladen. Öffne die App einmal mit Netz.');
  });

  it('G34 Wortlaut statt eines Fotos oder Videos', () => {
    expect(OFFLINE_EVIDENCE).toBe('Ohne Netz nicht verfügbar');
  });
});

describe('Spiele, die es für einen nicht mehr gibt', () => {
  it('G35 gespeichert, aber nicht mehr in der Liste', () => {
    const [ski, sommer] = [{ id: 'a', title: 'Skiurlaub 2027' }, { id: 'b', title: 'Sommer' }];
    expect(vanishedGames([ski, sommer], [{ id: 'b' }])).toEqual([ski]);
    expect(vanishedGames([ski, sommer], [{ id: 'a' }, { id: 'b' }, { id: 'c' }])).toEqual([]);
  });
});
