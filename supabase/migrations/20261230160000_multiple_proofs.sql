-- Abhaken bei mehreren erlaubten Nachweisen (Issue #50; BRT-04, SPL-02). Einer der erlaubten genügt, und ein erledigtes
-- Feld hat genau einen Weg: Es hat nie zugleich ein Foto oder Video und eine Anfrage. Dafür sorgen die Funktionen unten;
-- jede sperrt zuerst das Feld (own_open_cell, lock_request), deshalb zählt bei zweien gleichzeitig, was zuerst ankommt.

-- Der Hinweis „Tom hat dein Foto entfernt.“ muss wissen, ob es ein Foto oder Video war; bisher ergab sich das aus dem
-- einzigen erlaubten Nachweis des Felds. Nur bei Einträgen ohne Datei gesetzt; die sieht nur, wer hochgeladen hat.
alter table public.evidence add column was_video boolean not null default false,
  add constraint evidence_was_video_only_when_removed check (path is null or not was_video);
update public.evidence e set was_video = true from public.tasks t
  where t.id = e.task_id and e.path is null and t.proof_types = array['video'];

-- Wie bisher, nur reicht es jetzt, wenn einer der erlaubten Nachweise des Felds passt.
create or replace function public.own_open_cell(task uuid, allowed text[], refusal text) returns public.board_cells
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

-- Wie bisher, nur muss der Nachweis bloß einer der erlaubten sein (M10).
create or replace function public.may_upload_evidence(path text) returns boolean
  language sql stable security definer set search_path = '' as $$
    select exists (
      select 1 from (select public.evidence_ids(path) as ids) file
      join public.board_cells b on b.game_id = ids[1] and b.user_id = ids[2] and b.task_id = ids[3]
      join public.tasks t on t.id = b.task_id
      join public.games g on g.id = b.game_id
      where ids[2] = (select auth.uid())
        and case when path ~ '\.(thumb\.jpg|mp4|mov)$' then 'video' else 'photo' end = any (t.proof_types)
        and g.started_at is not null and not public.game_has_ended(g)
    )
  $$;

-- Lehnt ab, wenn das Feld schon mit Foto oder Video erledigt ist, z. B. auf dem zweiten Handy: Erst muss die Datei weg
-- (remove_photo), sonst bliebe sie ohne Haken liegen (M12) oder das Feld hätte zwei Wege.
create function public.refuse_if_evidence(cell public.board_cells) returns void
  language plpgsql stable set search_path = '' as $$
  declare
    current_file text;
  begin
    select e.path into current_file from public.evidence e
      where e.game_id = cell.game_id and e.user_id = cell.user_id and e.task_id = cell.task_id;
    if current_file is not null then
      raise exception '%', case when public.evidence_bucket(current_file) = 'evidence-videos' then 'video_changed' else 'photo_changed' end
        using errcode = 'check_violation';
    end if;
  end
  $$;

-- „Doch nicht erledigt“ wie bisher für Felder ohne Nachweis und bestätigte; mit Foto oder Video geht es nur über
-- remove_photo.
create or replace function public.uncheck_cell(task uuid) returns void
  language plpgsql volatile security definer set search_path = '' as $$
  declare
    cell public.board_cells := public.own_open_cell(task, array['none', 'confirmation'], 'proof_required');
  begin
    if cell.checked_at is null then
      return;
    end if;
    perform public.refuse_if_evidence(cell);
    delete from public.confirmation_requests r
      where r.game_id = cell.game_id and r.user_id = cell.user_id and r.task_id = cell.task_id;
    update public.board_cells b set checked_at = null, arrived_at = null
      where b.game_id = cell.game_id and b.user_id = cell.user_id and b.task_id = cell.task_id;
  end
  $$;

-- „Um Bestätigung bitten“ wie bisher, dazu: nicht, wenn das Feld schon mit Foto oder Video erledigt ist; und mit der
-- neuen Anfrage verschwindet der Hinweis, dass der Ersteller das Foto oder Video entfernt hat (M8).
create or replace function public.request_confirmation(task uuid, witness uuid default null, phone_time timestamptz default null)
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
    perform public.refuse_if_evidence(cell);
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
    delete from public.evidence e
      where e.game_id = cell.game_id and e.user_id = cell.user_id and e.task_id = cell.task_id;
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

-- Der gemeinsame Teil von add_photo und add_video wie bisher, dazu: Wurde schon bestätigt, wird abgelehnt, mit dem Namen
-- (M14). Sonst zieht das Foto oder Video eine wartende Anfrage zurück und löscht eine Ablehnung samt Grund (M3–M5);
-- scheitert es vorher, bleibt beides (M16). Ein Foto ersetzt nur ein Foto, ein Video nur ein Video.
create or replace function public.add_evidence(
  cell public.board_cells, file text, files text[], seconds int, replaces text, phone_time timestamptz
) returns timestamptz
  language plpgsql volatile set search_path = '' as $$
  declare
    asked public.confirmation_requests;
    current_file text;
    started timestamptz;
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
    if current_file is distinct from replaces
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
    select g.started_at into started from public.games g where g.id = cell.game_id;
    if phone_time between started and arrived then
      counted := phone_time;
    end if;
    update public.board_cells b set checked_at = counted, arrived_at = arrived
      where b.game_id = cell.game_id and b.user_id = cell.user_id and b.task_id = cell.task_id;
    return counted;
  end
  $$;

-- Wie bisher; entfernt der Ersteller, merkt sich der Eintrag dazu, ob es ein Video war.
create or replace function public.remove_photo(photo text) returns void
  language plpgsql volatile security definer set search_path = '' as $$
  declare
    ids uuid[] := public.evidence_ids(photo);
    me uuid := (select auth.uid());
    target public.games;
  begin
    select g.* into target from public.games g where g.id = ids[1] for share;
    if target.id is null or not public.is_player(target.id) or me not in (ids[2], target.creator_id) then
      raise exception 'not_allowed' using errcode = 'insufficient_privilege';
    end if;
    perform 1 from public.board_cells b
      where b.game_id = ids[1] and b.user_id = ids[2] and b.task_id = ids[3] for update;
    if me = ids[2] then
      delete from public.evidence e where e.path = photo;
    else
      update public.evidence e
        set path = null, seconds = null, was_video = public.evidence_bucket(photo) = 'evidence-videos'
        where e.path = photo;
    end if;
    if not found then
      raise exception 'photo_gone' using errcode = 'check_violation';
    end if;
    if not public.game_has_ended(target) then
      update public.board_cells b set checked_at = null, arrived_at = null
        where b.game_id = ids[1] and b.user_id = ids[2] and b.task_id = ids[3];
    end if;
  end
  $$;

revoke all on function public.refuse_if_evidence(public.board_cells) from public, anon, authenticated;
