-- Erinnerungsmails bei Supabase statt auf GitHub verschicken (Issue #115): Die Datenbank startet jeden Mittag das Programm
-- supabase/functions/send-reminders. So kommen Mail-Adressen, Titel und Namen nie zu GitHub. Ergänzt
-- 20261231020000_reminder_mails.sql. Warum so: docs/entscheidungen.md, 2026-12-31 „Erinnerungsmails (#115)“.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Das Programm arbeitet mit dem Zugang, den Supabase ihm selbst gibt (service_role). Der darf nur diese Funktionen
-- aufrufen; an die Tabelle und die Rechenschritte dahinter kommt er weiterhin nicht. Sonst darf es niemand.
alter function public.due_reminders(int) security definer;
alter function public.mark_reminder_sent(uuid, uuid, text) security definer;
grant execute on function public.due_reminders(int), public.mark_reminder_sent(uuid, uuid, text) to service_role;

-- Wann ein Programm bei Supabase zuletzt lief und ob es gelang. Je Programm eine Zeile, ohne Personendaten.
create table public.job_runs (
  job text primary key check (job in ('reminders')),
  ran_at timestamptz not null,
  ok boolean not null
);
alter table public.job_runs enable row level security;
revoke all on public.job_runs from public, anon, authenticated, service_role;

create function public.record_run(job_name text, succeeded boolean) returns void
  language sql volatile security definer set search_path = '' as $$
    insert into public.job_runs (job, ran_at, ok) values (job_name, now(), succeeded)
    on conflict (job) do update set ran_at = excluded.ran_at, ok = excluded.ok
  $$;

-- Für die Prüfung auf GitHub (.github/workflows/erinnerungen.yml), ohne Anmeldung: nur Zeitpunkt und Ergebnis.
create function public.last_run(job_name text) returns table (ran_at timestamptz, ok boolean)
  language sql stable security definer set search_path = '' as $$
    select r.ran_at, r.ok from public.job_runs r where r.job = job_name
  $$;

-- Startet das Programm, in Frankfurt (x-region). Adresse und Geheimnis hinterlegt Sebastian verschlüsselt im Vault, nur in
-- der echten Datenbank (docs/betrieb.md, Schritt E); fehlt eins davon, wie in der Testdatenbank, passiert nichts. In der
-- Anfrage steht außer dem Geheimnis nichts; es kann nur dieses eine Programm starten.
create function public.start_reminders() returns void
  language plpgsql volatile set search_path = '' as $$
  declare
    target text := (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'reminders_url');
    secret text := (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'reminders_secret');
  begin
    if target is null or secret is null then
      return;
    end if;
    perform net.http_post(
      url := target,
      body := '{}'::jsonb,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-start-secret', secret, 'x-region', 'eu-central-1'),
      timeout_milliseconds := 150000
    );
  end
  $$;

revoke all on function public.record_run(text, boolean), public.last_run(text), public.start_reminders()
  from public, anon, authenticated, service_role;
grant execute on function public.record_run(text, boolean) to service_role;
grant execute on function public.last_run(text) to anon;

-- Weltzeit; einer der beiden Läufe liegt kurz nach 12 Uhr deutscher Zeit, im Sommer der erste, im Winter der zweite. Der
-- andere kommt eine Stunde davor oder danach: Zu früh verschickt er Mail 1 noch nicht, danach holt er nach, was fehlt.
select cron.schedule('erinnerungsmails', '7 10,11 * * *', 'select public.start_reminders()');
