-- Korrekturen aus der unabhängigen Prüfung zu #8 (docs/entscheidungen.md, 2026-12-29, „Bestätigung durch einen
-- Mitspieler (#8)“).

-- „Feld bleibt, Name weg“ (S29): Wer entfernt wird oder austritt, dessen Name verschwindet bei den Feldern, die er
-- anderen bestätigt hat. Gelöscht statt nur verborgen; so kommt er auch nach einem Wiederbeitritt nicht zurück. Als
-- Trigger, damit es auf jedem Weg aus dem Spiel gilt. Entfernen und Austreten sperren das Spiel wie answer_request; eine
-- gleichzeitige Bestätigung ist deshalb entweder schon da oder wird abgelehnt.
create function public.forget_confirmer() returns trigger
  language plpgsql security definer set search_path = '' as $$
  begin
    update public.confirmation_requests r set answered_by = null
      where r.game_id = old.game_id and r.answered_by = old.user_id and r.status = 'confirmed';
    return null;
  end
  $$;

create trigger players_forget_confirmer after delete on public.players
  for each row execute function public.forget_confirmer();

revoke all on function public.forget_confirmer() from public, anon, authenticated;

-- Wie in 20261229160000_confirmations.sql, nur mit clock_timestamp() nach der Sperre statt now(): Hat der Haken auf eine
-- Sperre gewartet, läge now() davor, und ein Bingo daraus könnte bei „Neu seit deinem letzten Besuch“ durchrutschen.
create or replace function public.check_cell(task uuid, phone_time timestamptz default null) returns timestamptz
  language plpgsql volatile security definer set search_path = '' as $$
  declare
    cell public.board_cells := public.own_open_cell(task, array['none'], 'proof_required');
    started timestamptz;
    arrived timestamptz := clock_timestamp();
    counted timestamptz := arrived;
  begin
    if cell.checked_at is not null then
      return cell.checked_at;
    end if;
    select g.started_at into started from public.games g where g.id = cell.game_id;
    if phone_time between started and arrived then
      counted := phone_time;
    end if;
    update public.board_cells b set checked_at = counted, arrived_at = arrived
      where b.game_id = cell.game_id and b.user_id = cell.user_id and b.task_id = cell.task_id;
    return counted;
  end
  $$;
