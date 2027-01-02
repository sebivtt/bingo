// Wer in der Datenbank überhaupt etwas darf: alle Rechte an Tabellen und alle Funktionen, die jemand über die
// Schnittstelle ausführen darf (Issues #61 und #88). Welche Zeilen jemand sieht, regeln die Zugriffsregeln; die prüfen die
// Tests je Tabelle. Die Listen stehen absichtlich ausgeschrieben da: Eine neue Tabelle oder eine neue Funktion, die jemand
// ausführen darf, macht den Test rot, bis das entschieden ist. Rein interne Funktionen stehen nicht darin.
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { localSupabase } from '../support/local-supabase';

const client = new pg.Client({ connectionString: localSupabase().DB_URL });

/** Alle Zeilen der Abfrage als Texte aus ihrer einzigen Spalte `line`. */
async function lines(sql: string): Promise<string[]> {
  return (await client.query<{ line: string }>(sql)).rows.map((row) => row.line);
}

beforeAll(async () => {
  await client.connect();
});

afterAll(async () => {
  await client.end();
});

/**
 * Je Tabelle und Sicht in `public` eine Zeile „Tabelle: wer RECHTE“, ohne die Verwaltung (`postgres`, `service_role`).
 * Direkt aus `pg_class`: In `information_schema` fehlt `MAINTAIN` (Issue #61). „alle“ heißt auch ohne Anmeldung.
 */
const TABLE_RIGHTS = `
  select c.relname || ': ' || coalesce(
    (select string_agg(who || ' ' || rights, '; ' order by who) from (
      select coalesce(r.rolname, 'alle') as who, string_agg(a.privilege_type, ',' order by a.privilege_type) as rights
      from aclexplode(c.relacl) a left join pg_roles r on r.oid = a.grantee
      where a.grantee <> c.relowner and r.rolname is distinct from 'service_role'
      group by r.rolname) granted), 'niemand') as line
  from pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
  order by c.relname`;

/** Rechte nur an einzelnen Spalten, je Tabelle, Person und Recht eine Zeile; auch sie stehen nicht in `pg_class`. */
const COLUMN_RIGHTS = `
  select c.relname || ': ' || coalesce(r.rolname, 'alle') || ' ' || x.privilege_type || ' '
    || string_agg(a.attname, ',' order by a.attname) as line
  from pg_attribute a join pg_class c on c.oid = a.attrelid
  cross join lateral aclexplode(a.attacl) x left join pg_roles r on r.oid = x.grantee
  where c.relnamespace = 'public'::regnamespace and not a.attisdropped
    and x.grantee <> c.relowner and r.rolname is distinct from 'service_role'
  group by c.relname, r.rolname, x.privilege_type
  order by 1`;

describe('Rechte an Tabellen', () => {
  it('jede Tabelle hat genau die vergebenen Rechte; ohne Anmeldung hat niemand welche', async () => {
    expect(await lines(TABLE_RIGHTS)).toEqual([
      'announced_bingos: niemand',
      'board_cells: authenticated SELECT',
      'confirmation_requests: niemand',
      'evidence: authenticated SELECT',
      'game_invites: authenticated SELECT',
      'games: authenticated DELETE,SELECT',
      'invite_attempts: niemand',
      'job_runs: niemand',
      'last_visits: niemand',
      'notification_settings: authenticated INSERT,SELECT,UPDATE',
      'notifications: niemand',
      'players: authenticated SELECT',
      'profiles: authenticated INSERT,SELECT,UPDATE',
      'push_devices: niemand',
      'reminder_mails: niemand',
      'removed_players: authenticated SELECT',
      'tasks: authenticated DELETE,SELECT',
    ]);
  });

  it('nur an Spielen und Aufgaben gibt es Rechte an einzelnen Spalten', async () => {
    const settings = 'default_proof_types,ends_on,free_cell';
    expect(await lines(COLUMN_RIGHTS)).toEqual([
      `games: authenticated INSERT ${settings},id,shuffle_per_player,size,tasks_visible_before_start,title`,
      `games: authenticated UPDATE ${settings},shuffle_per_player,size,tasks_visible_before_start,title`,
      'tasks: authenticated INSERT column_index,game_id,id,keyword,proof_types,row_index,text',
      'tasks: authenticated UPDATE column_index,keyword,proof_types,row_index,text',
    ]);
  });

  it('der Test bemerkt auch das Recht MAINTAIN und Rechte für alle', async () => {
    await client.query('begin');
    try {
      await client.query('create table public.rights_probe (id int)');
      await client.query('revoke all on public.rights_probe from anon, authenticated');
      expect(await lines(TABLE_RIGHTS)).toContain('rights_probe: niemand');
      await client.query('grant maintain on public.rights_probe to authenticated');
      await client.query('grant select on public.rights_probe to public');
      expect(await lines(TABLE_RIGHTS)).toContain('rights_probe: alle SELECT; authenticated MAINTAIN');
    } finally {
      await client.query('rollback');
    }
  });
});

/** Namen der Funktionen in `public`, für die `condition` gilt. */
const functions = (condition: string) =>
  lines(`select p.proname as line from pg_proc p where p.pronamespace = 'public'::regnamespace and ${condition} order by p.proname`);
const mayRun = (role: string) => `has_function_privilege('${role}', p.oid, 'execute')`;

describe('Datenbank-Funktionen', () => {
  it('jede legt ihren Suchpfad leer fest, damit niemand ihr eine andere Tabelle unterschiebt', async () => {
    expect(await functions(`not coalesce(p.proconfig, '{}') @> array['search_path=""']`)).toEqual([]);
  });

  it('ohne Anmeldung lassen sich nur die benannten Ausnahmen ausführen', async () => {
    expect(await functions(mayRun('anon'))).toEqual([
      // Ausnahmen (Klärung in #88): Auslöser und die Prüfung der Nachweise; direkt aufgerufen bewirken sie nichts. Dazu
      // gehören nicht `last_run` und `may_delete_expired`, die zwei Abläufe auf GitHub ohne Anmeldung brauchen.
      'add_creator_as_player',
      'add_game_invite',
      'check_game_change',
      'check_task_change',
      'last_run',
      'may_delete_expired',
      'park_tasks_off_board',
      'proof_types_valid',
    ]);
  });

  it('Angemeldete führen genau die Funktionen aus, die die App und die Zugriffsregeln brauchen', async () => {
    expect(await functions(`${mayRun('authenticated')} and not ${mayRun('anon')}`)).toEqual([
      'add_photo',
      'add_video',
      'answer_request',
      'berlin_today',
      'board_confirmations',
      'check_cell',
      'check_request',
      'copy_game',
      'end_game',
      'evidence_bucket',
      'evidence_deadlines',
      'evidence_leftovers',
      'game_feed',
      'game_has_ended',
      'game_winners',
      'invite_preview',
      'is_player',
      'join_game',
      'leaderboard',
      'leave_game',
      'list_players',
      'mark_visit',
      'may_delete_evidence',
      'may_see_evidence',
      'may_upload_evidence',
      'my_notifications',
      'new_bingos',
      'open_requests',
      'readmit_player',
      'register_device',
      'remove_photo',
      'remove_player',
      'renew_invite',
      'request_confirmation',
      'sees_name_of',
      'start_game',
      'swap_cells',
      'uncheck_cell',
      'was_removed',
      'withdraw_request',
    ]);
  });

  it('der Verwaltungszugang führt darüber hinaus nur die Funktionen der Abläufe im Betrieb aus', async () => {
    expect(await functions(`${mayRun('service_role')} and not ${mayRun('authenticated')}`)).toEqual([
      'create_backup',
      'due_reminders',
      'forget_device',
      'mark_reminder_sent',
      'record_run',
      'take_notifications',
    ]);
  });
});
