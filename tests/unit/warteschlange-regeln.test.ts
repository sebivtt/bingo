// Regeln der Warteschlange ohne Netz (Issue #41, Szenarien S51–S57, V46, V47, G37, G39–G41, M19), ohne Browser und Datenbank.
import { describe, expect, it } from 'vitest';
import type { BoardCell } from '../../src/lib/playRules';
import { doneLabel, isWaiting } from '../../src/lib/playRules';
import {
  ALL_SENT,
  discardQuestion,
  noSpaceMessage,
  problemLine,
  problemOf,
  sendingLine,
  signOutQuestion,
  toSend,
  tryingLine,
  waitingLine,
  withWaiting,
  type WaitingEntry,
} from '../../src/lib/waitingRules';

const entry = (fields: Partial<WaitingEntry> = {}): WaitingEntry => ({
  id: 'e1',
  userId: 'carla',
  gameId: 'spiel',
  taskId: 'a1',
  taskText: 'Rückwärts fahren',
  kind: 'check',
  phoneTime: '2027-03-08T14:00:00.000Z',
  witness: null,
  problem: null,
  ...fields,
});

const cell = (taskId: string, fields: Partial<BoardCell> = {}): BoardCell => ({ taskId, row: 0, column: 0, checkedAt: null, ...fields });

describe('Wortlaut', () => {
  it('S51 „1 Eintrag wartet auf Netz“, „3 Einträge warten auf Netz“', () => {
    expect(waitingLine(1)).toBe('1 Eintrag wartet auf Netz');
    expect(waitingLine(3)).toBe('3 Einträge warten auf Netz');
  });

  it('S52 „Wird gesendet … 2 von 3“, danach „Alles gesendet.“', () => {
    expect(sendingLine(2, 3)).toBe('Wird gesendet … 2 von 3');
    expect(ALL_SENT).toBe('Alles gesendet.');
  });

  it('S57 Rückfrage vor „Nicht senden“, bei Foto und Video mit dem Zusatz, dass es gelöscht wird', () => {
    expect(discardQuestion('Rückwärts fahren', 'check')).toBe('‚Rückwärts fahren‘ nicht senden? Das Feld ist dann wieder offen.');
    expect(discardQuestion('Rückwärts fahren', 'request')).toBe('‚Rückwärts fahren‘ nicht senden? Das Feld ist dann wieder offen.');
    expect(discardQuestion('Rückwärts fahren', 'photo')).toBe(
      '‚Rückwärts fahren‘ nicht senden? Das Feld ist dann wieder offen. Das Foto wird gelöscht.',
    );
    expect(discardQuestion('Rückwärts fahren', 'video')).toBe(
      '‚Rückwärts fahren‘ nicht senden? Das Feld ist dann wieder offen. Das Video wird gelöscht.',
    );
  });

  it('V46, V47, G37 je Ablehnung die passende Meldung', () => {
    expect(problemLine('late', 'Rückwärts fahren')).toBe('‚Rückwärts fahren‘ kam zu spät an und zählt nicht.');
    expect(problemLine('removed', 'Rückwärts fahren')).toBe(
      'Du wurdest aus diesem Spiel entfernt. ‚Rückwärts fahren‘ wurde nicht gesendet.',
    );
    expect(problemLine('done', 'Rückwärts fahren')).toBe('‚Rückwärts fahren‘ war schon erledigt.');
    expect(problemLine('gone', 'Rückwärts fahren')).toBe('Du spielst hier nicht mehr mit. ‚Rückwärts fahren‘ wurde nicht gesendet.');
  });

  it('G40, G41 kein Platz auf dem Handy und wiederholt gescheitertes Senden', () => {
    expect(noSpaceMessage('video')).toBe('Auf dem Handy ist nicht genug Platz. Das Video konnte nicht gespeichert werden.');
    expect(noSpaceMessage('photo')).toBe('Auf dem Handy ist nicht genug Platz. Das Foto konnte nicht gespeichert werden.');
    expect(noSpaceMessage('check')).toBe('Auf dem Handy ist nicht genug Platz. Der Haken konnte nicht gespeichert werden.');
    expect(noSpaceMessage('request')).toBe('Auf dem Handy ist nicht genug Platz. Die Anfrage konnte nicht gespeichert werden.');
    expect(tryingLine('Rückwärts fahren')).toBe('‚Rückwärts fahren‘ konnte noch nicht gesendet werden. Die App versucht es weiter.');
  });

  it('G39 Rückfrage beim Abmelden nur, wenn etwas verloren ginge', () => {
    expect(signOutQuestion([])).toBeNull();
    expect(signOutQuestion([entry()])).toBe('Abmelden? 1 Eintrag wartet noch auf Netz und geht dann verloren.');
    expect(signOutQuestion([entry(), entry(), entry()])).toBe('Abmelden? 3 Einträge warten noch auf Netz und gehen dann verloren.');
  });

  it('G39 auch ein nicht angenommenes Foto ginge verloren, eine Meldung zu einem Haken nicht', () => {
    expect(signOutQuestion([entry({ kind: 'photo', problem: 'late' })])).toBe('Abmelden? 1 Foto oder Video ist noch nicht gesichert und geht dann verloren.');
    expect(signOutQuestion([entry({ problem: 'late' })])).toBeNull();
    expect(signOutQuestion([entry(), entry({ kind: 'photo', problem: 'late' }), entry({ kind: 'video', problem: 'done' })])).toBe(
      'Abmelden? 1 Eintrag wartet noch auf Netz und geht dann verloren. 2 Fotos oder Videos sind noch nicht gesichert und gehen dann verloren.',
    );
  });
});

describe('Ablehnung der Datenbank', () => {
  it('ordnet jede Ablehnung zu; anderes ist ein Fehler, den die App weiter versucht', () => {
    expect(problemOf('game_ended')).toBe('late');
    expect(problemOf('not_allowed')).toBe('gone');
    for (const reason of ['already_done', 'photo_changed', 'video_changed', 'already_confirmed']) expect(problemOf(reason)).toBe('done');
    expect(problemOf('photo_missing')).toBeNull();
  });
});

describe('was als Nächstes gesendet wird', () => {
  it('das Älteste zuerst, ohne nicht Angenommenes', () => {
    const entries = [
      entry({ id: 'neu', phoneTime: '2027-03-08T15:00:00.000Z' }),
      entry({ id: 'alt', phoneTime: '2027-03-08T13:00:00.000Z' }),
      entry({ id: 'zu spät', phoneTime: '2027-03-08T12:00:00.000Z', problem: 'late' }),
    ];
    expect(toSend(entries).map(({ id }) => id)).toEqual(['alt', 'neu']);
  });
});

describe('das eigene Brett mit wartenden Einträgen', () => {
  it('S51, S53 ein wartender Haken, ein Foto oder Video wirkt erledigt und zählt mit', () => {
    for (const kind of ['check', 'photo', 'video'] as const) {
      const waiting = entry({ kind });
      const cells = withWaiting([cell('a1'), cell('a2')], [waiting]);
      expect(cells[0]).toMatchObject({ checkedAt: waiting.phoneTime, waiting });
      expect(cells[1]).toEqual(cell('a2'));
      expect(doneLabel(cells, 3, false)).toBe('1 von 9 erledigt');
    }
  });

  it('S54 eine wartende Anfrage: Das Feld ist noch nicht erledigt', () => {
    const [shown] = withWaiting([cell('a1')], [entry({ kind: 'request' })]);
    expect(shown).toMatchObject({ checkedAt: null, waiting: { kind: 'request' } });
  });

  it('M20 ein Foto wartet, während die Anfrage schon gesendet ist: Es zählt das Foto', () => {
    const open = { requestId: 'r', status: 'open' as const, witness: null, answeredBy: null, reason: null };
    const [shown] = withWaiting([cell('a1', { confirmation: open })], [entry({ kind: 'photo' })]);
    expect(isWaiting(shown)).toBe(false);
    expect(shown!.checkedAt).not.toBeNull();
  });

  it('G36 ist das Feld beim Server schon erledigt, gilt das; der Eintrag wartet nur noch auf die Antwort', () => {
    const done = cell('a1', { checkedAt: '2027-03-08T14:00:00.000Z' });
    expect(withWaiting([done], [entry()])).toEqual([done]);
  });

  it('V46 nicht Angenommenes zählt nicht: Das Feld ist wieder offen', () => {
    expect(withWaiting([cell('a1')], [entry({ problem: 'late' })])).toEqual([cell('a1')]);
  });
});
