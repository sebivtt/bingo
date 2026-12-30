-- Annehmen, was ohne Netz auf dem Handy gewartet hat (Issue #41; OFF-01, SPL-05). Es gelten dieselben Regeln wie mit
-- Netz; hier steht, was dazukommt: die Nachfrist nach dem Spielende und die feste Kennung je Eintrag, damit eine
-- Wiederholung nach verlorener Antwort nichts doppelt anlegt. Bei Foto und Video ist die Kennung der Dateiname.

-- Kennung des Eintrags, mit dem das Feld ohne Nachweis abgehakt wurde; so unterscheidet die Datenbank eine Wiederholung
-- vom Haken auf dem zweiten Handy (G36, G37). Gilt nur, solange das Feld erledigt ist.
alter table public.board_cells add column entry_id uuid;

-- Ob nach dem Spielende noch zählt, was `phone_time` gemacht wurde und zu `arrival` ankommt (S58, V46): gemacht zwischen
-- Start und Ende, angekommen vor dem Ende der Nachfrist. Ohne Zeitpunkt oder mit einem vor dem Start zählt die Ankunft
-- (#7), und die liegt nach dem Ende.
create function public.counts_after_end(target public.games, phone_time timestamptz, arrival timestamptz default now())
  returns boolean
  language sql stable set search_path = '' as $$
    select coalesce(
      phone_time >= target.started_at
      and phone_time < coalesce(target.ended_at, (target.ends_on + 1)::timestamp at time zone 'Europe/Berlin')
      and arrival < public.grace_end(target), false)
  $$;

-- Wie in 20261230160000_multiple_proofs.sql, dazu: Mit einem passenden Zeitpunkt vom Handy geht es bis zum Ende der
-- Nachfrist. Wer keinen mitgibt („Doch nicht erledigt“), wird nach dem Ende wie bisher abgelehnt.
drop function public.own_open_cell(uuid, text[], text);
create function public.own_open_cell(task uuid, allowed text[], refusal text, phone_time timestamptz default null)
  returns public.board_cells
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
    if public.game_has_ended(target) and not public.counts_after_end(target, phone_time) then
      raise exception 'game_ended' using errcode = 'check_violation';
    end if;
    if not proof && allowed then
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

-- „Erledigt“ wie bisher, dazu `entry`: Derselbe Eintrag noch einmal ist kein Fehler, auch nach der Nachfrist; er zählt ja
-- schon. Ein anderer auf einem erledigten Feld wird abgelehnt (G37). Ohne `entry` ändert ein zweites Abhaken wie bisher
-- nichts; so ruft die bisherige App weiter auf, bis sie sich erneuert hat.
drop function public.check_cell(uuid, timestamptz);
create function public.check_cell(task uuid, phone_time timestamptz default null, entry uuid default null) returns timestamptz
  language plpgsql volatile security definer set search_path = '' as $$
  declare
    cell public.board_cells;
    started timestamptz;
    arrived timestamptz;
    counted timestamptz;
  begin
    select b.checked_at into counted from public.board_cells b
      where b.user_id = (select auth.uid()) and b.task_id = task and b.entry_id = entry and b.checked_at is not null;
    if counted is not null then
      return counted;
    end if;
    cell := public.own_open_cell(task, array['none'], 'proof_required', phone_time);
    if cell.checked_at is not null then
      -- Zweimal gleichzeitig: Der zweite hat hier auf die Sperre gewartet.
      if entry is distinct from cell.entry_id and entry is not null then
        raise exception 'already_done' using errcode = 'check_violation';
      end if;
      return cell.checked_at;
    end if;
    select g.started_at into started from public.games g where g.id = cell.game_id;
    -- Erst nach der Sperre, wie in 20261229170000_confirmations_without_names.sql.
    arrived := clock_timestamp();
    counted := case when phone_time between started and arrived then phone_time else arrived end;
    update public.board_cells b set checked_at = counted, arrived_at = arrived, entry_id = entry
      where b.game_id = cell.game_id and b.user_id = cell.user_id and b.task_id = cell.task_id;
    return counted;
  end
  $$;

-- „Um Bestätigung bitten“ wie bisher, dazu `entry` als Kennung der Anfrage: Dieselbe noch einmal ist kein Fehler, auch
-- wenn sie inzwischen beantwortet ist.
drop function public.request_confirmation(uuid, uuid, timestamptz);
create function public.request_confirmation(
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

-- Seit wann ein Feld mit genau dieser eigenen Datei erledigt ist; leer, wenn sie nicht (mehr) als Beweis gilt.
create function public.own_evidence_since(file text) returns timestamptz
  language sql stable set search_path = '' as $$
    select b.checked_at from public.evidence e
    join public.board_cells b on b.game_id = e.game_id and b.user_id = e.user_id and b.task_id = e.task_id
    where e.path = file and e.user_id = (select auth.uid())
  $$;

-- Wie in 20261230160000_multiple_proofs.sql, dazu zwei Ablehnungen für die Nachfrist: Ersetzen geht nach dem Ende nicht
-- mehr, und auf ein erledigtes Feld kommt kein Foto oder Video dazu, auch wenn der Ersteller das alte entfernt hat.
create or replace function public.add_evidence(
  cell public.board_cells, file text, files text[], seconds int, replaces text, phone_time timestamptz
) returns timestamptz
  language plpgsql volatile set search_path = '' as $$
  declare
    asked public.confirmation_requests;
    current_file text;
    target public.games;
    arrived timestamptz := clock_timestamp();
    counted timestamptz := arrived;
  begin
    select * into asked from public.confirmation_requests r
      where r.game_id = cell.game_id and r.user_id = cell.user_id and r.task_id = cell.task_id;
    if asked.status = 'confirmed' then
      perform public.refuse_if_answered(asked);
    end if;
    select e.path into current_file from public.evidence e
      where e.game_id = cell.game_id and e.user_id = cell.user_id and e.task_id = cell.task_id;
    if current_file = file then
      return cell.checked_at;
    end if;
    select * into target from public.games g where g.id = cell.game_id;
    if replaces is not null and public.game_has_ended(target) then
      raise exception 'game_ended' using errcode = 'check_violation';
    end if;
    if current_file is distinct from replaces or (replaces is null and cell.checked_at is not null)
       or (current_file is not null and public.evidence_bucket(current_file) <> public.evidence_bucket(file)) then
      raise exception 'photo_changed' using errcode = 'check_violation';
    end if;
    if public.evidence_ids(file) is distinct from array[cell.game_id, cell.user_id, cell.task_id]
       or exists (
         select 1 from unnest(files) needed(name) where not exists (
           select 1 from storage.objects o where o.bucket_id = public.evidence_bucket(needed.name) and o.name = needed.name))
    then
      raise exception 'photo_missing' using errcode = 'check_violation';
    end if;
    delete from public.confirmation_requests r where r.id = asked.id;
    insert into public.evidence as e (game_id, user_id, task_id, path, seconds)
      values (cell.game_id, cell.user_id, cell.task_id, file, seconds)
      on conflict (game_id, user_id, task_id)
        do update set path = excluded.path, seconds = excluded.seconds, was_video = false;
    if cell.checked_at is not null then
      return cell.checked_at;
    end if;
    if phone_time between target.started_at and arrived then
      counted := phone_time;
    end if;
    update public.board_cells b set checked_at = counted, arrived_at = arrived
      where b.game_id = cell.game_id and b.user_id = cell.user_id and b.task_id = cell.task_id;
    return counted;
  end
  $$;

-- Wie bisher; ein Foto, das schon gilt, noch einmal zu melden, ist auch nach der Nachfrist kein Fehler.
create or replace function public.add_photo(task uuid, photo text, replaces text default null, phone_time timestamptz default null)
  returns timestamptz
  language plpgsql volatile security definer set search_path = '' as $$
  declare
    since timestamptz := public.own_evidence_since(photo);
    cell public.board_cells;
  begin
    if since is not null then
      return since;
    end if;
    cell := public.own_open_cell(task, array['photo'], 'photo_not_allowed', phone_time);
    if photo ~ '\.(thumb\.jpg|mp4|mov)$' then
      raise exception 'photo_missing' using errcode = 'check_violation';
    end if;
    return public.add_evidence(cell, photo, array[photo], null, replaces, phone_time);
  end
  $$;

-- Wie bisher; ein Video, das schon gilt, noch einmal zu melden, ist auch nach der Nachfrist kein Fehler.
create or replace function public.add_video(
  task uuid, video text, seconds int, replaces text default null, phone_time timestamptz default null
) returns timestamptz
  language plpgsql volatile security definer set search_path = '' as $$
  declare
    since timestamptz := public.own_evidence_since(video);
    cell public.board_cells;
  begin
    if since is not null then
      return since;
    end if;
    cell := public.own_open_cell(task, array['video'], 'video_not_allowed', phone_time);
    if video !~ '\.(mp4|mov)$' then
      raise exception 'photo_missing' using errcode = 'check_violation';
    end if;
    return public.add_evidence(
      cell, video, array[video, split_part(video, '.', 1) || '.thumb.jpg'], seconds, replaces, phone_time);
  end
  $$;

-- Wie bisher, dazu bis zum Ende der Nachfrist. Den Zeitpunkt vom Handy kennt der Speicher nicht; ob die Datei als Beweis
-- gilt, entscheiden add_photo und add_video, und vorher sieht sie niemand. Was nicht gilt, löscht die App wieder.
create or replace function public.may_upload_evidence(path text) returns boolean
  language sql stable security definer set search_path = '' as $$
    select exists (
      select 1 from (select public.evidence_ids(path) as ids) file
      join public.board_cells b on b.game_id = ids[1] and b.user_id = ids[2] and b.task_id = ids[3]
      join public.tasks t on t.id = b.task_id
      join public.games g on g.id = b.game_id
      where ids[2] = (select auth.uid())
        and case when path ~ '\.(thumb\.jpg|mp4|mov)$' then 'video' else 'photo' end = any (t.proof_types)
        and g.started_at is not null and not public.grace_has_ended(g)
    )
  $$;

revoke all on function public.counts_after_end(public.games, timestamptz, timestamptz),
  public.own_open_cell(uuid, text[], text, timestamptz), public.own_evidence_since(text) from public, anon, authenticated;
revoke all on function public.check_cell(uuid, timestamptz, uuid),
  public.request_confirmation(uuid, uuid, timestamptz, uuid) from public, anon;
grant execute on function public.check_cell(uuid, timestamptz, uuid),
  public.request_confirmation(uuid, uuid, timestamptz, uuid) to authenticated;
