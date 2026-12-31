-- Sicherung der Spielstände (Issue #23, NFA-03): alles, was zum Wiederherstellen nötig ist, für das Programm
-- supabase/functions/create-backup. Zurückgespielt wird mit scripts/restore-backup.ts. Warum so:
-- docs/entscheidungen.md, 2026-12-31 „Sicherung der Spielstände (#23)“.

-- Eine einzige Abfrage, damit alles denselben Augenblick zeigt, auch wenn gerade jemand abhakt (G4). Deshalb `stable`, und
-- deshalb keine zweite Abfrage daneben.
--   accounts  je Konto nur, was zum Wiederherstellen nötig ist (V5): nie IP-Adresse, Browser, Anmeldungen oder Codes
--   tables    in dieser Reihenfolge werden sie zurückgespielt: Worauf eine Tabelle verweist, steht vor ihr. `json` statt
--             `jsonb`, weil nur `json` die Reihenfolge behält
-- Eine neue Tabelle gehört hierher oder mit Grund auf die Liste der Ausnahmen in tests/db/sicherung.test.ts (G5).
create function public.create_backup(project text) returns json
  language sql stable security definer set search_path = '' as $$
    select json_build_object(
      'format', 1,
      'project', project,
      'created_at', now(),
      'migration', (select max(m.version) from supabase_migrations.schema_migrations m),
      'accounts', (select coalesce(json_agg(json_build_object(
        'id', u.id, 'email', u.email, 'confirmed', u.email_confirmed_at is not null)), '[]') from auth.users u),
      'tables', json_build_object(
        'profiles', (select coalesce(json_agg(t), '[]') from public.profiles t),
        'games', (select coalesce(json_agg(t), '[]') from public.games t),
        'game_invites', (select coalesce(json_agg(t), '[]') from public.game_invites t),
        'removed_players', (select coalesce(json_agg(t), '[]') from public.removed_players t),
        'players', (select coalesce(json_agg(t), '[]') from public.players t),
        'tasks', (select coalesce(json_agg(t), '[]') from public.tasks t),
        'board_cells', (select coalesce(json_agg(t), '[]') from public.board_cells t),
        'confirmation_requests', (select coalesce(json_agg(t), '[]') from public.confirmation_requests t),
        'evidence', (select coalesce(json_agg(t), '[]') from public.evidence t),
        'reminder_mails', (select coalesce(json_agg(t), '[]') from public.reminder_mails t)
      )
    )
  $$;

-- Nur das Programm bei Supabase, mit dem Zugang, den es von Supabase bekommt. Über die App niemand (V1).
revoke all on function public.create_backup(text) from public, anon, authenticated, service_role;
grant execute on function public.create_backup(text) to service_role;

-- Ob die letzte Sicherung gelang, merkt sich dieselbe Tabelle wie bei den Erinnerungsmails.
alter table public.job_runs drop constraint job_runs_job_check, add constraint job_runs_job_check check (job in ('reminders', 'backup'));
