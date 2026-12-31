-- Erinnerungsmails nach dem Spielende und vor dem Löschen der Fotos und Videos (Issue #115; NAW-06). Der Ablauf
-- .github/workflows/erinnern.yml fragt hier jeden Mittag, wer welche Mail bekommt, und verschickt sie über Resend.
-- Warum so: docs/entscheidungen.md, 2026-12-31 „Erinnerungsmails (#115)“.

-- Welche Mail schon verschickt ist, damit jede nur einmal kommt. Ohne Adresse und Inhalt; verschwindet mit dem Mitspieler
-- und dem Spiel. Kein Recht und keine Zugriffsregel für irgendwen: Nur der Ablauf liest und schreibt sie.
--   ended     „… ist vorbei“ nach dem Ende der Nachfrist (S65)
--   deleting  „Noch 7 Tage …“ vor dem Löschen (S66)
create table public.reminder_mails (
  game_id uuid not null,
  user_id uuid not null,
  kind text not null check (kind in ('ended', 'deleting')),
  sent_at timestamptz not null default now(),
  primary key (game_id, user_id, kind),
  foreign key (game_id, user_id) references public.players (game_id, user_id) on delete cascade
);
alter table public.reminder_mails enable row level security;
revoke all on public.reminder_mails from public, anon, authenticated, service_role;

-- Die Rangliste ohne die Frage, wer sie sehen darf, für den Ablauf, bei dem niemand angemeldet ist. Gerechnet wird wie
-- bisher in `leaderboard` (20261229160000_confirmations.sql).
create function public.game_standings(game uuid)
  returns table (user_id uuid, display_name text, place int, bingos int, done int, won boolean)
  language sql stable set search_path = '' as $$
    with target as (
      select g.id, g.free_cell from public.games g
      where g.id = game and g.started_at is not null
    ),
    lines as (
      select f.* from target t cross join lateral public.full_lines(t.id) f
    ),
    winner as (
      select f.user_id from lines f join public.players p on p.game_id = game and p.user_id = f.user_id
      order by f.checked_at, f.arrived_at, p.joined_at, p.user_id limit 1
    ),
    standings as (
      select p.user_id, pr.display_name, p.joined_at, coalesce(l.bingos, 0)::int as bingos,
        (coalesce(d.done, 0) + case when t.free_cell then 1 else 0 end)::int as done, d.reached_at
      from public.players p join target t on t.id = p.game_id
      left join public.profiles pr on pr.id = p.user_id
      left join (select f.user_id, count(*) as bingos from lines f group by f.user_id) l on l.user_id = p.user_id
      left join (
        select b.user_id, count(*) as done, max(b.checked_at) as reached_at
        from public.board_cells b join target t on t.id = b.game_id where b.checked_at is not null group by b.user_id
      ) d on d.user_id = p.user_id
    )
    select s.user_id, s.display_name, rank() over (order by s.bingos desc, s.done desc, s.reached_at)::int as place,
      s.bingos, s.done, exists (select 1 from winner w where w.user_id = s.user_id) as won
    from standings s
    order by place, s.joined_at, s.user_id
  $$;

-- Wie bisher, nur liegt die Rechnung jetzt in game_standings: Nur Mitspieler bekommen etwas (V23).
create or replace function public.leaderboard(game uuid)
  returns table (user_id uuid, display_name text, place int, bingos int, done int, won boolean)
  language sql stable security definer set search_path = '' as $$
    select s.* from (select public.is_player(game) as allowed) me cross join lateral public.game_standings(game) s
    where me.allowed
  $$;

-- Wer jetzt welche Mail bekommen soll: alle, die noch im Spiel sind (V52), je Spiel mit Fotos oder Videos (G47), vom Ende
-- der Nachfrist (S65) bis zum Tag vor dem letzten. Ab sieben Tagen vorher ist es Mail 2 (S66); fiel Mail 1 bis dahin
-- aus, entfällt sie. Nie beendete Spiele haben keinen letzten Tag (G48). Höchstens `daily_limit` am Tag, das Dringendste
-- zuerst: Die Tagesmenge bei Resend teilen sich die Erinnerungen mit den Anmelde-Mails. Der Rest kommt am nächsten Tag.
create function public.due_reminders(daily_limit int)
  returns table (game_id uuid, user_id uuid, kind text, email text, title text, last_day text, days_left int,
                 winners jsonb, by_points boolean)
  language sql stable set search_path = '' as $$
    with due_games as (
      select g.id, g.title, d.last_day, d.last_day - public.berlin_today() as days_left,
        case when d.last_day - public.berlin_today() <= 7 then 'deleting' else 'ended' end as kind
      from public.games g cross join lateral (select public.evidence_last_day(g) as last_day) d
      where d.last_day > public.berlin_today() and public.grace_has_ended(g)
        and exists (select 1 from public.evidence e where e.game_id = g.id and e.path is not null)
    ),
    due as (
      select g.*, p.user_id, u.email::text as email
      from due_games g join public.players p on p.game_id = g.id join auth.users u on u.id = p.user_id
      where u.email <> '' and not exists (
        select 1 from public.reminder_mails m where m.game_id = g.id and m.user_id = p.user_id and m.kind = g.kind)
      order by g.last_day, g.id, p.user_id
      limit greatest(daily_limit - (
        select count(*) from public.reminder_mails m
        where (m.sent_at at time zone 'Europe/Berlin')::date = public.berlin_today()), 0)
    ),
    -- Wie in game_winners: das früheste Bingo, sonst alle auf Platz 1 (G50).
    results as (
      select g.id, jsonb_agg(s.display_name order by s.ordinality) as winners, not bool_or(s.won) as by_points
      from (select distinct due.id from due) g
      cross join lateral public.game_standings(g.id) with ordinality as s
      where s.won or (s.place = 1 and s.bingos = 0)
      group by g.id
    )
    select due.id, due.user_id, due.kind, due.email, due.title, due.last_day::text, due.days_left, r.winners, r.by_points
    from due join results r on r.id = due.id
    order by due.last_day, due.id, due.user_id
  $$;

-- Merkt sich eine angenommene Mail. Ist die Person inzwischen nicht mehr im Spiel, gibt es nichts zu merken.
create function public.mark_reminder_sent(game uuid, player uuid, reminder text) returns void
  language sql volatile set search_path = '' as $$
    insert into public.reminder_mails (game_id, user_id, kind)
    select p.game_id, p.user_id, reminder from public.players p where p.game_id = game and p.user_id = player
    on conflict do nothing
  $$;

revoke all on function public.game_standings(uuid), public.due_reminders(int), public.mark_reminder_sent(uuid, uuid, text)
  from public, anon, authenticated, service_role;
