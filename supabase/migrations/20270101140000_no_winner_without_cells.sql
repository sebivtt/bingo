-- Hat bis zum Ende niemand ein Feld erledigt, gewinnt niemand (Issue #186; SPL-03); das Freifeld zählt dabei nicht, weil es
-- bei allen von Anfang an erledigt ist. Warum so: docs/entscheidungen.md, 2027-01-01 „Für Neulinge und in der Sonne (#186)“.

-- Ob jemand nach Punkten gewinnen kann: auf Platz 1, ohne Bingo, mit mindestens einem selbst erledigten Feld.
create function public.wins_by_points(target public.games, place int, bingos int, done int) returns boolean
  language sql immutable set search_path = '' as $$
    select place = 1 and bingos = 0 and done > case when target.free_cell then 1 else 0 end
  $$;
revoke all on function public.wins_by_points(public.games, int, int, int) from public, anon, authenticated, service_role;

-- Wie in 20261229150000_bingo.sql, nur mit wins_by_points.
create or replace function public.game_winners() returns table (game_id uuid, display_name text, by_points boolean)
  language sql stable security definer set search_path = '' as $$
    select g.id, l.display_name, not l.won
    from public.players me join public.games g on g.id = me.game_id
    cross join lateral public.leaderboard(g.id) with ordinality as l
    where me.user_id = (select auth.uid()) and public.game_has_ended(g)
      and (l.won or public.wins_by_points(g, l.place, l.bingos, l.done))
    order by g.id, l.ordinality
  $$;

-- Wie in 20261231020000_reminder_mails.sql und 20261231030000_start_reminders.sql (security definer), nur mit wins_by_points. Ohne Sieger ist `winners` eine leere Liste; die Mail
-- kommt trotzdem, denn es gibt noch Fotos oder Videos zu sichern.
create or replace function public.due_reminders(daily_limit int)
  returns table (game_id uuid, user_id uuid, kind text, email text, title text, last_day text, days_left int,
                 winners jsonb, by_points boolean)
  language sql stable security definer set search_path = '' as $$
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
      from public.games g
      cross join lateral public.game_standings(g.id) with ordinality as s
      where g.id in (select due.id from due) and (s.won or public.wins_by_points(g, s.place, s.bingos, s.done))
      group by g.id
    )
    select due.id, due.user_id, due.kind, due.email, due.title, due.last_day::text, due.days_left,
      coalesce(r.winners, '[]'::jsonb), coalesce(r.by_points, true)
    from due left join results r on r.id = due.id
    order by due.last_day, due.id, due.user_id
  $$;
