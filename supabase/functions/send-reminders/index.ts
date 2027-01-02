// Verschickt die Erinnerungsmails nach dem Spielende und vor dem Löschen der Fotos und Videos (Issue #115, NAW-06). Läuft bei
// Supabase (Edge Function) in Frankfurt; jeden Mittag startet es die Datenbank selbst (`start_reminders`). Wer welche Mail
// bekommt, entscheidet die Datenbank (`due_reminders`); verschickt wird über Resend. GitHub bekommt nichts davon.
//
// Eine einzelne Datei ohne Importe, weil Sebastian sie im Dashboard von Supabase einsetzt (docs/betrieb.md, Schritt E).
// Nach jeder Änderung hier muss er das wiederholen. Protokoll und Antwort nennen nur Anzahlen und Arten von Fehlern,
// nie Namen, Titel, Adressen oder Kennungen.

/** Was die Umgebung bei Supabase bereitstellt; nur das, was hier gebraucht wird. */
declare const Deno: {
  env: { get: (name: string) => string | undefined };
  serve: (handler: (request: Request) => Promise<Response>) => void;
};

const APP_URL = 'https://bingo.scpisteundprosecco.de';
const SENDER = 'Bingo <bingo@scpisteundprosecco.de>';

/** Höchstens so viele Erinnerungen am Tag; Resend verschickt 100 (docs/betrieb.md), der Rest bleibt für Anmelde-Mails. */
const DAILY_LIMIT = 60;

/** Bei diesen Antworten scheitert auch jede weitere Mail: Schlüssel falsch oder Menge erreicht. */
const HOPELESS = [401, 403, 429];

/** So oft hintereinander darf Resend gar nicht antworten, bevor das Programm aufgibt. */
const MAX_SILENT = 3;

/** Pause vor jeder weiteren Mail: Resend nimmt nur wenige je Sekunde an, je nach Angabe 2 bis 10. */
const PAUSE_MS = 500;

/** So lange wartet das Programm, wenn Resend gerade zu viele Anfragen auf einmal bekommt; dann versucht es die Mail noch einmal. */
const RATE_LIMIT_PAUSE_MS = 1500;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Danach beginnt keine neue Mail mehr: Supabase beendet das Programm nach 150 Sekunden. Der Rest folgt im nächsten Lauf. */
const MAX_RUNTIME_MS = 100_000;

// --- Wortlaut und Aufbau der Mails.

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
  /** Leer, wenn niemand ein Feld erledigt hat (Issue #186). */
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
  // Derselbe Wortlaut wie im Endstand der App (`finalLine` in src/lib/bingoRules.ts); ein Test vergleicht beide.
  const names = new Intl.ListFormat('de').format(winners);
  const withoutBingo = winners.length > 0 ? `Sieger nach Punkten: ${names}.` : 'niemand hat ein Feld erledigt.';
  const winner = byPoints ? `Kein Bingo – ${withoutBingo}` : `${names} hat gewonnen!`;
  return {
    subject: `‚${title}‘ ist vorbei`,
    sentence: `${winner} Fotos und Videos sind noch bis ${date} da. Sichere deine Lieblingsbilder vorher in der App:`,
  };
}

/**
 * Betreff und Inhalt einer Erinnerungsmail, als HTML und als reiner Text. Aussehen wie die Anmelde-Mail
 * (supabase/templates/anmelde-code.html): ohne Bilder, ohne eigene Schrift, mit den Vereinsfarben (#38).
 */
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

// --- Datenbank.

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

function setting(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Die Angabe ${name} fehlt.`);
  return value;
}

/** Der Zugang zur Datenbank, den Supabase dem Programm selbst mitgibt; je nach Projekt unter dem neuen oder alten Namen. */
function databaseKey(): string {
  const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}') as { default?: string };
  return keys.default ?? setting('SUPABASE_SERVICE_ROLE_KEY');
}

/** Ruft eine Funktion der Datenbank auf. */
async function callDatabase(name: string, values: Record<string, unknown>): Promise<Response> {
  const key = databaseKey();
  const request = fetch(`${setting('SUPABASE_URL')}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify(values),
    signal: AbortSignal.timeout(10_000),
  });
  const response = await request.catch(() => null);
  if (!response?.ok) throw new Error(`Die Datenbank hat ${name} nicht ausgeführt (${response?.status ?? 'keine Antwort'}).`);
  return response;
}

// --- Versand.

/** Warum eine Mail nicht hinausging; `status` fehlt, wenn keine Antwort kam. */
type Refusal = { status?: number; reason: string; tooFast?: boolean };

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
  const request = fetch(`${Deno.env.get('RESEND_API_URL') ?? 'https://api.resend.com'}/emails`, {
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
  // Den Text immer lesen, sonst bleibt die Verbindung offen.
  const answer = (await response.json().catch(() => null)) as { name?: unknown } | null;
  if (response.ok) return null;
  // Dieselbe Mail kam schon früher an, nur mit anderem Inhalt, etwa „Noch 7 Tage“ statt „Noch 6 Tage“.
  if (response.status === 409 && answer?.name === 'invalid_idempotent_request') return null;
  const tooFast = answer?.name === 'rate_limit_exceeded';
  return { status: response.status, tooFast, reason: `${response.status} ${typeof answer?.name === 'string' ? answer.name : ''}`.trim() };
}

/** Verschickt alles, was fällig ist; wirft, wenn etwas davon nicht hinausging. Liefert die Anzahl. */
async function sendAll(): Promise<number> {
  const apiKey = setting('RESEND_API_KEY');
  const began = Date.now();
  const rows = (await (await callDatabase('due_reminders', { daily_limit: DAILY_LIMIT })).json()) as Row[];
  const refusals = new Set<string>();
  let sent = 0;
  let silent = 0;
  for (const [index, row] of rows.entries()) {
    if (index > 0) await pause(PAUSE_MS);
    if (Date.now() - began > MAX_RUNTIME_MS) {
      refusals.add('Zeit abgelaufen');
      break;
    }
    let refusal = await send(row, apiKey);
    if (refusal?.tooFast) {
      await pause(RATE_LIMIT_PAUSE_MS);
      refusal = await send(row, apiKey);
    }
    if (refusal) {
      refusals.add(refusal.reason);
      silent = refusal.status === undefined ? silent + 1 : 0;
      if (silent === MAX_SILENT || (refusal.status !== undefined && HOPELESS.includes(refusal.status))) break;
      continue;
    }
    silent = 0;
    sent += 1;
    // Gleich nach jeder Mail, damit ein Abbruch keine zweite auslöst.
    await callDatabase('mark_reminder_sent', { game: row.game_id, player: row.user_id, reminder: row.kind });
  }
  if (refusals.size > 0) throw new Error(`${sent} von ${rows.length} Mails verschickt. Antwort von Resend: ${[...refusals].join(', ')}`);
  return sent;
}

/**
 * Ob die Anfrage das eigene Geheimnis mitbringt. Verglichen werden Prüfsummen, damit die Dauer des Vergleichs nichts
 * verrät. Ohne eingerichtetes Geheimnis kommt niemand hinein.
 */
async function mayStart(request: Request): Promise<boolean> {
  const expected = Deno.env.get('REMINDER_SECRET');
  if (!expected) return false;
  const digest = async (text: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  const [given, wanted] = await Promise.all([digest(request.headers.get('x-start-secret') ?? ''), digest(expected)]);
  return given.every((byte, index) => byte === wanted[index]);
}

/** Ein Lauf; das Ergebnis (nur gelungen oder nicht) merkt sich die Datenbank, damit GitHub nachsehen kann. */
async function run(): Promise<Response> {
  let message: string;
  let ok = false;
  try {
    message = `${await sendAll()} Mails verschickt.`;
    ok = true;
  } catch (error) {
    message = `Nicht alles verschickt: ${error instanceof Error ? error.message : 'unbekannter Fehler'}`;
  }
  console.log(message);
  try {
    await callDatabase('record_run', { job_name: 'reminders', succeeded: ok });
  } catch {
    // Dann fehlt das Ergebnis, und die Prüfung auf GitHub wird deshalb rot.
    ok = false;
    console.log('Das Ergebnis ließ sich nicht festhalten.');
  }
  return Response.json({ message }, { status: ok ? 200 : 500 });
}

Deno.serve(async (request) => ((await mayStart(request)) ? run() : new Response(null, { status: 401 })));
