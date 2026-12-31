// Gerüst (Issue #115); der Inhalt folgt nach den Tests.
export type Reminder = {
  kind: 'ended' | 'deleting';
  gameId: string;
  title: string;
  lastDay: string;
  daysLeft: number;
  winners: string[];
  byPoints: boolean;
};

/** Betreff und Inhalt einer Erinnerungsmail. */
export function reminderMail(_reminder: Reminder): { subject: string; html: string; text: string } {
  return { subject: '', html: '', text: '' };
}
