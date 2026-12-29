-- Bestätigung durch einen Mitspieler und „Neu seit deinem letzten Besuch“ (Issue #8; NAW-04, OFF-02). Rechte prüft die
-- Datenbank selbst (CONTRIBUTING.md, Abschnitt 4): Fragen kann man nur fürs eigene Feld und nur, solange das Spiel läuft;
-- antworten kann jeder andere Mitspieler bis zum Ende der Nachfrist; den Grund einer Ablehnung sieht nur, wer gefragt
-- hat; den Zeitpunkt des letzten Besuchs sieht niemand.

-- Die Anfrage zu einem Feld auf dem Brett eines Mitspielers, höchstens eine je Feld: offen, bestätigt oder abgelehnt.
-- Zurückziehen und Wiederöffnen löschen sie, eine neue Anfrage ersetzt eine abgelehnte samt Grund. Sie hängt am Feld und
-- geht beim Entfernen und Austreten mit ihm weg; wer geantwortet hat, darf dagegen gehen (S29, docs/entscheidungen.md,
-- 2026-12-05, #37).
create table public.confirmation_requests (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null,
  user_id uuid not null,
  task_id uuid not null,
  -- „Wer war dabei?“, freiwillig.
  witness_id uuid references auth.users (id) on delete set null,
  -- Zeitpunkt auf dem Handy und Ankunft, wie checked_at und arrived_at bei den Haken (#7); beide zählen nach der
  -- Bestätigung für Bingo und Rangliste.
  requested_at timestamptz not null,
  arrived_at timestamptz not null default now(),
  status text not null default 'open',
  answered_by uuid references auth.users (id) on delete set null,
  answered_at timestamptz,
  reason text,
  constraint one_request_per_cell unique (game_id, user_id, task_id),
  foreign key (game_id, user_id, task_id) references public.board_cells (game_id, user_id, task_id) on delete cascade,
  constraint status_known check (status in ('open', 'confirmed', 'rejected')),
  constraint answered_when_closed check ((status = 'open') = (answered_at is null)),
  -- Die genaue Regel (höchstens 120 Zeichen, ein Emoji zählt als eines) prüft die App, wie beim Titel (#32). Die
  -- Datenbank hält nur grob dagegen.
  constraint reason_only_when_rejected check (reason is null or (status = 'rejected' and char_length(reason) between 1 and 480)),
  constraint not_oneself check (witness_id is distinct from user_id and answered_by is distinct from user_id)
);

create index confirmation_requests_witness_id on public.confirmation_requests (witness_id);
create index confirmation_requests_answered_by on public.confirmation_requests (answered_by);

-- Wann ein Konto zuletzt die Startseite gesehen hat. Eigene Tabelle statt einer Spalte in profiles, weil Mitspieler
-- dort lesen dürfen (V34). Geht mit dem Konto weg (S31).
create table public.last_visits (
  user_id uuid primary key references auth.users (id) on delete cascade,
  visited_at timestamptz not null
);

-- Kein direkter Zugriff, nur über die Funktionen unten: Zugriffsregeln gelten je Zeile und könnten den Grund nicht
-- einzeln verbergen (V33).
alter table public.confirmation_requests enable row level security;
alter table public.last_visits enable row level security;
revoke all on public.confirmation_requests, public.last_visits from anon, authenticated;
-- Für Verwaltung und Tests; dieser Schlüssel steht nie in der App (docs/betrieb.md, „Zugangsschlüssel“).
grant select, insert, update, delete on public.confirmation_requests, public.last_visits to service_role;

-- Ende der Nachfrist: 12:00 Uhr deutscher Zeit am Tag nach dem Spielende (SPL-05). Die App rechnet dasselbe in
-- src/lib/bingoRules.ts (isProvisional). Ohne Ende leer.
create function public.grace_end(target public.games) returns timestamptz
  language sql stable set search_path = '' as $$
    select (coalesce((target.ended_at at time zone 'Europe/Berlin')::date, target.ends_on) + 1 + time '12:00')
      at time zone 'Europe/Berlin'
  $$;

-- Ob nach dem Spielende auch die Nachfrist vorbei ist; dann verfallen offene Anfragen (V30).
create function public.grace_has_ended(target public.games) returns boolean
  language sql stable set search_path = '' as $$
    select public.game_has_ended(target) and now() >= public.grace_end(target)
  $$;

-- Wie in 20261229150000_bingo.sql, dazu, welche Nachweise das Feld haben darf und womit sonst abgelehnt wird. Felder mit
-- mehreren erlaubten Nachweisen lehnt es weiter ab (#50).
drop function public.own_open_cell(uuid);
create function public.own_open_cell(task uuid, allowed text[], refusal text) returns public.board_cells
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
    if cardinality(proof) <> 1 or not proof <@ allowed then
      raise exception '%', refusal using errcode = 'check_violation';
    end if;
    select * into cell from public.board_cells b
      where b.game_id = target.id and b.user_id = (select auth.uid()) and b.task_id = task for update;
    if cell.task_id is null then
      raise exception 'not_allowed' using errcode = 'insufficient_privilege';
    end if;
    return cell;
  end
  $$;

-- Unverändert aus 20261229150000_bingo.sql, nur mit dem neuen Aufruf: „Erledigt“ gibt es weiter nur ohne Nachweis.
create or replace function public.check_cell(task uuid, phone_time timestamptz default null) returns timestamptz
  language plpgsql volatile security definer set search_path = '' as $$
  declare
    cell public.board_cells := public.own_open_cell(task, array['none'], 'proof_required');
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

-- „Doch nicht erledigt“, jetzt auch für bestätigte Felder (S25): Die Bestätigung geht mit weg, für ein neues Erledigt
-- braucht es eine neue Anfrage. Eine noch offene Anfrage bleibt; die nimmt nur „Anfrage zurückziehen“ weg.
create or replace function public.uncheck_cell(task uuid) returns void
  language plpgsql volatile security definer set search_path = '' as $$
  declare
    cell public.board_cells := public.own_open_cell(task, array['none', 'confirmation'], 'proof_required');
  begin
    if cell.checked_at is null then
      return;
    end if;
    delete from public.confirmation_requests r
      where r.game_id = cell.game_id and r.user_id = cell.user_id and r.task_id = cell.task_id;
    update public.board_cells b set checked_at = null, arrived_at = null
      where b.game_id = cell.game_id and b.user_id = cell.user_id and b.task_id = cell.task_id;
  end
  $$;

-- Lehnt ab, wenn eine Anfrage schon beantwortet ist, und sagt, von wem (G15, G16); den Grund nennt es nie (V33).
create function public.refuse_if_answered(asked public.confirmation_requests) returns void
  language plpgsql stable set search_path = '' as $$
  begin
    if asked.status <> 'open' then
      raise exception '%', 'already_' || asked.status using errcode = 'check_violation',
        detail = coalesce((select pr.display_name from public.profiles pr where pr.id = asked.answered_by), '');
    end if;
  end
  $$;

-- „Um Bestätigung bitten“ (S21, S23): fürs eigene Feld, wahlweise mit einem Zeugen aus den Mitspielern dieses Spiels.
-- Der Zeitpunkt folgt denselben Regeln wie beim Abhaken (#7, V24). Wartet schon eine Anfrage (Doppeltipp, zwei Geräte,
-- verlorene Antwort), bleibt sie mit ihrem ersten Zeitpunkt, und nur der Zeuge ist der zuletzt gewählte. Liefert ihre
-- Kennung.
create function public.request_confirmation(task uuid, witness uuid default null, phone_time timestamptz default null)
  returns uuid
  language plpgsql volatile security definer set search_path = '' as $$
  declare
    cell public.board_cells := public.own_open_cell(task, array['confirmation'], 'confirmation_not_allowed');
    asked public.confirmation_requests;
    started timestamptz;
    counted timestamptz := now();
    result uuid;
  begin
    if witness is not null and (witness = cell.user_id or not exists (
      select 1 from public.players p where p.game_id = cell.game_id and p.user_id = witness
    )) then
      raise exception 'witness_not_player' using errcode = 'check_violation';
    end if;
    select * into asked from public.confirmation_requests r
      where r.game_id = cell.game_id and r.user_id = cell.user_id and r.task_id = cell.task_id;
    if asked.status = 'open' then
      update public.confirmation_requests r set witness_id = witness where r.id = asked.id;
      return asked.id;
    end if;
    if asked.status = 'confirmed' then
      perform public.refuse_if_answered(asked);
    end if;
    delete from public.confirmation_requests r where r.id = asked.id;
    select g.started_at into started from public.games g where g.id = cell.game_id;
    if phone_time between started and now() then
      counted := phone_time;
    end if;
    insert into public.confirmation_requests (game_id, user_id, task_id, witness_id, requested_at)
      values (cell.game_id, cell.user_id, cell.task_id, witness, counted)
      returning id into result;
    return result;
  end
  $$;

-- Sperrt Spiel und Feld einer Anfrage in derselben Reihenfolge wie own_open_cell und liest sie danach noch einmal; so
-- laufen gleichzeitige Antworten, Zurückziehen und Entfernen nacheinander (G15, G16, G19). Nur für Mitspieler (V27).
create function public.lock_request(request uuid, out asked public.confirmation_requests, out game public.games)
  language plpgsql volatile set search_path = '' as $$
  begin
    select g.* into game from public.games g
      join public.confirmation_requests r on r.game_id = g.id where r.id = request for share of g;
    if game.id is not null and not public.is_player(game.id) then
      raise exception 'not_allowed' using errcode = 'insufficient_privilege';
    end if;
    perform 1 from public.board_cells b
      join public.confirmation_requests r on (r.game_id, r.user_id, r.task_id) = (b.game_id, b.user_id, b.task_id)
      where r.id = request for update of b;
    select r.* into asked from public.confirmation_requests r where r.id = request;
    if asked.id is null then
      raise exception 'request_withdrawn' using errcode = 'check_violation';
    end if;
  end
  $$;

-- „Bestätigen“ und „Ablehnen“ (S22, S23): jeder andere Mitspieler, bis zum Ende der Nachfrist (S27, V30). Die erste
-- Antwort zählt und lässt sich nicht zurücknehmen (V28); dieselbe Antwort derselben Person noch einmal ist kein Fehler.
create function public.answer_request(request uuid, confirm boolean, rejection_reason text default null) returns void
  language plpgsql volatile security definer set search_path = '' as $$
  declare
    locked record := public.lock_request(request);
    asked public.confirmation_requests := locked.asked;
    answer text := case when confirm then 'confirmed' else 'rejected' end;
  begin
    if asked.user_id = (select auth.uid()) then
      raise exception 'not_allowed' using errcode = 'insufficient_privilege';
    end if;
    if asked.answered_by = (select auth.uid()) and asked.status = answer then
      return;
    end if;
    perform public.refuse_if_answered(asked);
    if public.grace_has_ended(locked.game) then
      raise exception 'request_expired' using errcode = 'check_violation';
    end if;
    -- clock_timestamp(): Hat die Antwort auf eine Sperre gewartet, läge now() davor, und ein Bingo daraus könnte bei
    -- „Neu seit deinem letzten Besuch“ durchrutschen.
    update public.confirmation_requests r
      set status = answer, answered_by = (select auth.uid()), answered_at = clock_timestamp(),
        reason = case when not confirm then nullif(btrim(rejection_reason), '') end
      where r.id = asked.id;
    if confirm then
      update public.board_cells b set checked_at = asked.requested_at, arrived_at = asked.arrived_at
        where b.game_id = asked.game_id and b.user_id = asked.user_id and b.task_id = asked.task_id;
    end if;
  end
  $$;

-- „Anfrage zurückziehen“ (S24): nur wer gefragt hat, solange sie offen ist, auch noch in der Nachfrist.
create function public.withdraw_request(request uuid) returns void
  language plpgsql volatile security definer set search_path = '' as $$
  declare
    locked record := public.lock_request(request);
    asked public.confirmation_requests := locked.asked;
  begin
    if asked.user_id is distinct from (select auth.uid()) then
      raise exception 'not_allowed' using errcode = 'insufficient_privilege';
    end if;
    perform public.refuse_if_answered(asked);
    if public.grace_has_ended(locked.game) then
      raise exception 'request_expired' using errcode = 'check_violation';
    end if;
    delete from public.confirmation_requests r where r.id = asked.id;
  end
  $$;

-- „Bitte bestätigen“ (S21): offene Anfragen der anderen aus allen Spielen, in denen man mitspielt, oder aus einem;
-- zuerst die, bei denen man Zeuge ist, dann die ältesten.
create function public.open_requests(game uuid default null)
  returns table (id uuid, game_id uuid, game_title text, player_name text, task_text text, i_am_witness boolean)
  language sql stable security definer set search_path = '' as $$
    select r.id, g.id, g.title, pr.display_name, t.text, coalesce(r.witness_id = me.user_id, false) as witnessed
    from public.players me
    join public.games g on g.id = me.game_id
    join public.confirmation_requests r on r.game_id = g.id and r.status = 'open' and r.user_id <> me.user_id
    join public.tasks t on t.id = r.task_id
    left join public.profiles pr on pr.id = r.user_id
    where me.user_id = (select auth.uid()) and (game is null or g.id = game) and not public.grace_has_ended(g)
    order by witnessed desc, r.requested_at, r.id
  $$;

-- Anfragen auf dem Brett einer Person. Sie selbst bekommt alles, auch Namen und Grund (S30) und ob eine Anfrage
-- verfallen ist (V30); andere Mitspieler nur, welche Felder warten (V33). Namen auch von Personen, die nicht mehr
-- mitspielen, weil ihre Bestätigung gültig bleibt (S29).
create function public.board_confirmations(game uuid, player uuid)
  returns table (task_id uuid, request_id uuid, status text, witness_name text, answered_by_name text, reason text)
  language sql stable security definer set search_path = '' as $$
    with listed as (
      select r.*, case when r.status = 'open' and public.grace_has_ended(g) then 'expired' else r.status end as shown,
        r.user_id = (select auth.uid()) as own
      from public.confirmation_requests r join public.games g on g.id = r.game_id
      where r.game_id = game and r.user_id = player and public.is_player(g.id)
    )
    select l.task_id, l.id, l.shown, witness.display_name, answerer.display_name, case when l.own then l.reason end
    from listed l
    left join public.profiles witness on l.own and witness.id = l.witness_id
    left join public.profiles answerer on l.own and answerer.id = l.answered_by
    where l.own or l.shown = 'open'
  $$;

-- Die vollen Reihen aller Mitspieler, bisher Teil von leaderboard; jetzt eigenständig, weil auch „Neu seit deinem
-- letzten Besuch“ sie braucht. Dazu `known_at`: seit wann die Reihe beim Server voll ist. Bei einer Bestätigung ist das
-- die Antwort, nicht die Anfrage; sonst fehlte ein spät bestätigtes Bingo (S26). Prüft keine Rechte, das tun die
-- Aufrufer.
create function public.full_lines(game uuid)
  returns table (user_id uuid, checked_at timestamptz, arrived_at timestamptz, known_at timestamptz)
  language sql stable set search_path = '' as $$
    with target as (
      select g.id, g.size, g.free_cell from public.games g where g.id = game and g.started_at is not null
    ),
    done_cells as (
      select b.user_id, b.row_index, b.column_index, b.checked_at, coalesce(b.arrived_at, b.checked_at) as arrived_at,
        greatest(coalesce(b.arrived_at, b.checked_at), r.answered_at) as known_at
        from public.board_cells b join target t on t.id = b.game_id
        left join public.confirmation_requests r
          on r.game_id = b.game_id and r.user_id = b.user_id and r.task_id = b.task_id
        where b.checked_at is not null
      union all
      select p.user_id, t.size / 2, t.size / 2, null, null, null
        from public.players p join target t on t.id = p.game_id where t.free_cell
    ),
    -- Je Feld seine Reihen: Zeile, Spalte und, wenn es darauf liegt, die beiden Diagonalen.
    line_cells as (
      select c.user_id, c.checked_at, c.arrived_at, c.known_at, line.kind, line.number
      from done_cells c cross join target t
      cross join lateral (values
        ('row', c.row_index::int),
        ('column', c.column_index::int),
        ('falling', case when c.row_index = c.column_index then 0 end),
        ('rising', case when c.row_index + c.column_index = t.size - 1 then 0 end)
      ) as line (kind, number)
      where line.number is not null
    )
    -- Eine Reihe ist ab ihrem letzten Haken voll; das Freifeld hat keinen Zeitpunkt und hält sie nicht auf.
    select l.user_id, max(l.checked_at),
      (array_agg(l.arrived_at order by l.checked_at desc nulls last, l.arrived_at desc nulls last))[1],
      max(l.known_at)
    from line_cells l
    group by l.user_id, l.kind, l.number
    having count(*) = (select t.size from target t)
  $$;

-- Gleiches Ergebnis wie in 20261229150000_bingo.sql; die vollen Reihen kommen jetzt aus full_lines.
create or replace function public.leaderboard(game uuid)
  returns table (user_id uuid, display_name text, place int, bingos int, done int, won boolean)
  language sql stable security definer set search_path = '' as $$
    with target as (
      select g.id, g.free_cell from public.games g
      where g.id = game and g.started_at is not null and public.is_player(g.id)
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

-- „Neu seit deinem letzten Besuch“ (S28): noch bestehende Bingos der anderen, die seit dem letzten vermerkten Besuch
-- entstanden sind, je Person und Spiel eine Zeile, das neueste zuerst. Beim allerersten Besuch nichts. `since` ist der
-- verwendete Zeitpunkt: Kommt man aus einem Spiel zurück zur Startseite, fragt die App noch einmal damit. `until`
-- vermerkt sie mit mark_visit erst, wenn die Liste zu sehen ist; sonst ginge ein Bingo im Funkloch verloren.
create function public.new_bingos(seen_since timestamptz default null) returns jsonb
  language sql stable security definer set search_path = '' as $$
    with visit as (
      select coalesce(seen_since, (select v.visited_at from public.last_visits v where v.user_id = (select auth.uid()))) as since
    ),
    found as (
      select g.id as game_id, g.title as game_title, l.user_id, pr.display_name as player_name, max(l.known_at) as newest
      from public.players me
      join public.games g on g.id = me.game_id
      cross join lateral public.full_lines(g.id) l
      left join public.profiles pr on pr.id = l.user_id
      where me.user_id = (select auth.uid()) and l.user_id <> me.user_id
        and l.known_at > (select since from visit)
      group by g.id, g.title, l.user_id, pr.display_name
    )
    select jsonb_build_object(
      'since', (select since from visit),
      'until', now(),
      'bingos', coalesce((select jsonb_agg(to_jsonb(f) - 'newest' order by f.newest desc, f.player_name) from found f), '[]')
    )
  $$;

-- Vermerkt den eigenen Besuch bis zu diesem Zeitpunkt; nie in der Zukunft und nie vor einen schon vermerkten (zweites
-- Gerät). Für ein anderes Konto geht es nicht (V34).
create function public.mark_visit(seen_until timestamptz) returns void
  language sql volatile security definer set search_path = '' as $$
    insert into public.last_visits as v (user_id, visited_at) values ((select auth.uid()), least(seen_until, now()))
    on conflict (user_id) do update set visited_at = greatest(v.visited_at, excluded.visited_at)
  $$;

revoke all on function public.grace_end(public.games), public.grace_has_ended(public.games),
  public.own_open_cell(uuid, text[], text), public.refuse_if_answered(public.confirmation_requests),
  public.lock_request(uuid), public.full_lines(uuid) from public, anon, authenticated;
revoke all on function public.request_confirmation(uuid, uuid, timestamptz), public.answer_request(uuid, boolean, text),
  public.withdraw_request(uuid), public.open_requests(uuid), public.board_confirmations(uuid, uuid),
  public.new_bingos(timestamptz), public.mark_visit(timestamptz) from public, anon;
grant execute on function public.request_confirmation(uuid, uuid, timestamptz), public.answer_request(uuid, boolean, text),
  public.withdraw_request(uuid), public.open_requests(uuid), public.board_confirmations(uuid, uuid),
  public.new_bingos(timestamptz), public.mark_visit(timestamptz) to authenticated;
