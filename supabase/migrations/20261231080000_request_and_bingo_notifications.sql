-- Mitteilungen bei Bestätigungsanfragen und Bingos (Issue #118, OFF-03, Teil 2; Teil 1 ist 20261231070000_notifications.sql).
-- Warum so: docs/entscheidungen.md, 2026-12-31 „Mitteilungen bei Bestätigungsanfragen und Bingos (#118)“.

-- Zwei weitere Schalter in „Meine Mitteilungen“; Rechte und Zugriffsregeln der Tabelle gelten auch für sie (V60).
alter table public.notification_settings
  add column on_request boolean not null default true,
  add column on_bingo boolean not null default true;

-- `person_id`: um wen es geht, also wer gestartet oder gefragt hat oder wessen Bingo es ist. `request_id`: die Anfrage. Verschwindet die Person aus dem Spiel oder ist die Anfrage
-- zurückgezogen, bevor die Mitteilung hinausging, verschwindet auch sie (V58, G75).
alter table public.notifications
  add column person_id uuid,
  add column request_id uuid references public.confirmation_requests (id) on delete cascade,
  add foreign key (game_id, person_id) references public.players (game_id, user_id) on delete cascade,
  drop constraint notifications_kind_check,
  add constraint notifications_kind_check check (
    kind = 'start' or (kind = 'request' and request_id is not null) or (kind in ('bingo', 'win') and person_id is not null));

-- Wessen erstes Bingo in einem Spiel schon gemeldet ist (nur einmal je Person und Spiel, G61) und wer zuletzt als Gewinner
-- gemeldet wurde. Nicht für die Anzeige: Rangliste und Gewinner rechnet die Datenbank weiter bei jeder Abfrage aus den Haken.
create table public.announced_bingos (
  game_id uuid not null,
  user_id uuid not null,
  is_winner boolean not null,
  primary key (game_id, user_id),
  foreign key (game_id, user_id) references public.players (game_id, user_id) on delete cascade
);
create unique index one_announced_winner on public.announced_bingos (game_id) where is_winner;
alter table public.announced_bingos enable row level security;
revoke all on public.announced_bingos from public, anon, authenticated, service_role;

-- Bingos aus der Zeit vor dieser Fassung gelten als gemeldet, sonst käme beim nächsten Haken eine alte Nachricht (G71).
insert into public.announced_bingos (game_id, user_id, is_winner)
  select g.id, s.user_id, s.won from public.games g cross join lateral public.game_standings(g.id) s
  where s.bingos > 0
  on conflict do nothing;

-- Reiht eine Mitteilung ein, je Empfänger eine Zeile: alle Mitspieler außer `about` oder nur `only_for`, jeweils mit
-- eingeschaltetem Schalter und mindestens einem Gerät. Startet den Versand, wenn jemand sie bekommt.
create function public.queue_notifications(
  game uuid, message_kind text, about uuid, only_for uuid default null, request uuid default null
) returns void
  language plpgsql volatile set search_path = '' as $$
  begin
    insert into public.notifications (game_id, user_id, kind, person_id, request_id)
    select p.game_id, p.user_id, message_kind, about, request
    from public.players p
    left join public.notification_settings n on n.game_id = p.game_id and n.user_id = p.user_id
    where p.game_id = game and p.user_id <> about and (only_for is null or p.user_id = only_for)
      and exists (select 1 from public.push_devices d where d.user_id = p.user_id)
      and coalesce(case message_kind when 'start' then n.on_start when 'request' then n.on_request else n.on_bingo end, true);
    if found then
      perform public.start_notifications();
    end if;
  end
  $$;

-- Spielstart, wie in 20261231070000_notifications.sql, nur mit der gemeinsamen Funktion.
create or replace function public.notify_start() returns trigger
  language plpgsql security definer set search_path = '' as $$
  begin
    perform public.queue_notifications(new.id, 'start', new.creator_id);
    return null;
  exception when others then
    raise warning 'Mitteilungen zum Spielstart nicht verschickt: %', sqlstate;
    return null;
  end
  $$;

-- Bestätigungsanfrage (S75, S76, G76): an den genannten Zeugen, ohne Zeugen an alle anderen. Als Trigger, damit es auf jedem Weg
-- zur Anfrage gilt, auch aus der Warteschlange (G59). Eine Störung darf die Anfrage nie verhindern (G73).
create function public.notify_request() returns trigger
  language plpgsql security definer set search_path = '' as $$
  begin
    perform public.queue_notifications(new.game_id, 'request', new.user_id, new.witness_id, new.id);
    return null;
  exception when others then
    raise warning 'Mitteilungen zu einer Anfrage nicht verschickt: %', sqlstate;
    return null;
  end
  $$;

create trigger requests_notify after insert on public.confirmation_requests
  for each row when (new.status = 'open') execute function public.notify_request();
-- Ein Zeuge, der wegfällt, weil er austritt, löst nichts aus.
create trigger requests_notify_new_witness after update of witness_id on public.confirmation_requests
  for each row when (new.status = 'open' and new.witness_id is not null and new.witness_id is distinct from old.witness_id)
  execute function public.notify_request();

-- Vergleicht die Rangliste mit dem, was schon gemeldet ist, und meldet den Unterschied: einen neuen Gewinner und sonst jedes
-- erste Bingo (S77–S79, S84). Weggefallene Bingos merkt sie sich nur. Bingos zur selben Zeit kommen hier nacheinander an die
-- Reihe; der Zweite sieht den Haken des Ersten (G68). Nach der Nachfrist ist Schluss (G70).
create function public.announce_bingos(game uuid) returns void
  language plpgsql volatile set search_path = '' as $$
  declare
    winner uuid;
    announced uuid;
    newcomer uuid;
  begin
    perform pg_advisory_xact_lock(hashtextextended(game::text, 118));
    if not exists (select 1 from public.games g where g.id = game and not public.grace_has_ended(g)) then
      return;
    end if;
    select s.user_id into winner from public.game_standings(game) s where s.won;
    select a.user_id into announced from public.announced_bingos a where a.game_id = game and a.is_winner;
    if winner is distinct from announced then
      update public.announced_bingos a set is_winner = false where a.game_id = game and a.is_winner;
      if winner is not null then
        insert into public.announced_bingos (game_id, user_id, is_winner) values (game, winner, true)
          on conflict (game_id, user_id) do update set is_winner = true;
        perform public.queue_notifications(game, 'win', winner);
      end if;
    end if;
    for newcomer in
      insert into public.announced_bingos (game_id, user_id, is_winner)
        select game, s.user_id, false from public.game_standings(game) s where s.bingos > 0
        on conflict (game_id, user_id) do nothing
        returning user_id
    loop
      perform public.queue_notifications(game, 'bingo', newcomer);
    end loop;
  end
  $$;

-- Läuft nach jedem Haken und wenn jemand das Spiel verlässt, in derselben Transaktion. Eine Störung oder zu langes Warten
-- verhindert beides nie (G73); der nächste Haken holt die Meldung dann nach.
create function public.notify_bingos() returns trigger
  language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
  begin
    perform public.announce_bingos(case tg_op when 'DELETE' then old.game_id else new.game_id end);
    return null;
  exception when others then
    raise warning 'Mitteilungen zu Bingos nicht verschickt: %', sqlstate;
    return null;
  end
  $$;

create trigger board_cells_notify_bingos after update of checked_at on public.board_cells
  for each row when (old.checked_at is distinct from new.checked_at) execute function public.notify_bingos();
create trigger players_notify_bingos after delete on public.players
  for each row execute function public.notify_bingos();

-- Wie in 20261231070000_notifications.sql, dazu Aufgabe, Zeuge und die Person, um die es geht. `kinds` nennt, wofür das
-- Programm Sätze hat: Das alte aus #117 nennt nichts und bekommt nur den Spielstart, statt Falsches zu verschicken (G72).
drop function public.take_notifications();
create function public.take_notifications(kinds text[] default array['start'])
  returns table (
    endpoint text, p256dh text, auth_secret text, kind text, game_id uuid, title text, actor text,
    request_id uuid, task text, i_am_witness boolean
  )
  language sql volatile security definer set search_path = '' as $$
    with taken as (
      delete from public.notifications n where n.kind = any (kinds) or n.created_at <= now() - interval '1 hour' returning n.*
    )
    select d.endpoint, d.p256dh, d.auth_secret, t.kind, g.id, g.title, pr.display_name,
      r.id, k.text, coalesce(r.witness_id = t.user_id, false)
    from taken t
    join public.push_devices d on d.user_id = t.user_id
    join public.games g on g.id = t.game_id
    left join public.confirmation_requests r on r.id = t.request_id
    left join public.tasks k on k.id = r.task_id
    left join public.profiles pr on pr.id = coalesce(t.person_id, g.creator_id)
    where t.created_at > now() - interval '1 hour'
    order by t.id
  $$;

-- Wie in 20261231070000_notifications.sql, dazu die neuen Schalter.
drop function public.my_notifications(uuid);
create function public.my_notifications(game uuid)
  returns table (public_key text, on_start boolean, on_request boolean, on_bingo boolean)
  language sql stable security definer set search_path = '' as $$
    select (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'notifications_public_key'),
      coalesce(n.on_start, true), coalesce(n.on_request, true), coalesce(n.on_bingo, true)
    from public.players p
    left join public.notification_settings n on n.game_id = p.game_id and n.user_id = p.user_id
    where p.game_id = game and p.user_id = (select auth.uid())
  $$;

-- Nach dem Tipp auf eine Anfrage: Lässt sie sich nicht mehr beantworten, sagt der Fehler, warum, mit denselben Gründen wie
-- `answer_request` (G58, G69). Wer selbst schon geantwortet hat, bekommt keinen. Ändert nichts.
create function public.check_request(request uuid) returns void
  language plpgsql volatile security definer set search_path = '' as $$
  declare
    locked record := public.lock_request(request);
    asked public.confirmation_requests := locked.asked;
  begin
    if asked.answered_by = (select auth.uid()) then
      return;
    end if;
    perform public.refuse_if_answered(asked);
    if public.grace_has_ended(locked.game) then
      raise exception 'request_expired' using errcode = 'check_violation';
    end if;
  end
  $$;

revoke all on function public.queue_notifications(uuid, text, uuid, uuid, uuid), public.notify_request(), public.announce_bingos(uuid),
  public.notify_bingos(), public.take_notifications(text[]), public.my_notifications(uuid), public.check_request(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.my_notifications(uuid), public.check_request(uuid) to authenticated;
grant execute on function public.take_notifications(text[]) to service_role;

-- Was schon gemeldet ist, gehört in die Sicherung (#23), sonst käme nach dem Zurückspielen alles noch einmal (G71); sonst
-- unverändert aus 20261231070000_notifications.sql.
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
        'notification_settings', (select coalesce(json_agg(t), '[]') from public.notification_settings t),
        'announced_bingos', (select coalesce(json_agg(t), '[]') from public.announced_bingos t)
      )
    )
  $$;
