-- Wie in 20261230190000_waiting_entries.sql, dazu eine Ablehnung (Issue #41, unabhängige Prüfung, Befund 1): Wurde ein Foto
-- nach dem Spielende entfernt, bleibt das Feld erledigt. Eine Anfrage, die in der Nachfrist ankommt, bekäme sonst bestätigt
-- einen früheren Zeitpunkt und könnte den Gewinner ändern.
create or replace function public.request_confirmation(
  task uuid, witness uuid default null, phone_time timestamptz default null, entry uuid default null
) returns uuid
  language plpgsql volatile security definer set search_path = '' as $$
  declare
    cell public.board_cells;
    asked public.confirmation_requests;
    started timestamptz;
    counted timestamptz := now();
    result uuid;
  begin
    if exists (
      select 1 from public.confirmation_requests r
      where r.id = entry and r.user_id = (select auth.uid()) and r.task_id = request_confirmation.task
    ) then
      return entry;
    end if;
    cell := public.own_open_cell(task, array['confirmation'], 'confirmation_not_allowed', phone_time);
    if witness is not null and (witness = cell.user_id or not exists (
      select 1 from public.players p where p.game_id = cell.game_id and p.user_id = witness
    )) then
      raise exception 'witness_not_player' using errcode = 'check_violation';
    end if;
    perform public.refuse_if_evidence(cell);
    select * into asked from public.confirmation_requests r
      where r.game_id = cell.game_id and r.user_id = cell.user_id and r.task_id = cell.task_id;
    if asked.id = entry then
      return entry;
    end if;
    if asked.status = 'open' then
      update public.confirmation_requests r set witness_id = witness where r.id = asked.id;
      return asked.id;
    end if;
    if asked.status = 'confirmed' then
      perform public.refuse_if_answered(asked);
    end if;
    if cell.checked_at is not null then
      raise exception 'already_done' using errcode = 'check_violation';
    end if;
    delete from public.confirmation_requests r where r.id = asked.id;
    delete from public.evidence e
      where e.game_id = cell.game_id and e.user_id = cell.user_id and e.task_id = cell.task_id;
    select g.started_at into started from public.games g where g.id = cell.game_id;
    if phone_time between started and now() then
      counted := phone_time;
    end if;
    insert into public.confirmation_requests (id, game_id, user_id, task_id, witness_id, requested_at)
      values (coalesce(entry, gen_random_uuid()), cell.game_id, cell.user_id, cell.task_id, witness, counted)
      returning id into result;
    return result;
  end
  $$;
