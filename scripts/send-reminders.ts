// Verschickt die Erinnerungsmails nach dem Spielende und vor dem Löschen der Fotos und Videos (Issue #115, NAW-06). Läuft
// jeden Mittag auf GitHub (.github/workflows/erinnern.yml). Wer welche Mail bekommt, entscheidet die Datenbank
// (`due_reminders`); verschickt wird über Resend. Endet mit einem Fehler, wenn eine Mail nicht angenommen wurde; dann
// meldet es der Ablauf Sebastian, und der nächste Lauf holt sie nach.
import { queryDatabase, setting } from './database.ts';
import { reminderMail, type Reminder } from './reminder-mail.ts';

type Row = {
  game_id: string;
  user_id: string;
  kind: Reminder['kind'];
  email: string;
  title: string;
  last_day: string;
  days_left: number;
  /** `null` für jemanden ohne Anzeigenamen; das geht nur an der App vorbei. */
  winners: (string | null)[];
  by_points: boolean;
};

const SENDER = 'Bingo <bingo@scpisteundprosecco.de>';

/** Höchstens so viele Erinnerungen am Tag; Resend verschickt 100 (docs/betrieb.md), der Rest bleibt für Anmelde-Mails. */
const DAILY_LIMIT = 60;

/** Bei diesen Antworten scheitert auch jede weitere Mail: Schlüssel falsch oder Menge erreicht. */
const HOPELESS = [401, 403, 429];

/** So oft hintereinander darf Resend gar nicht antworten, bevor das Programm aufgibt. */
const MAX_SILENT = 3;

/** Warum eine Mail nicht hinausging; `status` fehlt, wenn keine Antwort kam. */
type Refusal = { status?: number; reason: string };

/** Verschickt eine Mail; `null`, wenn Resend sie angenommen hat, sonst die Antwort ohne deren Text, der die Adresse nennen kann. */
async function send(row: Row, apiKey: string): Promise<Refusal | null> {
  const { subject, html, text } = reminderMail({
    kind: row.kind,
    gameId: row.game_id,
    title: row.title,
    lastDay: row.last_day,
    daysLeft: row.days_left,
    // Wie in der App.
    winners: row.winners.map((name) => name ?? '–'),
    byPoints: row.by_points,
  });
  const request = fetch(`${process.env.RESEND_API_URL ?? 'https://api.resend.com'}/emails`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${apiKey}`,
      'content-type': 'application/json',
      // Kam die Mail an, aber die Antwort nicht zurück, verschickt Resend dieselbe beim nächsten Lauf nicht noch einmal.
      'idempotency-key': `${row.kind}/${row.game_id}/${row.user_id}`,
    },
    body: JSON.stringify({ from: SENDER, to: [row.email], subject, html, text }),
    signal: AbortSignal.timeout(10_000),
  });
  const response = await request.catch(() => null);
  if (!response) return { reason: 'keine Antwort' };
  if (response.ok) return null;
  const answer = (await response.json().catch(() => null)) as { name?: unknown } | null;
  // Dieselbe Mail kam schon früher an, nur mit anderem Inhalt, etwa „Noch 7 Tage“ statt „Noch 6 Tage“.
  if (response.status === 409 && answer?.name === 'invalid_idempotent_request') return null;
  return { status: response.status, reason: `${response.status} ${typeof answer?.name === 'string' ? answer.name : ''}`.trim() };
}

async function main(): Promise<void> {
  const databaseUrl = setting('SUPABASE_DB_URL');
  const apiKey = setting('RESEND_API_KEY');
  const rows = queryDatabase<Row>(databaseUrl, `select * from public.due_reminders(${DAILY_LIMIT})`);
  if (rows.length === 0) return console.log('Nichts zu verschicken.');
  const refusals: string[] = [];
  let sent = 0;
  let silent = 0;
  for (const row of rows) {
    const refusal = await send(row, apiKey);
    if (refusal) {
      refusals.push(refusal.reason);
      silent = refusal.status === undefined ? silent + 1 : 0;
      if (silent === MAX_SILENT || (refusal.status !== undefined && HOPELESS.includes(refusal.status))) break;
      continue;
    }
    silent = 0;
    sent += 1;
    // Gleich nach jeder Mail, damit ein Abbruch keine zweite auslöst. Die Kennungen kommen aus der Datenbank.
    queryDatabase(databaseUrl, `select public.mark_reminder_sent('${row.game_id}', '${row.user_id}', '${row.kind}')`);
  }
  console.log(`${sent} von ${rows.length} Mails verschickt.`);
  if (refusals.length > 0) throw new Error(`Antwort von Resend: ${[...new Set(refusals)].join(', ')}`);
}

try {
  await main();
} catch (error) {
  console.log(`::error::Erinnerungen nicht alle verschickt: ${error instanceof Error ? error.message : 'unbekannter Fehler'}`);
  process.exitCode = 1;
}
