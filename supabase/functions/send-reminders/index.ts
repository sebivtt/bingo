// Gerüst (Issue #115); der Inhalt folgt nach den Tests.
declare const Deno: { serve: (handler: (request: Request) => Promise<Response>) => void };

/** Was in einer Erinnerung steht. */
export type Reminder = {
  kind: 'ended' | 'deleting'; gameId: string; title: string; lastDay: string; daysLeft: number; winners: string[]; byPoints: boolean;
};

/** Betreff und Inhalt einer Erinnerungsmail. */
export function reminderMail(reminder: Reminder): { subject: string; html: string; text: string } {
  return { subject: '', html: '', text: reminder.kind && '' };
}

Deno.serve(() => Promise.resolve(new Response(null)));
