-- Video als Nachweis (Issue #10; NAW-02, NAW-03). Es gelten dieselben Regeln wie für Fotos (20261230120000_photos.sql);
-- hier steht nur, was für Videos dazukommt. Zu jedem Video gehört ein Vorschaubild, das die App erzeugt:
--   Video:        Speicher `evidence-videos`, „<Spiel>/<Person>/<Aufgabe>/<Kennung>.mp4“ oder „….mov“ (iPhone)
--   Vorschaubild: Speicher `evidence`, derselbe Name mit „.thumb.jpg“
-- In `evidence.path` steht das Video; das Vorschaubild folgt daraus.

-- Eigener Speicher, damit er selbst nur Videodateien bis 25 MB annimmt (V42) und für Fotos die 5 MB bleiben.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('evidence-videos', 'evidence-videos', false, 26214400, array['video/mp4', 'video/quicktime']);

-- Länge des Videos für die Anzeige („0:20“), wie die App sie meldet; bei Fotos leer. Dass die Datei wirklich so kurz ist,
-- prüft nur die App (bewusst, Protokoll vom 04.12.2026 in #10).
alter table public.evidence add column seconds smallint,
  add constraint evidence_seconds_only_for_videos check (
    case when path ~ '\.(mp4|mov)$' then coalesce(seconds between 0 and 30, false) else seconds is null end);

-- Wie bisher, dazu die Dateien eines Videos.
create or replace function public.evidence_ids(path text) returns uuid[]
  language sql immutable set search_path = '' as $$
    select case
      when path ~ '^([0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/){3}[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(jpg|thumb\.jpg|mp4|mov)$'
        then (string_to_array(split_part(path, '.', 1), '/'))[1:3]::uuid[]
    end
  $$;

-- In welchen Speicher eine Datei gehört.
create function public.evidence_bucket(path text) returns text
  language sql immutable set search_path = '' as $$
    select case when path ~ '\.(mp4|mov)$' then 'evidence-videos' else 'evidence' end
  $$;

-- Der Beweis, zu dem eine Datei gehört: bei einem Vorschaubild das Video, sonst die Datei selbst.
create function public.evidence_of_file(path text) returns text[]
  language sql immutable set search_path = '' as $$
    select case
      when path like '%.thumb.jpg' then array[split_part(path, '.', 1) || '.mp4', split_part(path, '.', 1) || '.mov']
      else array[path]
    end
  $$;

-- Wie bisher, dazu: Videos und ihre Vorschaubilder nur zu Aufgaben, die genau ein Video verlangen, Fotos nur zu denen mit
-- genau einem Foto (V41).
create or replace function public.may_upload_evidence(path text) returns boolean
  language sql stable security definer set search_path = '' as $$
    select exists (
      select 1 from (select public.evidence_ids(path) as ids) file
      join public.board_cells b on b.game_id = ids[1] and b.user_id = ids[2] and b.task_id = ids[3]
      join public.tasks t on t.id = b.task_id
      join public.games g on g.id = b.game_id
      where ids[2] = (select auth.uid())
        and t.proof_types = array[case when path ~ '\.(thumb\.jpg|mp4|mov)$' then 'video' else 'photo' end]
        and g.started_at is not null and not public.game_has_ended(g)
    )
  $$;

-- Wie bisher; ein Vorschaubild sieht, wer das Video sehen darf (V38).
create or replace function public.may_see_evidence(path text) returns boolean
  language sql stable security definer set search_path = '' as $$
    select exists (
      select 1 from public.evidence e
      where e.path = any (public.evidence_of_file(may_see_evidence.path)) and public.is_player(e.game_id)
    )
  $$;

-- Wie bisher; auch ein Vorschaubild ist geschützt, solange sein Video gilt (V39).
create or replace function public.may_delete_evidence(path text) returns boolean
  language sql stable security definer set search_path = '' as $$
    select not exists (
      select 1 from public.evidence e where e.path = any (public.evidence_of_file(may_delete_evidence.path))
    ) and exists (
      select 1 from (select public.evidence_ids(path) as ids) file
      where ids is not null and (
        ids[2] = (select auth.uid())
        or exists (select 1 from public.games g where g.id = ids[1] and g.creator_id = (select auth.uid()))
        or public.is_abandoned_evidence(ids))
    )
  $$;

-- Dieselben drei Regeln wie bisher, jetzt für beide Speicher; jede Datei nur in ihrem.
drop policy "Mitspieler laden Fotos zu ihren Feldern hoch" on storage.objects;
drop policy "Mitspieler sehen die Dateien ihres Spiels" on storage.objects;
drop policy "Freigegebene Dateien löschen" on storage.objects;

create policy "Mitspieler laden Beweise zu ihren Feldern hoch" on storage.objects
  for insert to authenticated with check (
    bucket_id in ('evidence', 'evidence-videos') and bucket_id = public.evidence_bucket(name)
    and public.may_upload_evidence(name) and coalesce(storage.operation(), '') not like '%sign_upload_url');

create policy "Mitspieler sehen die Dateien ihres Spiels" on storage.objects
  for select to authenticated using (
    bucket_id in ('evidence', 'evidence-videos') and (
      public.may_see_evidence(name)
      or (storage.operation() like '%object.delete%' and public.may_delete_evidence(name))));

create policy "Freigegebene Dateien löschen" on storage.objects
  for delete to authenticated using (
    bucket_id in ('evidence', 'evidence-videos') and public.may_delete_evidence(name));

-- Der gemeinsame Teil von add_photo und add_video, unverändert aus add_photo übernommen (dort erklärt). `files` sind alle
-- Dateien, die im Speicher liegen müssen; `seconds` ist die Länge eines Videos.
create function public.add_evidence(
  cell public.board_cells, file text, files text[], seconds int, replaces text, phone_time timestamptz
) returns timestamptz
  language plpgsql volatile set search_path = '' as $$
  declare
    current_file text;
    started timestamptz;
    arrived timestamptz := clock_timestamp();
    counted timestamptz := arrived;
  begin
    select e.path into current_file from public.evidence e
      where e.game_id = cell.game_id and e.user_id = cell.user_id and e.task_id = cell.task_id;
    if current_file = file then
      return cell.checked_at;
    end if;
    if current_file is distinct from replaces then
      raise exception 'photo_changed' using errcode = 'check_violation';
    end if;
    if public.evidence_ids(file) is distinct from array[cell.game_id, cell.user_id, cell.task_id]
       or exists (
         select 1 from unnest(files) needed(name) where not exists (
           select 1 from storage.objects o where o.bucket_id = public.evidence_bucket(needed.name) and o.name = needed.name))
    then
      raise exception 'photo_missing' using errcode = 'check_violation';
    end if;
    insert into public.evidence as e (game_id, user_id, task_id, path, seconds)
      values (cell.game_id, cell.user_id, cell.task_id, file, seconds)
      on conflict (game_id, user_id, task_id) do update set path = excluded.path, seconds = excluded.seconds;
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

-- „Foto hinzufügen“ und „Foto ersetzen“, wie bisher; nur Fotos, keine Dateien eines Videos (V41).
create or replace function public.add_photo(task uuid, photo text, replaces text default null, phone_time timestamptz default null)
  returns timestamptz
  language plpgsql volatile security definer set search_path = '' as $$
  declare
    cell public.board_cells := public.own_open_cell(task, array['photo'], 'photo_not_allowed');
  begin
    if photo ~ '\.(thumb\.jpg|mp4|mov)$' then
      raise exception 'photo_missing' using errcode = 'check_violation';
    end if;
    return public.add_evidence(cell, photo, array[photo], null, replaces, phone_time);
  end
  $$;

-- Video hinzufügen und ersetzen (S39–S43), nachdem Video und Vorschaubild im Speicher liegen.
create function public.add_video(
  task uuid, video text, seconds int, replaces text default null, phone_time timestamptz default null
) returns timestamptz
  language plpgsql volatile security definer set search_path = '' as $$
  declare
    cell public.board_cells := public.own_open_cell(task, array['video'], 'video_not_allowed');
  begin
    if video !~ '\.(mp4|mov)$' then
      raise exception 'photo_missing' using errcode = 'check_violation';
    end if;
    return public.add_evidence(
      cell, video, array[video, split_part(video, '.', 1) || '.thumb.jpg'], seconds, replaces, phone_time);
  end
  $$;

-- Wie bisher, gilt genauso für Videos (S44–S46); mit dem Pfad geht die Länge.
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
      update public.evidence e set path = null, seconds = null where e.path = photo;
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

-- Wie bisher, jetzt aus beiden Speichern (G30, G32, S62, S63).
create or replace function public.evidence_leftovers() returns setof text
  language sql stable security definer set search_path = '' as $$
    select o.name from storage.objects o cross join lateral (select public.evidence_ids(o.name) as ids) file
    where o.bucket_id in ('evidence', 'evidence-videos') and public.may_delete_evidence(o.name)
      and (o.created_at < now() - interval '1 hour'
           or not exists (select 1 from public.players p where p.game_id = ids[1] and p.user_id = ids[2]))
    order by o.name limit 1000
  $$;

-- Der Verlauf wie bisher, dazu `seconds`: Ist es gesetzt, ist `photo` ein Video dieser Länge.
drop function public.game_feed(uuid, timestamptz, text, int);
create function public.game_feed(
  game uuid, before_time timestamptz default null, before_key text default null, amount int default 20
) returns table (kind text, entry_key text, happened_at timestamptz, user_id uuid, player_name text, task_text text,
                 confirmed boolean, confirmed_by text, photo text, seconds smallint)
  language sql stable security definer set search_path = '' as $$
    with target as (
      select g.id from public.games g where g.id = game and g.started_at is not null and public.is_player(g.id)
    ),
    entries as (
      select 'cell' as kind, '1-' || b.user_id || '-' || b.task_id as entry_key, b.checked_at as happened_at, b.user_id,
        t.text as task_text, coalesce(r.status = 'confirmed', false) as confirmed, answerer.display_name as confirmed_by,
        e.path as photo, e.seconds
      from target join public.board_cells b on b.game_id = target.id and b.checked_at is not null
      join public.tasks t on t.id = b.task_id
      left join public.evidence e on e.game_id = b.game_id and e.user_id = b.user_id and e.task_id = b.task_id
      left join public.confirmation_requests r
        on r.game_id = b.game_id and r.user_id = b.user_id and r.task_id = b.task_id
      left join public.profiles answerer on answerer.id = r.answered_by
      union all
      select 'bingo', '2-' || l.user_id || '-' || row_number() over (partition by l.user_id, l.checked_at), l.checked_at,
        l.user_id, null, false, null, null, null
      from target cross join lateral public.full_lines(target.id) l
    )
    select e.kind, e.entry_key, e.happened_at, e.user_id, pr.display_name, e.task_text, e.confirmed, e.confirmed_by, e.photo,
      e.seconds
    from entries e left join public.profiles pr on pr.id = e.user_id
    where before_time is null or (e.happened_at, e.entry_key collate "C") < (before_time, before_key collate "C")
    order by e.happened_at desc, e.entry_key collate "C" desc
    limit least(greatest(amount, 1), 200)
  $$;

revoke all on function public.evidence_of_file(text),
  public.add_evidence(public.board_cells, text, text[], int, text, timestamptz) from public, anon, authenticated;
revoke all on function public.evidence_bucket(text), public.add_video(uuid, text, int, text, timestamptz),
  public.game_feed(uuid, timestamptz, text, int) from public, anon;
grant execute on function public.evidence_bucket(text), public.add_video(uuid, text, int, text, timestamptz),
  public.game_feed(uuid, timestamptz, text, int) to authenticated;
