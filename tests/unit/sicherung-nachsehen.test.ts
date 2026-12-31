// Wann die letzte Sicherung am Morgen noch frisch ist (Issue #116, Szenarien S1 und G1; Befund 1 der unabhängigen Prüfung).
import { describe, expect, it } from 'vitest';
import { BACKUP_START, isUpToDate } from '../../scripts/reminder-schedule';

const morning = new Date('2027-03-09T05:23:00Z');
const isFresh = (ranAt: string, now = morning) => isUpToDate(new Date(ranAt), now, BACKUP_START);

describe('ob die Sicherung der letzten Nacht da ist', () => {
  it('S1 die Sicherung dieser Nacht zählt, auch wenn GitHub Stunden später nachsieht', () => {
    expect(isFresh('2027-03-09T01:47:30Z')).toBe(true);
    expect(isFresh('2027-03-09T01:47:30Z', new Date('2027-03-09T21:00:00Z'))).toBe(true);
  });

  it('G1 fiel diese Nacht aus, fällt das am selben Morgen auf, auch wenn gestern tagsüber von Hand gesichert wurde', () => {
    expect(isFresh('2027-03-08T01:47:30Z')).toBe(false);
    expect(isFresh('2027-03-08T08:00:00Z')).toBe(false);
    expect(isFresh('2027-03-08T20:00:00Z')).toBe(false);
  });

  it('älter als 26 Stunden zählt nie, egal wann jemand nachsieht', () => {
    for (let hour = 0; hour < 24; hour += 1) {
      for (const minute of [0, 50]) {
        const now = new Date(Date.UTC(2027, 2, 9, hour, minute));
        expect(isUpToDate(new Date(now.getTime() - 26 * 3_600_000), now, BACKUP_START)).toBe(false);
      }
    }
  });
});
