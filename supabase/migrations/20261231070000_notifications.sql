-- Mitteilungen aufs Handy: einschalten und Spielstart (Issue #117, OFF-03, Teil 1; Teil 2 ist #118). Die Datenbank entscheidet,
-- wer was bekommt, und startet das Programm supabase/functions/send-notifications; das verschlüsselt und gibt es an Apple.
-- Warum so: docs/entscheidungen.md, 2026-12-31 „Mitteilungen aufs Handy (#117)“.

-- Je Anmeldung höchstens ein Gerät mit seiner Zustelladresse. Es hängt an der Anmeldung: Beim Abmelden löscht der
-- Anmeldedienst sie, und die Zustelladresse geht mit (V59), ebenso mit dem Konto. Über die App kann das niemand lesen.
create table public.push_devices (
  session_id uuid primary key references auth.sessions (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth_secret text not null,
  -- Dorthin schickt unser Server Anfragen; deshalb nur Apples Dienst, ohne Nutzernamen, Port oder andere Zeichen, mit denen
  -- sich eine Adresse umdeuten ließe (V64).
  constraint endpoint_is_apple check (
    char_length(endpoint) <= 1000 and endpoint ~ '^https://([a-z0-9-]+\.)*push\.apple\.com/[A-Za-z0-9_./~%=-]+$'),
  constraint p256dh_format check (p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  constraint auth_secret_format check (auth_secret ~ '^[A-Za-z0-9_-]{22}$')
);
create index push_devices_user_id on public.push_devices (user_id);

-- „Meine Mitteilungen“ je Spiel und Person; ohne Zeile gilt die Voreinstellung „an“. Verschwindet mit dem Mitspieler.
create table public.notification_settings (
  game_id uuid not null,
  user_id uuid not null,
  on_start boolean not null default true,
  primary key (game_id, user_id),
  foreign key (game_id, user_id) references public.players (game_id, user_id) on delete cascade
);

-- Was gleich hinausgeht, je Empfänger eine Zeile, ohne Namen und Text. Wer inzwischen entfernt ist, bekommt nichts mehr (V58),
-- weil die Zeile mit dem Mitspieler verschwindet.
create table public.notifications (
  id bigint generated always as identity primary key,
  game_id uuid not null,
  user_id uuid not null,
  kind text not null check (kind in ('start')),
  created_at timestamptz not null default now(),
  foreign key (game_id, user_id) references public.players (game_id, user_id) on delete cascade
);
create index notifications_player on public.notifications (game_id, user_id);

alter table public.push_devices enable row level security;
alter table public.notification_settings enable row level security;
alter table public.notifications enable row level security;
revoke all on public.push_devices, public.notification_settings, public.notifications from public, anon, authenticated, service_role;

-- V57, V60: Jeder sieht und ändert nur die eigenen Schalter und nur in Spielen, in denen er ist.
create policy "Nur die eigenen Schalter sehen" on public.notification_settings
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Nur die eigenen Schalter anlegen" on public.notification_settings
  for insert to authenticated with check (user_id = (select auth.uid()) and (select public.is_player(game_id)));
create policy "Nur die eigenen Schalter ändern" on public.notification_settings
  for update to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and (select public.is_player(game_id)));
grant select, insert, update on public.notification_settings to authenticated;

-- Trägt dieses Gerät für die laufende Anmeldung ein. Gehörte die Zustelladresse noch zu einer anderen Anmeldung auf demselben
-- Handy, wechselt sie (G63). Ist die Anmeldung beendet, lehnt der Verweis auf auth.sessions ab (V66).
create function public.register_device(device_endpoint text, device_key text, device_secret text) returns void
  language plpgsql volatile security definer set search_path = '' as $$
  declare
    session uuid := ((select auth.jwt()) ->> 'session_id')::uuid;
  begin
    delete from public.push_devices d where d.endpoint = device_endpoint and d.session_id <> session;
    insert into public.push_devices (session_id, user_id, endpoint, p256dh, auth_secret)
    values (session, (select auth.uid()), device_endpoint, device_key, device_secret)
    on conflict (session_id) do update
      set endpoint = excluded.endpoint, p256dh = excluded.p256dh, auth_secret = excluded.auth_secret;
  end
  $$;

-- Was die Spielseite für „Meine Mitteilungen“ braucht. Den öffentlichen Schlüssel hinterlegt Sebastian (docs/betrieb.md,
-- Schritt G); ohne ihn zeigt die App den Abschnitt nicht (G66). Wer nicht mitspielt, bekommt nichts.
create function public.my_notifications(game uuid) returns table (public_key text, on_start boolean)
  language sql stable security definer set search_path = '' as $$
    select (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'notifications_public_key'),
      coalesce((select n.on_start from public.notification_settings n where n.game_id = game and n.user_id = (select auth.uid())), true)
    where public.is_player(game)
  $$;

-- Startet das Programm, wie `start_reminders`: Adresse und Geheimnis stehen verschlüsselt im Vault; fehlt eins davon,
-- passiert nichts. In der Anfrage steht außer dem Geheimnis nichts. `x-region` ist Frankfurt.
create function public.start_notifications() returns void
  language plpgsql volatile set search_path = '' as $$
  declare
    target text := (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'notifications_url');
    secret text := (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'notifications_secret');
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

-- Spielstart (S74): alle außer dem Ersteller, der selbst startet, mit eingeschaltetem Schalter und mindestens einem Gerät.
-- Als Trigger, damit es auf jedem Weg zum Start gilt. Eine Störung hier darf den Start nie verhindern (G64).
create function public.notify_start() returns trigger
  language plpgsql security definer set search_path = '' as $$
  begin
    insert into public.notifications (game_id, user_id, kind)
    select p.game_id, p.user_id, 'start' from public.players p
    where p.game_id = new.id and p.user_id <> new.creator_id
      and exists (select 1 from public.push_devices d where d.user_id = p.user_id)
      and not exists (select 1 from public.notification_settings n
        where n.game_id = p.game_id and n.user_id = p.user_id and not n.on_start);
    if found then
      perform public.start_notifications();
    end if;
    return null;
  exception when others then
    raise warning 'Mitteilungen zum Spielstart nicht verschickt: %', sqlstate;
    return null;
  end
  $$;

create trigger games_notify_start after update of started_at on public.games
  for each row when (old.started_at is null and new.started_at is not null)
  execute function public.notify_start();

-- Nimmt alles Wartende heraus und liefert je Gerät eine Zeile. Zwei Läufe zugleich bekommen nie dieselbe. Was über eine
-- Stunde liegen blieb, weil der Versand gestört war, fällt weg. Die Bedingung beim Löschen trifft immer zu; ohne eine lehnt
-- die Schnittstelle ab.
create function public.take_notifications()
  returns table (endpoint text, p256dh text, auth_secret text, kind text, game_id uuid, title text, actor text)
  language sql volatile security definer set search_path = '' as $$
    with taken as (delete from public.notifications n where n.id is not null returning n.*)
    select d.endpoint, d.p256dh, d.auth_secret, t.kind, g.id, g.title, pr.display_name
    from taken t
    join public.push_devices d on d.user_id = t.user_id
    join public.games g on g.id = t.game_id
    left join public.profiles pr on pr.id = g.creator_id
    where t.created_at > now() - interval '1 hour'
    order by t.id
  $$;

-- Löscht ein Gerät, das Apple nicht mehr kennt (G62, G65).
create function public.forget_device(device_endpoint text) returns void
  language sql volatile security definer set search_path = '' as $$
    delete from public.push_devices d where d.endpoint = device_endpoint
  $$;

revoke all on function public.register_device(text, text, text), public.my_notifications(uuid), public.start_notifications(),
  public.notify_start(), public.take_notifications(), public.forget_device(text) from public, anon, authenticated, service_role;
grant execute on function public.register_device(text, text, text), public.my_notifications(uuid) to authenticated;
grant execute on function public.take_notifications(), public.forget_device(text) to service_role;

-- Die Schalter gehören in die Sicherung (#23), sonst bekäme nach dem Zurückspielen wieder jeder alles; sonst unverändert aus
-- 20261231040000_backup.sql. Zustelladressen nicht: Sie hängen an Anmeldungen, die eine Sicherung nicht enthält.
create or replace function public.create_backup(project text) returns json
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
        'reminder_mails', (select coalesce(json_agg(t), '[]') from public.reminder_mails t),
        'notification_settings', (select coalesce(json_agg(t), '[]') from public.notification_settings t)
      )
    )
  $$;
