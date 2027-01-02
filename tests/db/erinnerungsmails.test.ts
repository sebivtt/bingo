// Wer nach dem Spielende wann welche Erinnerungsmail bekommt (Issue #115, Szenarien S65, S66, V52, G47, G48, G50, G51).
// Läuft gegen die lokale Supabase (`npm run db:start`) und startet das echte Programm (supabase/functions/send-reminders), das
// die Mails hier an ein nachgestelltes Resend gibt. Tom (Ersteller), Anna, Ben und alle Adressen sind erfunden. 3×3 ohne eigene
// Anordnung: „Aufgabe 1“ bis „Aufgabe 3“ sind die erste Zeile.
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addPlayer,
  addTasks,
  adminClient,
  anonymousClient,
  berlinDate,
  createAccount,
  createGameFor,
  endGame,
  fullBoard,
  localSupabase,
  signedInClient,
  uniqueEmail,
} from '../support/local-supabase';
import { sendReminders, type SentMail } from '../support/reminders';
import { runSql } from '../support/sign-in';

type Name = 'Tom' | 'Anna' | 'Ben';
type Person = { client: SupabaseClient; id: string; email: string };

vi.setConfig({ testTimeout: 60_000, hookTimeout: 30_000 });

const NAMES = ['Tom', 'Anna', 'Ben'] as const;
let people: Record<Name, Person>;
const db = new pg.Client({ connectionString: localSupabase().DB_URL });

beforeAll(async () => {
  await db.connect();
  const entries = await Promise.all(
    NAMES.map(async (name) => {
      const email = uniqueEmail(name.toLowerCase());
      const id = await createAccount(email, name);
      return [name, { client: await signedInClient(email), id, email }] as const;
    }),
  );
  people = Object.fromEntries(entries) as Record<Name, Person>;
});
afterAll(() => db.end());

// Was andere Tests und frühere Läufe hinterlassen haben, gilt als vorgestern erledigt; sonst zählte es zur Tagesgrenze.
beforeEach(async () => {
  await db.query(`insert into public.reminder_mails (game_id, user_id, kind)
    select game_id, user_id, kind from public.due_reminders(1000000) on conflict do nothing`);
  await db.query("update public.reminder_mails set sent_at = now() - interval '2 days'");
});

/** Trägt als Verwaltung Haken und auf Wunsch ein Foto ein (nur den Eintrag, ohne Datei). */
async function checked(gameId: string, name: Name, cells: number[], photo = false) {
  for (const cell of cells) {
    const own = [gameId, people[name].id, `Aufgabe ${cell}`];
    await runSql(
      `update public.board_cells b set checked_at = g.started_at + interval '1 hour', arrived_at = g.started_at + interval '1 hour'
       from public.tasks t, public.games g where t.id = b.task_id and g.id = b.game_id and b.game_id = $1 and b.user_id = $2 and t.text = $3`,
      own,
      { skipTriggers: true },
    );
    if (!photo) continue;
    await runSql(
      `insert into public.evidence (game_id, user_id, task_id, path)
       select t.game_id, $2::uuid, t.id, t.game_id || '/' || $2::text || '/' || t.id || '/' || $4::text || '.jpg' from public.tasks t where t.game_id = $1 and t.text = $3`,
      [...own, randomUUID()],
      { skipTriggers: true },
    );
  }
}

type EndOptions = { bingo?: boolean; photo?: boolean; beforeEnd?: (gameId: string) => Promise<void> };

/** Beendetes Spiel, das vor `daysAgo` Tagen am Enddatum zu Ende ging; Anna hat ein Foto und, mit `bingo`, die erste Zeile. */
async function endedGame(daysAgo: number, { bingo = true, photo = true, beforeEnd }: EndOptions = {}) {
  const title = `Urlaub ${randomUUID().slice(0, 8)}`;
  const gameId = await createGameFor(people.Tom.id, { size: 3, shuffle_per_player: false, title });
  await addTasks(gameId, fullBoard(3).map((task) => ({ ...task, proof_types: ['photo'] })));
  for (const name of ['Anna', 'Ben'] as const) await addPlayer(gameId, people[name].id);
  const started = new Date(Date.now() - (daysAgo + 5) * 86_400_000).toISOString();
  const { error } = await adminClient().from('games').update({ started_at: started }).eq('id', gameId);
  if (error) throw error;
  await checked(gameId, 'Anna', [1], photo);
  if (bingo) await checked(gameId, 'Anna', [2, 3]);
  await beforeEnd?.(gameId);
  await endGame(gameId, daysAgo);
  return { gameId, title };
}

const about = (mails: SentMail[], title: string) => mails.filter((mail) => mail.subject.includes(`‚${title}‘`));
const recipients = (mails: SentMail[]) => mails.map((mail) => mail.to.join()).sort();
const emails = (...names: Name[]) => names.map((name) => people[name].email).sort();
const germanDate = (days: number) => berlinDate(days).split('-').reverse().join('.');

describe('erlaubt', () => {
  it('S65, G51 nach der Nachfrist bekommen alle Mitspieler Mail 1, jeder eine eigene und nur einmal', async () => {
    const lastDay = germanDate(28);
    const { title, gameId } = await endedGame(2);
    const first = await sendReminders();
    expect(first.status).toBe(200);
    const mails = about(first.mails, title);
    expect(recipients(mails)).toEqual(emails('Tom', 'Anna', 'Ben'));
    for (const mail of mails) {
      expect(mail.from).toBe('Bingo <bingo@scpisteundprosecco.de>');
      expect(mail.subject).toBe(`‚${title}‘ ist vorbei`);
      expect(mail.text).toContain(`Anna hat gewonnen! Fotos und Videos sind noch bis ${lastDay} da.`);
      expect(mail.text).toContain(`/spiel/${gameId}`);
      // Niemand erfährt die Adresse der anderen.
      expect(mail.html + mail.text + mail.subject).not.toContain('@');
    }
    expect(new Set(mails.map((mail) => mail.key)).size).toBe(3);
    expect(about((await sendReminders()).mails, title)).toEqual([]);
  });

  it('S66 sieben Tage vor dem Löschen kommt Mail 2, auch wenn Mail 1 schon da war, und nur einmal', async () => {
    const { title, gameId } = await endedGame(22);
    expect(about((await sendReminders()).mails, title).map((mail) => mail.subject)).toEqual(Array(3).fill(`‚${title}‘ ist vorbei`));
    const deletedOn = germanDate(7);
    await endGame(gameId, 23);
    const mails = about((await sendReminders()).mails, title);
    expect(recipients(mails)).toEqual(emails('Tom', 'Anna', 'Ben'));
    for (const mail of mails) {
      expect(mail.subject).toBe(`Noch 7 Tage: Fotos aus ‚${title}‘`);
      expect(mail.text).toContain(`Am ${deletedOn} werden alle Fotos und Videos aus ‚${title}‘ gelöscht.`);
    }
    expect(about((await sendReminders()).mails, title)).toEqual([]);
  });

  it('S65 von Hand beendet gilt dieselbe Frist; am Tag nach dem Ende kommt Mail 1 erst ab 12:00 Uhr', async () => {
    const [byHand, yesterday, today] = [await endedGame(2), await endedGame(1), await endedGame(2)];
    const endByHand = (gameId: string, day: string) =>
      runSql("update public.games set ends_on = null, ended_at = ($2 || ' 00:01')::timestamp at time zone 'Europe/Berlin' where id = $1", [gameId, day], { skipTriggers: true });
    const lastDay = germanDate(28);
    await endByHand(byHand.gameId, berlinDate(-2));
    await endByHand(today.gameId, berlinDate());
    const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit' }).format(new Date()));
    const { mails } = await sendReminders();
    expect(about(mails, byHand.title)[0]?.text).toContain(`noch bis ${lastDay} da`);
    expect(about(mails, yesterday.title)).toHaveLength(hour >= 12 ? 3 : 0);
    expect(about(mails, today.title)).toEqual([]);
  });
});

describe('verboten', () => {
  it('V52 Entfernte und Ausgetretene bekommen keine Mails', async () => {
    const { Tom, Ben } = people;
    const removed = await endedGame(2, {
      beforeEnd: async (game) => expect((await Tom.client.rpc('remove_player', { game, player: Ben.id })).error).toBeNull(),
    });
    const left = await endedGame(23, {
      beforeEnd: async (game) => expect((await Ben.client.rpc('leave_game', { game })).error).toBeNull(),
    });
    const { mails } = await sendReminders();
    expect(recipients(about(mails, removed.title))).toEqual(emails('Tom', 'Anna'));
    expect(recipients(about(mails, left.title))).toEqual(emails('Tom', 'Anna'));
  });

  it('niemand kommt über die Schnittstelle an die Liste der Adressen oder an das Verzeichnis der Mails', async () => {
    const { gameId } = await endedGame(2);
    const mark = { game: gameId, player: people.Tom.id, reminder: 'ended' };
    for (const client of [anonymousClient(), people.Tom.client]) {
      expect((await client.rpc('due_reminders', { daily_limit: 60 })).error?.code).toBe('42501');
      expect((await client.rpc('mark_reminder_sent', mark)).error?.code).toBe('42501');
      expect((await client.rpc('game_standings', { game: gameId })).error?.code).toBe('42501');
      expect((await client.from('reminder_mails').select('*')).error?.code).toBe('42501');
      expect((await client.from('reminder_mails').insert({ game_id: gameId, user_id: people.Tom.id, kind: 'ended' })).error?.code).toBe('42501');
      expect((await client.from('reminder_mails').delete().eq('game_id', gameId)).error?.code).toBe('42501');
    }
  });

  it('ohne das eigene Geheimnis startet niemand das Programm, auch nicht mit einem Schlüssel der App', async () => {
    await endedGame(2);
    for (const secret of [null, '', 'falsch', localSupabase().PUBLISHABLE_KEY, localSupabase().SECRET_KEY]) {
      const run = await sendReminders({ secret });
      expect(run.status).toBe(401);
      expect(run.mails).toEqual([]);
    }
    // Ist gar keins eingerichtet, kommt auch niemand mit einem leeren hinein.
    expect((await sendReminders({ secret: '', env: { REMINDER_SECRET: '' } })).status).toBe(401);
  });

  it('das Protokoll nennt weder Adressen noch Titel, Namen oder Kennungen, auch nicht bei einem Fehler', async () => {
    const { title, gameId } = await endedGame(2);
    const runs = [
      await sendReminders({ answer: (mail) => (mail.to[0] === people.Ben.email ? { status: 422, name: 'validation_error' } : null) }),
      await sendReminders(),
    ];
    expect(runs.map((run) => run.status)).toEqual([500, 200]);
    expect(runs[0]!.output).toContain('validation_error');
    for (const { output } of runs) {
      for (const secret of ['@', title, gameId, people.Ben.id, 'Anna', 'erfundener-schluessel']) expect(output).not.toContain(secret);
    }
  });
});

describe('Grenzfälle', () => {
  it('G47 ohne Fotos und Videos gibt es keine Mail, auch wenn das einzige gelöscht ist', async () => {
    const [never, gone] = [await endedGame(2, { photo: false }), await endedGame(23)];
    await runSql('update public.evidence set path = null where game_id = $1', [gone.gameId], { skipTriggers: true });
    const { mails } = await sendReminders();
    expect([...about(mails, never.title), ...about(mails, gone.title)]).toEqual([]);
  });

  it('G48 ein Spiel ohne Enddatum, das nie beendet wird, löst keine Mails aus', async () => {
    const { title, gameId } = await endedGame(2);
    await runSql("update public.games set ends_on = null, started_at = now() - interval '400 days' where id = $1", [gameId], { skipTriggers: true });
    expect(about((await sendReminders()).mails, title)).toEqual([]);
  });

  it('G50 ohne Bingo nennt Mail 1 den Sieger nach Punkten', async () => {
    const { title } = await endedGame(2, { bingo: false });
    const mails = about((await sendReminders()).mails, title);
    expect(mails).toHaveLength(3);
    for (const mail of mails) expect(mail.text).toContain('Kein Bingo – Sieger nach Punkten: Anna. Fotos und Videos');
  });

  it('S188 ist am Ende kein Feld erledigt, obwohl es noch ein Foto gibt, nennt Mail 1 keinen Sieger und kommt trotzdem', async () => {
    const { title, gameId } = await endedGame(2, { bingo: false });
    await runSql('update public.board_cells set checked_at = null, arrived_at = null where game_id = $1', [gameId], { skipTriggers: true });
    const mails = about((await sendReminders()).mails, title);
    expect(recipients(mails)).toEqual(emails('Tom', 'Anna', 'Ben'));
    for (const mail of mails) {
      expect(mail.text).toContain('Kein Bingo – niemand hat ein Feld erledigt. Fotos und Videos');
      expect(mail.text).not.toContain('Sieger');
    }
  });

  it('am letzten Tag und danach kommt keine Mail mehr; nach einem Ausfall nur noch Mail 2 mit den richtigen Tagen', async () => {
    const [late, lastDay, over] = [await endedGame(27), await endedGame(30), await endedGame(31)];
    const { mails } = await sendReminders();
    expect(about(mails, late.title).map((mail) => mail.subject)).toEqual(Array(3).fill(`Noch 3 Tage: Fotos aus ‚${late.title}‘`));
    expect([...about(mails, lastDay.title), ...about(mails, over.title)]).toEqual([]);
  });
});

describe('Ausfälle', () => {
  it('scheitert eine Mail, kommen die anderen an; der nächste Lauf holt nur die fehlende nach, mit demselben Kennzeichen', async () => {
    const { title } = await endedGame(2);
    const failed = await sendReminders({ answer: (mail) => (mail.to[0] === people.Anna.email ? { status: 500, name: 'internal_server_error' } : null) });
    expect(failed.status).toBe(500);
    expect(recipients(about(failed.mails, title))).toEqual(emails('Tom', 'Anna', 'Ben'));
    const retry = await sendReminders();
    expect(retry.status).toBe(200);
    expect(recipients(about(retry.mails, title))).toEqual(emails('Anna'));
    const keyOf = (mails: SentMail[]) => about(mails, title).find((mail) => mail.to[0] === people.Anna.email)?.key;
    expect(keyOf(retry.mails)).toBe(keyOf(failed.mails));
  });

  it('reißt bei einer Mail die Verbindung ab, kommen die anderen trotzdem an (Prüfung, Befund 3)', async () => {
    const { title } = await endedGame(2);
    const failed = await sendReminders({ answer: (mail) => (mail.to[0] === people.Anna.email ? 'getrennt' : null) });
    expect(failed.status).toBe(500);
    expect(recipients(about((await sendReminders()).mails, title))).toEqual(emails('Anna'));
  });

  it('ist Resend gar nicht zu erreichen, hört das Programm nach drei Versuchen auf (Prüfung, Befund 3)', async () => {
    await endedGame(2);
    await endedGame(2);
    const run = await sendReminders({ answer: () => 'getrennt' });
    expect(run.status).toBe(500);
    expect(run.mails).toHaveLength(3);
  });

  it('hat der Gewinner keinen Anzeigenamen, bekommen trotzdem alle ihre Mail, auch die anderer Spiele (Prüfung, Befund 1)', async () => {
    const nameless = await createAccount(uniqueEmail('namenlos'));
    const [first, second] = [await endedGame(3, { bingo: false }), await endedGame(2)];
    // So entsteht es nur an der App vorbei: Sie fragt immer nach dem Namen.
    await db.query('delete from public.players where game_id = $1 and user_id = any($2)', [first.gameId, [people.Anna.id]]);
    await runSql('insert into public.players (game_id, user_id) values ($1, $2)', [first.gameId, nameless], { skipTriggers: true });
    await runSql(
      `insert into public.board_cells (game_id, user_id, task_id, row_index, column_index, checked_at, arrived_at)
       select game_id, $2, task_id, row_index, column_index, now() - interval '4 days', now() - interval '4 days'
       from public.board_cells where game_id = $1 and user_id = $3`,
      [first.gameId, nameless, people.Tom.id],
      { skipTriggers: true },
    );
    const task = await db.query<{ id: string }>('select id from public.tasks where game_id = $1 limit 1', [first.gameId]);
    await runSql('insert into public.evidence (game_id, user_id, task_id, path) values ($1, $2, $3, $4)', [
      first.gameId, nameless, task.rows[0]!.id, `${first.gameId}/${nameless}/${task.rows[0]!.id}/${randomUUID()}.jpg`,
    ], { skipTriggers: true });
    const { status, mails } = await sendReminders();
    expect(status).toBe(200);
    expect(about(mails, first.title)).toHaveLength(3);
    expect(about(mails, first.title)[0]?.text).toContain('– hat gewonnen!');
    expect(about(mails, second.title)).toHaveLength(3);
  });

  it('kennt Resend die Mail schon mit anderem Inhalt, kam sie an; sie gilt als verschickt (Prüfung, Befund 5)', async () => {
    const { title } = await endedGame(24);
    const run = await sendReminders({ answer: () => ({ status: 409, name: 'invalid_idempotent_request' }) });
    expect(run.status).toBe(200);
    expect(about(run.mails, title)).toHaveLength(3);
    expect(about((await sendReminders()).mails, title)).toEqual([]);
    // „Läuft noch“ heißt dagegen nicht, dass sie ankommt.
    await endedGame(24);
    expect((await sendReminders({ answer: () => ({ status: 409, name: 'concurrent_idempotent_requests' }) })).status).toBe(500);
  });

  it('zwischen zwei Mails liegt eine halbe Sekunde, sonst weist Resend sie wegen zu vieler auf einmal ab', async () => {
    await endedGame(2);
    const { mails } = await sendReminders();
    expect(mails.length).toBeGreaterThanOrEqual(3);
    for (const [index, mail] of mails.slice(1).entries()) expect(mail.at - mails[index]!.at).toBeGreaterThanOrEqual(480);
  });

  it('nimmt Resend gerade zu viele auf einmal nicht an, kommt die Mail nach kurzem Warten im selben Lauf (zweite Prüfung, Befund 3)', async () => {
    const { title } = await endedGame(2);
    let refused = false;
    const run = await sendReminders({
      answer: (mail) => {
        if (refused || mail.to[0] !== people.Anna.email) return null;
        refused = true;
        return { status: 429, name: 'rate_limit_exceeded' };
      },
    });
    expect(run.status).toBe(200);
    expect(recipients(about(run.mails, title))).toEqual([...emails('Tom', 'Anna', 'Ben'), people.Anna.email].sort());
    expect(about((await sendReminders()).mails, title)).toEqual([]);
  });

  it('ist die Tagesmenge bei Resend erreicht oder der Schlüssel falsch, hört das Programm sofort auf und endet rot', async () => {
    await endedGame(2);
    for (const refusal of [{ status: 429, name: 'daily_quota_exceeded' }, { status: 403, name: 'invalid_api_key' }]) {
      const run = await sendReminders({ answer: () => refusal });
      expect(run.status).toBe(500);
      expect(run.mails).toHaveLength(1);
      expect(run.output).toContain(refusal.name);
    }
  });

  it('ohne Schlüssel, ohne Datenbank oder ohne Resend scheitert der Lauf, ohne ein Geheimnis zu zeigen', async () => {
    const { title } = await endedGame(2);
    const outages: Record<string, string>[] = [
      { RESEND_API_KEY: '' },
      { SUPABASE_URL: 'http://127.0.0.1:9' },
      { SUPABASE_SECRET_KEYS: '{}' },
      { RESEND_API_URL: 'http://127.0.0.1:9' },
    ];
    for (const env of outages) {
      const run = await sendReminders({ env });
      expect(run.status).toBe(500);
      expect(run.mails).toEqual([]);
      expect(run.output).not.toMatch(/erfundene|sb_secret|@/);
    }
    // Nichts davon gilt als verschickt.
    expect(about((await sendReminders()).mails, title)).toHaveLength(3);
  });

  it('am Tag gehen höchstens so viele Erinnerungen hinaus, dass für Anmelde-Mails genug übrig bleibt', async () => {
    await endedGame(2);
    const due = async (limit: number) => (await db.query('select * from public.due_reminders($1)', [limit])).rowCount;
    expect(await due(2)).toBe(2);
    const { rows } = await db.query<{ game_id: string; user_id: string; kind: string }>('select * from public.due_reminders(1)');
    await db.query('select public.mark_reminder_sent($1, $2, $3)', [rows[0]!.game_id, rows[0]!.user_id, rows[0]!.kind]);
    expect(await due(2)).toBe(1);
    expect(await due(1)).toBe(0);
  });
});

describe('GitHub sieht nach, ob die Erinnerungen laufen', () => {
  const lastRun = async () => (await anonymousClient().rpc('last_run', { job_name: 'reminders' })).data as { ran_at: string; ok: boolean }[];
  /** Führt die Prüfung aus wie auf GitHub, nur gegen die lokale Supabase. */
  function check(env: Record<string, string> = {}) {
    const { API_URL, PUBLISHABLE_KEY } = localSupabase();
    const result = spawnSync(process.execPath, ['scripts/check-reminders.ts'], {
      encoding: 'utf8',
      env: { ...process.env, VITE_SUPABASE_URL: API_URL, VITE_SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE_KEY, ...env },
    });
    return { exitCode: result.status, output: result.stdout + result.stderr };
  }

  it('erfährt nur Zeitpunkt und Ergebnis: grün nach einem guten Lauf, rot nach einem gescheiterten', async () => {
    await endedGame(2);
    await sendReminders({ answer: () => ({ status: 500, name: 'internal_server_error' }) });
    expect((await lastRun()).map((run) => Object.keys(run).sort())).toEqual([['ok', 'ran_at']]);
    expect((await lastRun())[0]!.ok).toBe(false);
    expect(check()).toMatchObject({ exitCode: 1, output: expect.stringContaining('::error::') as string });
    await sendReminders();
    expect((await lastRun())[0]!.ok).toBe(true);
    expect(check().exitCode).toBe(0);
  });

  it('rot, wenn heute Mittag kein Lauf war, noch nie einer war oder die Datenbank nicht antwortet', async () => {
    await sendReminders();
    // Der letzte Lauf von gestern liegt bei der Prüfung 25,5 Stunden zurück, der von heute höchstens ein paar.
    await db.query("update public.job_runs set ran_at = now() - interval '25 hours 10 minutes' where job = 'reminders'");
    expect(check().exitCode).toBe(1);
    await db.query("delete from public.job_runs where job = 'reminders'");
    expect(check().exitCode).toBe(1);
    expect(check({ VITE_SUPABASE_URL: 'http://127.0.0.1:9' }).exitCode).toBe(1);
    await sendReminders();
    expect(check().exitCode).toBe(0);
  });

  it('ein Fremder ohne Geheimnis ändert das Ergebnis nicht', async () => {
    await sendReminders();
    const before = await lastRun();
    await sendReminders({ secret: 'falsch' });
    expect(await lastRun()).toEqual(before);
  });
});
