// Regeln zum Laden und zur angefangenen Anmeldung (Issue #83), ohne Browser und Datenbank.
import { describe, expect, it } from 'vitest';
import { loadOrder } from '../../src/lib/loadOrder';
import { signInStage } from '../../src/lib/pendingRules';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const NOW = Date.parse('2027-03-06T18:00:00Z');

describe('Zwei Ladevorgänge überholen sich (G215)', () => {
  it('die ältere Antwort ersetzt die neuere nicht, auch nicht mit einem Fehler', () => {
    const order = loadOrder();
    const first = order.begin(false);
    const second = order.begin(true);
    expect(order.counts(second, 'fresh')).toBe(true);
    expect(order.counts(first, 'fresh')).toBe(false);
    expect(order.counts(first, 'failed')).toBe(false);
  });

  it('kommt die ältere Antwort zuerst, erscheint sie, und die neuere ersetzt sie', () => {
    const order = loadOrder();
    const first = order.begin(false);
    const second = order.begin(true);
    expect(order.counts(first, 'fresh')).toBe(true);
    expect(order.counts(second, 'fresh')).toBe(true);
  });

  it('scheitert der alte Versuch, während „Nochmal versuchen“ läuft, kommt keine Meldung; scheitert der neue, schon', () => {
    const order = loadOrder();
    const first = order.begin(false);
    const second = order.begin(true);
    expect(order.counts(first, 'failed')).toBe(false);
    expect(order.counts(second, 'failed')).toBe(true);
  });
});

describe('Gespeicherter Stand (Befund 2 der unabhängigen Prüfung)', () => {
  it('springt er für den zweiten Versuch ein, erscheint die frische Antwort des ersten trotzdem', () => {
    const order = loadOrder();
    const first = order.begin(false);
    const second = order.begin(true);
    expect(order.counts(second, 'saved')).toBe(true);
    expect(order.counts(first, 'fresh')).toBe(true);
    expect(order.counts(second, 'fresh')).toBe(true);
  });
});

describe('Angefangene Anmeldung verfällt (H3)', () => {
  it('bis eine Stunde nach dem Code geht es bei „Code eingeben“ weiter (S200)', () => {
    expect(signInStage(NOW, NOW)).toBe('code');
    expect(signInStage(NOW - 10 * MINUTE, NOW)).toBe('code');
    expect(signInStage(NOW - HOUR + 1, NOW)).toBe('code');
  });

  it('danach bleibt 24 Stunden lang nur die Mail-Adresse (S201)', () => {
    expect(signInStage(NOW - HOUR, NOW)).toBe('email');
    expect(signInStage(NOW - 2 * HOUR, NOW)).toBe('email');
    expect(signInStage(NOW - 24 * HOUR + 1, NOW)).toBe('email');
  });

  it('nach 24 Stunden ist auch sie weg (G216)', () => {
    expect(signInStage(NOW - 24 * HOUR, NOW)).toBe('gone');
    expect(signInStage(NOW - 25 * HOUR, NOW)).toBe('gone');
  });
});
