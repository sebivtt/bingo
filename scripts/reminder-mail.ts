// Wortlaut und Aufbau der beiden Erinnerungsmails (Issue #115, „Beispiel“). Aussehen wie die Anmelde-Mail
// (supabase/templates/anmelde-code.html): ohne Bilder, ohne eigene Schrift, mit den Vereinsfarben (#38).
import { winnerText } from '../src/lib/winnerText.ts';

const APP_URL = 'https://bingo.scpisteundprosecco.de';

/** Was in einer Erinnerung steht. */
export type Reminder = {
  /** `ended`: nach dem Ende der Nachfrist (S65); `deleting`: vor dem Löschen (S66). */
  kind: 'ended' | 'deleting';
  gameId: string;
  title: string;
  /** Der letzte Tag der Fotos und Videos, als `JJJJ-MM-TT`. */
  lastDay: string;
  /** Tage bis dahin; üblich sind 7, nach einem Ausfall weniger. */
  daysLeft: number;
  winners: string[];
  byPoints: boolean;
};

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Betreff und der Satz vor dem Link; `title` ohne Zeilenumbrüche, denn der Betreff ist eine Zeile. */
function wording({ kind, lastDay, daysLeft, winners, byPoints }: Reminder, title: string): { subject: string; sentence: string } {
  const date = lastDay.split('-').reverse().join('.');
  if (kind === 'deleting') {
    return {
      subject: `Noch ${daysLeft} ${daysLeft === 1 ? 'Tag' : 'Tage'}: Fotos aus ‚${title}‘`,
      sentence: `Am ${date} werden alle Fotos und Videos aus ‚${title}‘ gelöscht. Sichere sie vorher in der App:`,
    };
  }
  const winner = winnerText({ names: winners, byPoints });
  return {
    subject: `‚${title}‘ ist vorbei`,
    sentence: `${winner}${byPoints ? '.' : ''} Fotos und Videos sind noch bis ${date} da. Sichere deine Lieblingsbilder vorher in der App:`,
  };
}

/** Betreff und Inhalt einer Erinnerungsmail, als HTML und als reiner Text. */
export function reminderMail(reminder: Reminder): { subject: string; html: string; text: string } {
  const { subject, sentence } = wording(reminder, reminder.title.replace(/\s+/g, ' '));
  const link = `${APP_URL}/spiel/${reminder.gameId}`;
  const html = `<!doctype html>
<html lang="de">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="font-family: -apple-system, Helvetica, Arial, sans-serif; font-size: 16px; line-height: 1.5; color: #1e2050; background: #ffffff;">
    <p>Hallo!</p>
    <p>${escapeHtml(sentence)} <a href="${link}" style="color: #5560ee;">Zum Spiel</a></p>
  </body>
</html>
`;
  return { subject, html, text: `Hallo!\n\n${sentence} ${link}\n` };
}
