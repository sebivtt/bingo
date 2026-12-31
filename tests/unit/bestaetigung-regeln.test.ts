// Regeln zur Bestätigung durch einen Mitspieler, die ohne Datenbank gelten (Issue #8): Wortlaut aus dem Issue und die
// Länge des Grunds. Anna, Ben und Carla sind erfunden.
import { describe, expect, it } from 'vitest';
import {
  CONFIRMATION_MESSAGES,
  alreadyAnswered,
  bingoLine,
  checkReason,
  confirmedLabel,
  rejectedLabel,
  requestCountLine,
  requestDetails,
  requestLine,
  waitingLabel,
} from '../../src/lib/confirmationRules';

const request = { id: 'a', gameTitle: 'Skiurlaub 2027', playerName: 'Anna', taskText: 'Als Erster am Lift', iAmWitness: false };

describe('Wortlaut auf der Karte', () => {
  it('S21 wartet, mit und ohne Zeuge', () => {
    expect(waitingLabel(null)).toBe('Wartet auf Bestätigung');
    expect(waitingLabel('Ben')).toBe('Wartet auf Bestätigung · Ben war dabei');
  });

  it('S22 bestätigt; ohne Namen, wenn es das Konto nicht mehr gibt', () => {
    expect(confirmedLabel('Carla')).toBe('Bestätigt von Carla');
    expect(confirmedLabel(null)).toBe('Bestätigt');
  });

  it('S23 abgelehnt, mit und ohne Grund', () => {
    expect(rejectedLabel('Ben', 'zweiter am Lift, nicht erster')).toBe('Ben hat abgelehnt: zweiter am Lift, nicht erster');
    expect(rejectedLabel('Ben', null)).toBe('Ben hat abgelehnt');
    expect(rejectedLabel(null, 'zweiter am Lift')).toBe('Abgelehnt: zweiter am Lift');
  });
});

describe('Startseite', () => {
  it('S21, S117 die Anfrage ist ein ganzer Satz mit Frage', () => {
    expect(requestLine(request)).toBe('Anna sagt: ‚Als Erster am Lift‘ geschafft. Stimmt das?');
  });

  it('S21, S117 darunter der Titel, beim Zeugen „Du warst dabei“; im Spiel selbst ohne Titel', () => {
    const asWitness = { ...request, iAmWitness: true };
    expect(requestDetails(request, true)).toBe('Skiurlaub 2027');
    expect(requestDetails(asWitness, true)).toBe('Skiurlaub 2027 · Du warst dabei');
    expect(requestDetails(asWitness, false)).toBe('Du warst dabei');
    expect(requestDetails(request, false)).toBeNull();
  });

  it('S111, S112 wie viele Anfragen im Spiel warten, in Ein- und Mehrzahl', () => {
    expect(requestCountLine(1)).toBe('1 Anfrage wartet auf dich');
    expect(requestCountLine(2)).toBe('2 Anfragen warten auf dich');
  });

  it('S28 neues Bingo', () => {
    expect(bingoLine({ gameId: 'g', gameTitle: 'Skiurlaub 2027', userId: 'b', playerName: 'Ben' })).toBe('Ben hat ein Bingo · Skiurlaub 2027');
  });
});

describe('Meldungen', () => {
  it('G15, G16 wer schon geantwortet hat', () => {
    expect(alreadyAnswered('confirmed', 'Carla')).toBe('Carla hat schon bestätigt.');
    expect(alreadyAnswered('rejected', 'Ben')).toBe('Ben hat schon abgelehnt.');
    expect(alreadyAnswered('confirmed', null)).toBe('Jemand hat schon bestätigt.');
  });

  it('G16, V30 zurückgezogen und verfallen', () => {
    expect(CONFIRMATION_MESSAGES.withdrawn).toBe('Die Anfrage wurde zurückgezogen.');
    expect(CONFIRMATION_MESSAGES.expired).toBe('Die Anfrage wurde nicht rechtzeitig bestätigt.');
  });
});

describe('Grund einer Ablehnung (G18)', () => {
  it('höchstens 120 Zeichen, ein Emoji zählt als eines', () => {
    expect(checkReason('x'.repeat(120))).toEqual({ ok: true, reason: 'x'.repeat(120) });
    expect(checkReason('⛷️'.repeat(120))).toEqual({ ok: true, reason: '⛷️'.repeat(120) });
    expect(checkReason('x'.repeat(121))).toEqual({ ok: false, message: 'Der Grund darf höchstens 120 Zeichen haben.' });
  });

  it('ist freiwillig; Leerzeichen am Rand fallen weg', () => {
    expect(checkReason('  zweiter am Lift ')).toEqual({ ok: true, reason: 'zweiter am Lift' });
    expect(checkReason('   ')).toEqual({ ok: true, reason: null });
  });
});
