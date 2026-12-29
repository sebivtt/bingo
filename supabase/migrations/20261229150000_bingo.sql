-- Bingo, Gewinner, Rangliste und Spielende (Issue #7; SPL-03, SPL-04, SPL-05). Rechte prüft die Datenbank selbst
-- (CONTRIBUTING.md, Abschnitt 4): Nur der Ersteller beendet; Rangliste und Gewinner sehen nur Mitspieler, und niemand
-- setzt sie, weil sie bei jeder Abfrage aus den Haken gerechnet werden.

-- Gesetzt, wenn der Ersteller von Hand beendet. Endet das Spiel am Enddatum, bleibt die Spalte leer. Kein Recht für
-- angemeldete Personen: Die Rechte an games gelten je Spalte (20261205140000_games_grants.sql).
alter table public.games add column ended_at timestamptz;

-- Beendet ist ein gestartetes Spiel, wenn der Ersteller es beendet hat oder ab dem Tag nach dem Enddatum. Ab jetzt die
-- einzige Stelle für diese Regel; bisher stand sie in mehreren Funktionen noch einmal.
create or replace function public.game_has_ended(target public.games) returns boolean
  language sql stable set search_path = '' as $$
    select target.started_at is not null
      and (target.ended_at is not null or (target.ends_on is not null and target.ends_on < public.berlin_today()))
  $$;

-- Die Trigger unten laufen mit den Rechten der Person, die ändert.
grant execute on function public.game_has_ended(public.games) to authenticated, service_role;

-- Wie in 20261205130000_games_proof_types.sql, nur mit game_has_ended.
create or replace function public.check_game_change() returns trigger
  language plpgsql set search_path = '' as $$
  begin
    -- Zuerst das Ende: Danach ändert sich nichts mehr, egal was sonst noch falsch wäre.
    if tg_op = 'UPDATE' and public.game_has_ended(old) then
      raise exception 'game_ended' using errcode = 'check_violation';
    end if;
    if new.ends_on is not null and new.ends_on <= public.berlin_today()
       and (tg_op = 'INSERT' or new.ends_on is distinct from old.ends_on) then
      raise exception 'ends_on_not_in_future' using errcode = 'check_violation';
    end if;
    if tg_op = 'UPDATE' and old.started_at is not null
       and (new.size, new.free_cell, new.shuffle_per_player, new.tasks_visible_before_start, new.default_proof_types)
           is distinct from
           (old.size, old.free_cell, old.shuffle_per_player, old.tasks_visible_before_start, old.default_proof_types) then
      raise exception 'game_started' using errcode = 'check_violation';
    end if;
    return new;
  end
  $$;

-- Wie in 20261205160000_tasks_keyword_locked.sql, nur mit game_has_ended.
create or replace function public.check_task_change() returns trigger
  language plpgsql set search_path = '' as $$
  declare
    game public.games;
  begin
    select * into game from public.games where id = new.game_id;
    if game.started_at is not null then
      if public.game_has_ended(game) then
        raise exception 'game_ended' using errcode = 'check_violation';
      end if;
      if tg_op = 'INSERT' or (new.row_index, new.column_index, new.proof_types) is distinct from
                             (old.row_index, old.column_index, old.proof_types)
         or (old.keyword is not null and new.keyword is null) then
        raise exception 'game_started' using errcode = 'check_violation';
      end if;
    end if;
    if new.row_index is not null and (new.row_index >= game.size or new.column_index >= game.size
       or (game.free_cell and new.row_index = game.size / 2 and new.column_index = game.size / 2)) then
      raise exception 'cell_not_on_board' using errcode = 'check_violation';
    end if;
    return new;
  end
  $$;

-- Wie in 20261206120000_find_invite_recheck_code.sql, nur mit game_has_ended: Auch einem von Hand beendeten Spiel tritt
-- niemand mehr bei.
create or replace function public.find_invite(invite_code text, lock boolean, out status text, out game public.games)
  language plpgsql volatile security definer set search_path = '' as $$
  declare
    found_id uuid;
  begin
    select i.game_id into found_id from public.game_invites i where i.code = upper(btrim(invite_code));
    if found_id is not null
       and exists (select 1 from public.players p where p.game_id = found_id and p.user_id = (select auth.uid())) then
      select * into game from public.games g where g.id = found_id;
      status := 'member';
      return;
    end if;
    if found_id is not null
       and exists (select 1 from public.removed_players r where r.game_id = found_id and r.user_id = (select auth.uid())) then
      status := 'removed';
      return;
    end if;
    if public.invite_attempts_exceeded() then
      status := 'too_many_attempts';
      return;
    end if;
    if found_id is null then
      insert into public.invite_attempts (user_id) values ((select auth.uid()));
      status := 'invalid';
      return;
    end if;
    if lock then
      select * into game from public.games g where g.id = found_id for update;
    else
      select * into game from public.games g where g.id = found_id;
    end if;
    -- Kam zwischen Suche und Sperre ein zweiter Tipp derselben Person durch, ist sie jetzt dabei (G1); hat der
    -- Ersteller in der Zwischenzeit den Link erneuert, gilt der alte Code nicht mehr (B1); hat er sie entfernt, bleibt
    -- sie draußen (G4).
    if exists (select 1 from public.players p where p.game_id = game.id and p.user_id = (select auth.uid())) then
      status := 'member';
    elsif not exists (select 1 from public.game_invites i where i.game_id = game.id and i.code = upper(btrim(invite_code))) then
      status := 'invalid';
    elsif exists (select 1 from public.removed_players r where r.game_id = game.id and r.user_id = (select auth.uid())) then
      status := 'removed';
    elsif public.game_has_ended(game) then
      status := 'ended';
    elsif (select count(*) from public.players p where p.game_id = game.id) >= 30 then
      status := 'full';
    else
      status := 'ok';
    end if;
  end
  $$;

-- „Spiel beenden“ (S16, V20, V21): nur der Ersteller, endgültig. Ist das Spiel schon vorbei (Doppeltipp, zwei Geräte,
-- Mitternacht auf einer offenen Seite), ändert sich nichts, und es ist kein Fehler: Es ist ja beendet. Die Sperre auf
-- das Spiel wartet Haken ab, die gerade gespeichert werden (own_open_cell); clock_timestamp() liegt deshalb nach ihnen.
create function public.end_game(game uuid) returns void
  language plpgsql volatile security definer set search_path = '' as $$
  declare
    target public.games := public.lock_own_game(game);
  begin
    if target.started_at is null then
      raise exception 'game_not_started' using errcode = 'check_violation';
    end if;
    if public.game_has_ended(target) then
      return;
    end if;
    update public.games g set ended_at = clock_timestamp() where g.id = game;
  end
  $$;

-- Ankunft des Hakens beim Server: entscheidet, wenn zwei Bingos zum selben Zeitpunkt voll wurden (G11).
alter table public.board_cells add column arrived_at timestamptz;
update public.board_cells set arrived_at = checked_at where checked_at is not null;

-- Wie in 20261206130000_boards.sql, dazu eine Sperre auf das Spiel (G13): Ein Haken, der während des Beendens kommt,
-- wartet und wird dann abgelehnt. „for share“, damit Mitspieler beim Abhaken nicht aufeinander warten.
create or replace function public.own_open_cell(task uuid) returns public.board_cells
  language plpgsql volatile set search_path = '' as $$
  declare
    cell public.board_cells;
    target public.games;
    proof text[];
  begin
    select t.proof_types into proof from public.tasks t where t.id = task;
    select g.* into target from public.games g join public.tasks t on t.game_id = g.id where t.id = task
      for share of g;
    if target.id is null or not exists (
      select 1 from public.players p where p.game_id = target.id and p.user_id = (select auth.uid())
    ) then
      raise exception 'not_allowed' using errcode = 'insufficient_privilege';
    end if;
    if target.started_at is null then
      raise exception 'game_not_started' using errcode = 'check_violation';
    end if;
    if public.game_has_ended(target) then
      raise exception 'game_ended' using errcode = 'check_violation';
    end if;
    -- Felder mit Foto, Video oder Bestätigung kommen mit #8 bis #10 (#50 für mehrere erlaubte Nachweise).
    if proof is distinct from array['none'] then
      raise exception 'proof_required' using errcode = 'check_violation';
    end if;
    select * into cell from public.board_cells b
      where b.game_id = target.id and b.user_id = (select auth.uid()) and b.task_id = task for update;
    if cell.task_id is null then
      raise exception 'not_allowed' using errcode = 'insufficient_privilege';
    end if;
    return cell;
  end
  $$;

-- „Erledigt“ mit dem Zeitpunkt auf dem Handy. Liegt er vor dem Spielstart oder nach der Ankunft, zählt die Ankunft
-- (V24); ohne Angabe ebenso, so geht auch die bisherige App weiter. Ein zweites Abhaken ändert nichts (#6, G6).
drop function public.check_cell(uuid);
create function public.check_cell(task uuid, phone_time timestamptz default null) returns timestamptz
  language plpgsql volatile security definer set search_path = '' as $$
  declare
    cell public.board_cells := public.own_open_cell(task);
    started timestamptz;
    counted timestamptz := now();
  begin
    if cell.checked_at is not null then
      return cell.checked_at;
    end if;
    select g.started_at into started from public.games g where g.id = cell.game_id;
    if phone_time between started and now() then
      counted := phone_time;
    end if;
    update public.board_cells b set checked_at = counted, arrived_at = now()
      where b.game_id = cell.game_id and b.user_id = cell.user_id and b.task_id = cell.task_id;
    return counted;
  end
  $$;

-- „Doch nicht erledigt“: wie bisher, die Ankunft geht mit weg.
create or replace function public.uncheck_cell(task uuid) returns void
  language plpgsql volatile security definer set search_path = '' as $$
  declare
    cell public.board_cells := public.own_open_cell(task);
  begin
    update public.board_cells b set checked_at = null, arrived_at = null
      where b.game_id = cell.game_id and b.user_id = cell.user_id and b.task_id = cell.task_id;
  end
  $$;

-- Rangliste eines gestarteten Spiels (S10–S15, S19), bei jeder Abfrage aus den Haken gerechnet:
--   place    Platz nach Bingos, dann erledigten Feldern, dann dem jüngsten Haken; völliger Gleichstand = gleicher Platz
--   bingos   volle Reihen, jede einzeln; done: erledigte Felder; das Freifeld zählt bei beidem mit
--   won      hat das früheste noch bestehende Bingo; bei gleichem Zeitpunkt entscheidet die Ankunft beim Server
-- Prüft selbst und einmal, ob die aufrufende Person mitspielt; sonst kommt nichts (V23). „security definer“, weil die
-- Zugriffsregel von board_cells sonst je Haken einzeln prüfte (bei 30 Personen und 7×7 gemessen: 350 statt 8 Millisekunden).
create function public.leaderboard(game uuid)
  returns table (user_id uuid, display_name text, place int, bingos int, done int, won boolean)
  language sql stable security definer set search_path = '' as $$
    with target as (
      select g.id, g.size, g.free_cell from public.games g
      where g.id = game and g.started_at is not null and public.is_player(g.id)
    ),
    done_cells as (
      select b.user_id, b.row_index, b.column_index, b.checked_at, coalesce(b.arrived_at, b.checked_at) as arrived_at
        from public.board_cells b join target t on t.id = b.game_id where b.checked_at is not null
      union all
      select p.user_id, t.size / 2, t.size / 2, null, null
        from public.players p join target t on t.id = p.game_id where t.free_cell
    ),
    -- Je Feld seine Reihen: Zeile, Spalte und, wenn es darauf liegt, die beiden Diagonalen.
    line_cells as (
      select c.user_id, c.checked_at, c.arrived_at, line.kind, line.number
      from done_cells c cross join target t
      cross join lateral (values
        ('row', c.row_index::int),
        ('column', c.column_index::int),
        ('falling', case when c.row_index = c.column_index then 0 end),
        ('rising', case when c.row_index + c.column_index = t.size - 1 then 0 end)
      ) as line (kind, number)
      where line.number is not null
    ),
    -- Eine Reihe ist ab ihrem letzten Haken voll; das Freifeld hat keinen Zeitpunkt und hält sie nicht auf.
    full_lines as (
      select l.user_id, max(l.checked_at) as checked_at,
        (array_agg(l.arrived_at order by l.checked_at desc nulls last, l.arrived_at desc nulls last))[1] as arrived_at
      from line_cells l
      group by l.user_id, l.kind, l.number
      having count(*) = (select t.size from target t)
    ),
    winner as (
      select f.user_id from full_lines f join public.players p on p.game_id = game and p.user_id = f.user_id
      order by f.checked_at, f.arrived_at, p.joined_at, p.user_id limit 1
    ),
    standings as (
      select p.user_id, pr.display_name, p.joined_at,
        coalesce(l.bingos, 0)::int as bingos, coalesce(d.done, 0)::int as done, d.reached_at
      from public.players p join target t on t.id = p.game_id
      left join public.profiles pr on pr.id = p.user_id
      left join (select f.user_id, count(*) as bingos from full_lines f group by f.user_id) l on l.user_id = p.user_id
      left join (
        select c.user_id, count(*) as done, max(c.checked_at) as reached_at from done_cells c group by c.user_id
      ) d on d.user_id = p.user_id
    )
    select s.user_id, s.display_name, rank() over (order by s.bingos desc, s.done desc, s.reached_at)::int as place,
      s.bingos, s.done, exists (select 1 from winner w where w.user_id = s.user_id) as won
    from standings s
    order by place, s.joined_at, s.user_id
  $$;

-- Für „Meine Spiele“ (S20): Gewinner aller beendeten Spiele, in denen man mitspielt; ohne Bingo, wer auf Platz 1 steht
-- (by_points, S18), bei völligem Gleichstand mehrere. Fremde Spiele fallen über players und noch einmal in leaderboard weg.
create function public.game_winners() returns table (game_id uuid, display_name text, by_points boolean)
  language sql stable security definer set search_path = '' as $$
    select g.id, l.display_name, not l.won
    from public.players me join public.games g on g.id = me.game_id
    cross join lateral public.leaderboard(g.id) with ordinality as l
    where me.user_id = (select auth.uid()) and public.game_has_ended(g) and (l.won or (l.place = 1 and l.bingos = 0))
    order by g.id, l.ordinality
  $$;

revoke all on function public.end_game(uuid), public.check_cell(uuid, timestamptz), public.leaderboard(uuid),
  public.game_winners() from public, anon;
grant execute on function public.end_game(uuid), public.check_cell(uuid, timestamptz), public.leaderboard(uuid),
  public.game_winners() to authenticated;
