// Sicherung zurückspielen: Wann eine Datenbank als verstummt gilt (Issue #180). Dass das Programm dann endet und was es sagt,
// prüft tests/db/sicherung-zurueckspielen.test.ts im Zeitraffer.
import { describe, expect, it } from 'vitest';
import { limits } from '../../scripts/database-watch.ts';

describe('verstummte Datenbank beim Zurückspielen', () => {
  it('G174, G175 spätestens nach 2 Minuten ohne Antwort ist Schluss, auch wenn die letzte Nachfrage erst kurz davor begann', () => {
    const { askEvery, answerWithin, silentAfter } = limits({});
    // Eine Nachfrage wartet zweimal: auf die Verbindung und auf die Antwort.
    expect(silentAfter + askEvery + 2 * answerWithin).toBeLessThanOrEqual(120_000);
  });

  it('ein kurzes Stocken des Netzes bricht nichts ab: Erst mehrere Nachfragen ohne Antwort zählen', () => {
    const { askEvery, answerWithin, silentAfter } = limits({});
    expect(silentAfter).toBeGreaterThanOrEqual(2 * (askEvery + 2 * answerWithin));
  });

  it('G176 beim Aufbau ist spätestens nach 2 Minuten Schluss', () => {
    // Aufbau und erste Frage zusammen.
    expect(2 * limits({}).connectWithin).toBeLessThanOrEqual(120_000);
  });

  it('der Zeitraffer der Tests verkürzt alle Zeiten gleich; ohne brauchbare Angabe gelten die echten', () => {
    const real = limits({});
    expect(limits({ RESTORE_TIME_LAPSE: '10' })).toEqual(Object.fromEntries(Object.entries(real).map(([name, ms]) => [name, ms / 10])));
    for (const value of ['', '0', 'x', '0.5']) expect(limits({ RESTORE_TIME_LAPSE: value }), value).toEqual(real);
  });
});
