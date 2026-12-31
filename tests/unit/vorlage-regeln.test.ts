// Regeln fürs Kopieren eines Bretts als Vorlage, ohne Datenbank (Issue #13, Wortlaut, Szenarien G52 und V55).
import { describe, expect, it } from 'vitest';
import { COPY_MESSAGES, canCopy, copyQuestion, copyTitle } from '../../src/lib/copyRules';
import { textLength } from '../../src/lib/displayName';
import { checkTitle } from '../../src/lib/gameRules';

describe('Wortlaut', () => {
  it('Rückfrage und Hinweis wie im Issue', () => {
    expect(copyQuestion('Skiurlaub 2027')).toBe(
      'Neues Spiel aus ‚Skiurlaub 2027‘ anlegen? Aufgaben und Einstellungen werden übernommen, Mitspieler, Haken und Fotos nicht.',
    );
    expect(COPY_MESSAGES.copied).toBe('Kopie angelegt. Pass Titel und Enddatum in den Einstellungen an.');
  });
});

describe('Titel der Kopie', () => {
  it('S68 „ (Kopie)“ kommt hinter den Titel', () => {
    expect(copyTitle('Skiurlaub 2027')).toBe('Skiurlaub 2027 (Kopie)');
  });

  it('G52 ein Titel mit 58 Zeichen wird auf zusammen 60 gekürzt, einer mit 52 bleibt ganz', () => {
    expect(copyTitle('a'.repeat(58))).toBe(`${'a'.repeat(52)} (Kopie)`);
    expect(copyTitle('a'.repeat(52))).toBe(`${'a'.repeat(52)} (Kopie)`);
    expect(textLength(copyTitle('a'.repeat(60)))).toBe(60);
  });

  it('G52 gekürzt wird zwischen sichtbaren Zeichen, nie mitten in einem Emoji', () => {
    const title = copyTitle('👨‍👩‍👧'.repeat(30) + 'a'.repeat(30));
    expect(title).toBe(`${'👨‍👩‍👧'.repeat(30)}${'a'.repeat(22)} (Kopie)`);
    expect(checkTitle(title).ok).toBe(true);
  });

  it('G52 auch ein Titel aus langen Emojis passt mit Zusatz in die Datenbank (höchstens 240 interne Zeichen)', () => {
    const title = copyTitle('👨‍👩‍👧‍👦'.repeat(34));
    expect(title).toBe(`${'👨‍👩‍👧‍👦'.repeat(33)} (Kopie)`);
    expect([...title].length).toBeLessThanOrEqual(240);
  });

  it('G52 endet der gekürzte Titel mit einem Leerzeichen, steht vor „(Kopie)“ nur eins', () => {
    expect(copyTitle(`${'a'.repeat(51)} ${'b'.repeat(8)}`)).toBe(`${'a'.repeat(51)} (Kopie)`);
  });
});

describe('Wer kopieren darf', () => {
  const preparing = { creatorId: 'tom', startedAt: null, tasksVisibleBeforeStart: false };
  const started = { ...preparing, startedAt: '2027-03-05T08:00:00Z' };

  it('der Ersteller immer', () => {
    expect(canCopy(preparing, 'tom')).toBe(true);
    expect(canCopy(started, 'tom')).toBe(true);
  });

  it('V55 ein Mitspieler vor dem Start nur, wenn er die Aufgaben schon sehen darf', () => {
    expect(canCopy(preparing, 'anna')).toBe(false);
    expect(canCopy({ ...preparing, tasksVisibleBeforeStart: true }, 'anna')).toBe(true);
  });

  it('S69 ein Mitspieler nach dem Start', () => {
    expect(canCopy(started, 'anna')).toBe(true);
  });
});
