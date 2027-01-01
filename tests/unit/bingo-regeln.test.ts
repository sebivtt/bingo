// Regeln zu Bingo, Rangliste und Spielende ohne Datenbank (Issue #7, Szenarien S10, S14–S18, S20 und Wortlaut). Wer
// gewinnt und auf welchem Platz steht, rechnet die Datenbank (tests/db/bingo.test.ts). Namen und Spiele sind erfunden.
import { describe, expect, it } from 'vitest';
import {
  canEnd,
  endQuestion,
  finalLine,
  firstBingoLine,
  fullLines,
  graceNotice,
  isProvisional,
  standingDetails,
  winnerLine,
  winnerSummary,
  type Standing,
} from '../../src/lib/bingoRules';
import { gameStatus, statusLabel } from '../../src/lib/gameRules';
import type { BoardCell } from '../../src/lib/playRules';

/** Ein Brett der Größe `size`; abgehakt sind die Felder mit diesen Nummern (von 1, zeilenweise). */
function board(size: number, checked: number[]): BoardCell[] {
  return Array.from({ length: size * size }, (_, index) => ({
    taskId: `t${index + 1}`,
    row: Math.floor(index / size),
    column: index % size,
    checkedAt: checked.includes(index + 1) ? '2027-03-06T10:00:00Z' : null,
  }));
}

/** Die Reihen als Feldnummern, damit man sie lesen kann. */
const numbers = (size: number, checked: number[], freeCell = false) =>
  fullLines(
    board(size, checked).filter((cell) => !freeCell || cell.taskId !== `t${(size * size + 1) / 2}`),
    size,
    freeCell,
  ).map((line) => line.map((cell) => cell.row * size + cell.column + 1));

const standing = (name: string, place: number, bingos: number, done: number, won = false): Standing => ({
  userId: name,
  name,
  place,
  bingos,
  done,
  won,
});

describe('volle Reihen', () => {
  it('S10 waagerecht, senkrecht und in beiden Diagonalen', () => {
    expect(numbers(3, [4, 5, 6])).toEqual([[4, 5, 6]]);
    expect(numbers(3, [2, 5, 8])).toEqual([[2, 5, 8]]);
    expect(numbers(3, [1, 5, 9])).toEqual([[1, 5, 9]]);
    expect(numbers(3, [3, 5, 7])).toEqual([[3, 5, 7]]);
    expect(numbers(4, [4, 7, 10, 13])).toEqual([[4, 7, 10, 13]]);
  });

  it('keine Reihe, solange ein Feld fehlt', () => {
    expect(numbers(5, [1, 2, 3, 4])).toEqual([]);
    expect(numbers(3, [])).toEqual([]);
  });

  it('S14 ein Feld darf zu mehreren Reihen gehören; jede zählt einzeln', () => {
    expect(numbers(3, [1, 4, 5, 6, 9])).toEqual([
      [4, 5, 6],
      [1, 5, 9],
    ]);
    expect(numbers(3, [1, 2, 3, 4, 5, 6, 7, 8, 9])).toHaveLength(8);
  });

  it('S15 das Freifeld zählt in seiner Reihe mit', () => {
    expect(numbers(3, [4, 6], true)).toEqual([[4, 5, 6]]);
    expect(numbers(5, [11, 12, 14, 15], true)).toEqual([[11, 12, 13, 14, 15]]);
  });
});

describe('Wortlaut', () => {
  it('Rangliste: Mehrzahl und Einzahl', () => {
    expect(standingDetails(standing('Anna', 1, 2, 14))).toBe('2 Bingos · 14 Felder');
    expect(standingDetails(standing('Ben', 2, 1, 1))).toBe('1 Bingo · 1 Feld');
    expect(standingDetails(standing('Tom', 3, 0, 0))).toBe('0 Bingos · 0 Felder');
  });

  it('S10, S118 im laufenden Spiel „hat das erste Bingo!“, vor dem ersten Bingo nichts', () => {
    expect(firstBingoLine([standing('Ben', 1, 2, 12), standing('Anna', 2, 1, 5, true)])).toBe('Anna hat das erste Bingo!');
    expect(firstBingoLine([standing('Ben', 1, 0, 3), standing('Anna', 2, 0, 2)])).toBeNull();
  });

  it('S119 nach dem Ende „hat gewonnen!“, ohne Bingo nichts', () => {
    expect(winnerLine([standing('Ben', 1, 2, 12), standing('Anna', 2, 1, 5, true)])).toBe('Anna hat gewonnen!');
    expect(winnerLine([standing('Ben', 1, 0, 3), standing('Anna', 2, 0, 2)])).toBeNull();
  });

  it('S16, S18 Endstand mit und ohne Bingo', () => {
    expect(finalLine([standing('Ben', 1, 2, 12), standing('Anna', 2, 1, 5, true)])).toBe('Anna hat gewonnen!');
    expect(finalLine([standing('Anna', 1, 0, 3), standing('Ben', 2, 0, 2)])).toBe(
      'Kein Bingo – Sieger nach Punkten: Anna',
    );
  });

  it('S18 bei völligem Gleichstand stehen alle auf Platz 1 als Sieger nach Punkten', () => {
    expect(finalLine([standing('Anna', 1, 0, 3), standing('Ben', 1, 0, 3), standing('Tom', 1, 0, 3)])).toBe(
      'Kein Bingo – Sieger nach Punkten: Anna, Ben und Tom',
    );
  });

  it('S188, G203 hat niemand ein Feld erledigt, gibt es keinen Sieger; das Freifeld zählt dabei nicht', () => {
    const nobody = 'Kein Bingo – niemand hat ein Feld erledigt.';
    expect(finalLine([standing('Anna', 1, 0, 0), standing('Ben', 1, 0, 0)], false)).toBe(nobody);
    expect(finalLine([standing('Anna', 1, 0, 1), standing('Ben', 1, 0, 1)], true)).toBe(nobody);
  });

  it('G204 ein einziges Feld genügt für den Sieger nach Punkten', () => {
    expect(finalLine([standing('Ben', 1, 0, 1), standing('Anna', 2, 0, 0)], false)).toBe('Kein Bingo – Sieger nach Punkten: Ben');
    expect(finalLine([standing('Ben', 1, 0, 2), standing('Anna', 2, 0, 1)], true)).toBe('Kein Bingo – Sieger nach Punkten: Ben');
  });

  it('S16 Rückfrage beim Beenden', () => {
    expect(endQuestion('Skiurlaub 2027')).toBe(
      '‚Skiurlaub 2027‘ jetzt beenden? Danach lässt sich nichts mehr abhaken.',
    );
  });
});

describe('Spielende und Nachfrist', () => {
  const started = '2027-03-05T09:00:00Z';
  const byHand = { startedAt: started, endsOn: '2027-03-20', endedAt: '2027-03-12T20:00:00Z' };
  const byDate = { startedAt: started, endsOn: '2027-03-12', endedAt: null };

  it('S16 von Hand beendet ist beendet, auch wenn das Enddatum noch kommt', () => {
    expect(gameStatus(byHand, new Date('2027-03-12T20:00:01Z'))).toBe('ended');
    expect(statusLabel(byHand, new Date('2027-03-12T20:00:01Z'))).toBe('Beendet');
    expect(gameStatus({ ...byHand, endsOn: null }, new Date('2027-03-12T20:00:01Z'))).toBe('ended');
  });

  it('S16 von Hand beendet: vorläufig bis 12:00 Uhr deutscher Zeit am Folgetag', () => {
    expect(isProvisional(byHand, new Date('2027-03-12T20:00:01Z'))).toBe(true);
    expect(isProvisional(byHand, new Date('2027-03-13T10:59:59Z'))).toBe(true);
    expect(isProvisional(byHand, new Date('2027-03-13T11:00:00Z'))).toBe(false);
    expect(isProvisional(byHand, new Date('2027-03-20T08:00:00Z'))).toBe(false);
  });

  it('V20 „Spiel beenden“ nur für den Ersteller und nur, solange das Spiel läuft', () => {
    const running = { ...byDate, creatorId: 'tom' };
    const now = new Date('2027-03-10T10:00:00Z');
    expect(canEnd(running, 'tom', now)).toBe(true);
    expect(canEnd(running, 'anna', now)).toBe(false);
    expect(canEnd({ ...running, startedAt: null }, 'tom', now)).toBe(false);
    expect(canEnd({ ...running, endedAt: '2027-03-09T10:00:00Z' }, 'tom', now)).toBe(false);
  });

  it('S17 am Enddatum läuft das Spiel, danach ist es vorläufig, ab 12:00 Uhr endgültig', () => {
    expect(isProvisional(byDate, new Date('2027-03-12T22:59:59Z'))).toBe(false);
    expect(gameStatus(byDate, new Date('2027-03-12T22:59:59Z'))).toBe('running');
    expect(isProvisional(byDate, new Date('2027-03-12T23:00:00Z'))).toBe(true);
    expect(isProvisional(byDate, new Date('2027-03-13T10:59:59Z'))).toBe(true);
    expect(isProvisional(byDate, new Date('2027-03-13T11:00:00Z'))).toBe(false);
  });

  it('die 12:00 Uhr gelten auch am Tag der Zeitumstellung', () => {
    const game = { startedAt: started, endsOn: '2027-03-27', endedAt: null };
    expect(isProvisional(game, new Date('2027-03-28T09:59:59Z'))).toBe(true);
    expect(isProvisional(game, new Date('2027-03-28T10:00:00Z'))).toBe(false);
  });

  it('Hinweis zur Nachfrist: am Abend „morgen“, nach Mitternacht „heute“', () => {
    expect(graceNotice(byHand, new Date('2027-03-12T20:30:00Z'))).toBe(
      'Spiel beendet. Bis morgen 12:00 Uhr können noch Haken vom Berg eintreffen; die Rangliste ist so lange vorläufig.',
    );
    expect(graceNotice(byDate, new Date('2027-03-13T07:00:00Z'))).toBe(
      'Spiel beendet. Bis heute 12:00 Uhr können noch Haken vom Berg eintreffen; die Rangliste ist so lange vorläufig.',
    );
  });

  it('S20 „Meine Spiele“: Gewinnerin sofort, Sieger nach Punkten erst nach der Nachfrist', () => {
    const evening = new Date('2027-03-12T20:30:00Z');
    const later = new Date('2027-03-14T08:00:00Z');
    expect(winnerSummary(byHand, { names: ['Anna'], byPoints: false }, evening)).toBe('Gewonnen: Anna');
    expect(winnerSummary(byHand, { names: ['Anna'], byPoints: true }, evening)).toBeNull();
    expect(winnerSummary(byHand, { names: ['Anna'], byPoints: true }, later)).toBe('Sieger nach Punkten: Anna');
    expect(winnerSummary(byHand, { names: ['Anna', 'Ben'], byPoints: true }, later)).toBe(
      'Sieger nach Punkten: Anna und Ben',
    );
    expect(winnerSummary(byHand, undefined, later)).toBeNull();
  });
});
