// Wortlaut und Aufbau der Erinnerungsmails (Issue #115, Szenarien S65, S66, G50) und der Link zum Spiel darin. Wer wann
// welche Mail bekommt, prüft tests/db/erinnerungsmails.test.ts. Alle Namen und Titel sind erfunden.
import { readFileSync } from 'node:fs';
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { Reminder } from '../../supabase/functions/send-reminders/index';
import { finalLine, type Standing } from '../../src/lib/bingoRules';
import { isUpToDate } from '../../scripts/reminder-schedule';
import { gameIdFromPath } from '../../src/lib/gameLink';

// Das Programm meldet sich beim Laden bei Supabase an; im Test nimmt das niemand entgegen.
vi.stubGlobal('Deno', { serve: () => undefined });
const { reminderMail } = await import('../../supabase/functions/send-reminders/index');
afterAll(() => vi.unstubAllGlobals());

const GAME_ID = '3f0c1c52-7a55-4a5e-9d0c-0a1b2c3d4e5f';
const LINK = `https://bingo.scpisteundprosecco.de/spiel/${GAME_ID}`;
const ended: Reminder = {
  kind: 'ended', gameId: GAME_ID, title: 'Skiurlaub 2027', lastDay: '2027-04-11', daysLeft: 29, winners: ['Anna'], byPoints: false,
};
const deleting: Reminder = { ...ended, kind: 'deleting', daysLeft: 7 };

describe('Wortlaut', () => {
  it('S65 Mail 1 nennt den Gewinner und bis wann die Fotos und Videos da sind', () => {
    const mail = reminderMail(ended);
    expect(mail.subject).toBe('‚Skiurlaub 2027‘ ist vorbei');
    expect(mail.text).toContain(
      `Anna hat gewonnen! Fotos und Videos sind noch bis 11.04.2027 da. Sichere deine Lieblingsbilder vorher in der App: ${LINK}`,
    );
    expect(mail.html).toContain('Anna hat gewonnen! Fotos und Videos sind noch bis 11.04.2027 da. Sichere deine Lieblingsbilder vorher in der App: <a href=');
  });

  it('G50 ohne Bingo nennt Mail 1 den Sieger nach Punkten, bei Gleichstand alle', () => {
    expect(reminderMail({ ...ended, byPoints: true }).text).toContain('Kein Bingo – Sieger nach Punkten: Anna. Fotos und Videos');
    expect(reminderMail({ ...ended, byPoints: true, winners: ['Anna', 'Ben', 'Tom'] }).text).toContain(
      'Kein Bingo – Sieger nach Punkten: Anna, Ben und Tom. Fotos und Videos',
    );
  });

  it('nennt den Gewinner mit denselben Worten wie der Endstand in der App', () => {
    // Das Programm bei Supabase ist eine einzelne Datei und kann den Wortlaut der App nicht mitbenutzen.
    const standing = (name: string, won: boolean): Standing => ({ userId: name, name, place: 1, bingos: won ? 1 : 0, done: 3, won });
    expect(reminderMail(ended).text).toContain(finalLine([standing('Anna', true)]));
    expect(reminderMail({ ...ended, byPoints: true, winners: ['Anna', 'Ben'] }).text).toContain(finalLine([standing('Anna', false), standing('Ben', false)]));
  });

  it('S188 hat niemand ein Feld erledigt, sagt Mail 1 denselben Satz wie der Endstand in der App', () => {
    const nobody: Standing = { userId: 'anna', name: 'Anna', place: 1, bingos: 0, done: 0, won: false };
    const { text, html } = reminderMail({ ...ended, byPoints: true, winners: [] });
    for (const mail of [text, html]) {
      expect(mail).toContain('Kein Bingo – niemand hat ein Feld erledigt. Fotos und Videos sind noch bis 11.04.2027 da.');
      expect(mail).toContain(finalLine([nobody], false));
      expect(mail).not.toContain('Sieger');
    }
  });

  it('S66 Mail 2 kündigt das Löschen an', () => {
    const mail = reminderMail(deleting);
    expect(mail.subject).toBe('Noch 7 Tage: Fotos aus ‚Skiurlaub 2027‘');
    expect(mail.text).toContain(
      `Am 11.04.2027 werden alle Fotos und Videos aus ‚Skiurlaub 2027‘ gelöscht. Sichere sie vorher in der App: ${LINK}`,
    );
    expect(mail.text).not.toContain('Anna');
  });

  it('kommt Mail 2 nach einem Ausfall später, stimmt die Zahl der Tage trotzdem', () => {
    expect(reminderMail({ ...deleting, daysLeft: 5 }).subject).toBe('Noch 5 Tage: Fotos aus ‚Skiurlaub 2027‘');
    expect(reminderMail({ ...deleting, daysLeft: 1 }).subject).toBe('Noch 1 Tag: Fotos aus ‚Skiurlaub 2027‘');
  });
});

describe('Aufbau', () => {
  it.each([ended, deleting])('der Link „Zum Spiel“ führt in das Spiel ($kind)', (reminder) => {
    expect(/<a href="([^"]+)"[^>]*>Zum Spiel<\/a>/.exec(reminderMail(reminder).html)?.[1]).toBe(LINK);
  });

  it('Titel und Namen bleiben Text, auch wenn jemand Mail-Bausteine hineinschreibt', () => {
    const nasty = { title: '<a href="https://example.org">Klick</a> & "Co"', winners: ['<img src=x>'] };
    for (const reminder of [{ ...ended, ...nasty }, { ...deleting, ...nasty }]) {
      const { html } = reminderMail(reminder);
      expect(html).not.toContain('example.org">');
      expect(html).not.toContain('<img');
      expect(html.match(/<a /g)).toHaveLength(1);
    }
    expect(reminderMail({ ...deleting, ...nasty }).html).toContain('&lt;a href=&quot;https://example.org&quot;&gt;Klick&lt;/a&gt; &amp; &quot;Co&quot;');
  });

  it('ein Zeilenumbruch im Titel kommt nicht in den Betreff', () => {
    expect(reminderMail({ ...ended, title: 'Ski\r\nBcc: x' }).subject).toBe('‚Ski Bcc: x‘ ist vorbei');
  });

  it('kommt wie die Anmelde-Mail ohne Bilder und eigene Schrift aus und nutzt nur deren Farben', () => {
    const { html } = reminderMail(ended);
    expect(html).not.toMatch(/<img|@font-face|url\(/i);
    const signIn = readFileSync(new URL('../../supabase/templates/anmelde-code.html', import.meta.url), 'utf8');
    const colors = html.match(/#[0-9a-f]{6}/gi) ?? [];
    expect(colors.length).toBeGreaterThan(0);
    for (const color of colors) expect(signIn).toContain(color);
  });
});

describe('Nachsehen auf GitHub (zweite Prüfung, Befund 1)', () => {
  // Weltzeit; die beiden Läufe beginnen um 10:07 und 11:07 Uhr.
  const upToDate = (ranAt: string, now: string) => isUpToDate(new Date(ranAt), new Date(now));

  it('gut ist nur ein Lauf ab dem zweiten Start des Tages; im Winter verschickt erst der Mail 1', () => {
    expect(upToDate('2027-03-13T11:07:04Z', '2027-03-13T12:37:00Z')).toBe(true);
    expect(upToDate('2027-03-13T10:07:04Z', '2027-03-13T12:37:00Z')).toBe(false);
    expect(upToDate('2027-03-12T11:07:04Z', '2027-03-13T12:37:00Z')).toBe(false);
  });

  it('das gilt auch, wenn GitHub Stunden später nachsieht oder jemand am Vormittag von Hand startet', () => {
    expect(upToDate('2027-03-13T11:07:04Z', '2027-03-14T02:00:00Z')).toBe(true);
    expect(upToDate('2027-03-13T10:07:04Z', '2027-03-14T02:00:00Z')).toBe(false);
    expect(upToDate('2027-03-13T11:07:04Z', '2027-03-14T08:00:00Z')).toBe(true);
    // Der Lauf von eben ist vielleicht noch nicht fertig.
    expect(upToDate('2027-03-13T11:07:04Z', '2027-03-14T11:09:00Z')).toBe(true);
  });
});

describe('Link zum Spiel', () => {
  it('die App erkennt das Spiel an der Adresse aus der Mail', () => {
    expect(gameIdFromPath(new URL(LINK).pathname)).toBe(GAME_ID);
    expect(gameIdFromPath(`/spiel/${GAME_ID.toUpperCase()}/`)).toBe(GAME_ID);
  });

  it('andere und kaputte Adressen führen zu keinem Spiel', () => {
    for (const path of ['/', '/spiel/', '/spiel/abc', `/spiel/${GAME_ID}/mehr`, `/einladung/${GAME_ID}`]) {
      expect(gameIdFromPath(path)).toBeNull();
    }
  });
});
