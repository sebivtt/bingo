-- Foto als Nachweis und Verlauf (Issue #9; NAW-01, NAW-03, NAW-05). Rechte prüfen Datenbank und Speicher selbst
-- (CONTRIBUTING.md, Abschnitt 4): Hochladen kann man nur fürs eigene Feld mit Nachweis „Foto“ und nur, solange das Spiel
-- läuft; ansehen dürfen es die Mitspieler; löschen dürfen es, wer es hochgeladen hat, und der Ersteller.

-- Nicht öffentlicher Speicher für Beweise. Die App verkleinert vorher und schickt JPEG; ein Foto mit 1600 Pixeln bleibt
-- weit unter 5 MB. Videos kommen mit #10.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('evidence', 'evidence', false, 5242880, array['image/jpeg']);

-- Das Foto zu einem Feld auf dem Brett eines Mitspielers, höchstens eins. `path` ist die Datei im Speicher. Ohne `path`:
-- Der Ersteller hat das Foto entfernt; das sieht nur, wer es hochgeladen hat (S34). Hängt am Feld und geht beim
-- Entfernen und Austreten mit ihm weg (docs/entscheidungen.md, 2026-12-05, #37). Die Datei selbst löscht die App.
create table public.evidence (
  game_id uuid not null,
  user_id uuid not null,
  task_id uuid not null,
  path text unique,
  primary key (game_id, user_id, task_id),
  foreign key (game_id, user_id, task_id) references public.board_cells (game_id, user_id, task_id) on delete cascade
);

alter table public.evidence enable row level security;

create policy "Mitspieler sehen die Fotos ihres Spiels" on public.evidence
  for select to authenticated using (
    (path is not null or user_id = (select auth.uid())) and (select public.is_player(game_id)));

-- Ändern nur über die Funktionen unten; was nicht ausdrücklich erlaubt ist, ist verboten (V34).
revoke all on public.evidence from anon, authenticated;
grant select on public.evidence to authenticated;
-- Für Verwaltung und Tests; dieser Schlüssel steht nie in der App (docs/betrieb.md, „Zugangsschlüssel“).
grant select, insert, update, delete on public.evidence to service_role;

-- Spiel, Person und Aufgabe aus dem Pfad einer Datei: „<Spiel>/<Person>/<Aufgabe>/<Kennung>.jpg“. Jeder andere Pfad
-- liefert nichts und ist damit nirgends erlaubt (V37).
create function public.evidence_ids(path text) returns uuid[]
  language sql immutable set search_path = '' as $$
    select case
      when path ~ '^([0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/){3}[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.jpg$'
        then (string_to_array(split_part(path, '.', 1), '/'))[1:3]::uuid[]
    end
  $$;

-- Ob die angemeldete Person diese Datei hochladen darf: unter eigenem Namen, im laufenden Spiel, zu einer Aufgabe ihres
-- Bretts, die genau ein Foto verlangt (V35–V37). Mehrere erlaubte Nachweise kommen mit #50.
create function public.may_upload_evidence(path text) returns boolean
  language sql stable security definer set search_path = '' as $$
    select exists (
      select 1 from (select public.evidence_ids(path) as ids) file
      join public.board_cells b on b.game_id = ids[1] and b.user_id = ids[2] and b.task_id = ids[3]
      join public.tasks t on t.id = b.task_id
      join public.games g on g.id = b.game_id
      where ids[2] = (select auth.uid()) and t.proof_types = array['photo']
        and g.started_at is not null and not public.game_has_ended(g)
    )
  $$;

-- Ob die angemeldete Person diese Datei ansehen darf: ein gültiges Foto aus einem Spiel, in dem sie mitspielt (V33).
create function public.may_see_evidence(path text) returns boolean
  language sql stable security definer set search_path = '' as $$
    select exists (
      select 1 from public.evidence e where e.path = may_see_evidence.path and public.is_player(e.game_id)
    )
  $$;

-- Ob die Datei niemandem mehr gehört: Das Konto oder das ganze Spiel ist gelöscht (S60, S61).
create function public.is_abandoned_evidence(ids uuid[]) returns boolean
  language sql stable security definer set search_path = '' as $$
    select not exists (select 1 from public.games g where g.id = ids[1])
      or not exists (select 1 from auth.users u where u.id = ids[2])
  $$;

-- Ob die angemeldete Person diese Datei aus dem Speicher löschen darf. Nie, solange sie als Foto gilt; erst remove_photo
-- oder add_photo geben sie frei. Danach dürfen es, wer sie hochgeladen hat, und der Ersteller. Dateien aus gelöschten
-- Konten und Spielen darf jede angemeldete Person löschen, weil sonst niemand mehr da ist, der es dürfte.
create function public.may_delete_evidence(path text) returns boolean
  language sql stable security definer set search_path = '' as $$
    select not exists (select 1 from public.evidence e where e.path = may_delete_evidence.path) and exists (
      select 1 from (select public.evidence_ids(path) as ids) file
      where ids is not null and (
        ids[2] = (select auth.uid())
        or exists (select 1 from public.games g where g.id = ids[1] and g.creator_id = (select auth.uid()))
        or public.is_abandoned_evidence(ids))
    )
  $$;

-- Ein Link zum späteren Hochladen gälte noch, wenn das Spiel schon vorbei ist; deshalb gibt es keinen (V35).
create policy "Mitspieler laden Fotos zu ihren Feldern hoch" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'evidence' and public.may_upload_evidence(name)
    and coalesce(storage.operation(), '') not like '%sign_upload_url');

-- Zum Löschen muss der Speicher die Datei auch lesen dürfen. Damit niemand freigegebene Fotos noch ansehen kann, gilt das
-- nur für das Löschen selbst.
create policy "Mitspieler sehen die Dateien ihres Spiels" on storage.objects
  for select to authenticated using (
    bucket_id = 'evidence' and (
      public.may_see_evidence(name)
      or (storage.operation() like '%object.delete%' and public.may_delete_evidence(name))));

create policy "Freigegebene Dateien löschen" on storage.objects
  for delete to authenticated using (bucket_id = 'evidence' and public.may_delete_evidence(name));

-- „Foto hinzufügen“ und „Foto ersetzen“ (S30–S32), nachdem die Datei im Speicher liegt. `replaces` ist das Foto, das man
-- dabei vor sich hat; ist es inzwischen ein anderes oder weg, zählt, was zuerst kam (G22). Beim Ersetzen bleiben Haken
-- und Zeitpunkt. Dieselbe Datei noch einmal (Antwort verloren) ändert nichts. Der Zeitpunkt folgt denselben Regeln wie
-- beim Abhaken (#7, V24). Liefert ihn.
create function public.add_photo(task uuid, photo text, replaces text default null, phone_time timestamptz default null)
  returns timestamptz
  language plpgsql volatile security definer set search_path = '' as $$
  declare
    cell public.board_cells := public.own_open_cell(task, array['photo'], 'photo_not_allowed');
    current_photo text;
    started timestamptz;
    arrived timestamptz := clock_timestamp();
    counted timestamptz := arrived;
  begin
    select e.path into current_photo from public.evidence e
      where e.game_id = cell.game_id and e.user_id = cell.user_id and e.task_id = cell.task_id;
    if current_photo = photo then
      return cell.checked_at;
    end if;
    if current_photo is distinct from replaces then
      raise exception 'photo_changed' using errcode = 'check_violation';
    end if;
    if public.evidence_ids(photo) is distinct from array[cell.game_id, cell.user_id, cell.task_id]
       or not exists (select 1 from storage.objects o where o.bucket_id = 'evidence' and o.name = photo) then
      raise exception 'photo_missing' using errcode = 'check_violation';
    end if;
    insert into public.evidence as e (game_id, user_id, task_id, path)
      values (cell.game_id, cell.user_id, cell.task_id, photo)
      on conflict (game_id, user_id, task_id) do update set path = excluded.path;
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

-- „Doch nicht erledigt“ und „Foto löschen“ für das eigene Foto, „Foto entfernen“ für den Ersteller (S33–S35): Das Feld
-- ist wieder offen; nach dem Spielende bleibt es erledigt. Danach darf die Datei aus dem Speicher. Sperrt Spiel und Feld
-- in derselben Reihenfolge wie own_open_cell und sieht danach noch einmal nach (G22).
create function public.remove_photo(photo text) returns void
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
      update public.evidence e set path = null where e.path = photo;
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

-- Dateien, die zu keinem Foto mehr gehören und die die angemeldete Person löschen darf; die App löscht sie beim Öffnen
-- (G20, G23, G44, S60, S61). So bleibt nichts liegen, wenn das Löschen nach einem Tipp im Funkloch scheitert, jemand
-- entfernt oder ein Konto gelöscht wird. Spielt die Person noch mit, erst nach einer Stunde: Vorher kann es ein Foto
-- sein, das gerade hochlädt.
create function public.evidence_leftovers() returns setof text
  language sql stable security definer set search_path = '' as $$
    select o.name from storage.objects o cross join lateral (select public.evidence_ids(o.name) as ids) file
    where o.bucket_id = 'evidence' and public.may_delete_evidence(o.name)
      and (o.created_at < now() - interval '1 hour'
           or not exists (select 1 from public.players p where p.game_id = ids[1] and p.user_id = ids[2]))
    order by o.name limit 1000
  $$;

-- Der Verlauf (S36, NAW-05): alle erledigten Felder und Bingos eines Spiels, neueste zuerst, `amount` auf einmal. Weiter
-- geht es ab Zeitpunkt und Schlüssel des letzten Eintrags; so verschiebt ein neuer Eintrag nichts (G24). Ein Bingo steht
-- über dem Haken, der es geschlossen hat. Wer bestätigt hat, sehen hier alle Mitspieler (Wortlaut in #9). Prüft selbst
-- und einmal, ob die aufrufende Person mitspielt; sonst kommt nichts (V33).
create function public.game_feed(
  game uuid, before_time timestamptz default null, before_key text default null, amount int default 20
) returns table (kind text, entry_key text, happened_at timestamptz, user_id uuid, player_name text, task_text text,
                 confirmed boolean, confirmed_by text, photo text)
  language sql stable security definer set search_path = '' as $$
    with target as (
      select g.id from public.games g where g.id = game and g.started_at is not null and public.is_player(g.id)
    ),
    entries as (
      select 'cell' as kind, '1-' || b.user_id || '-' || b.task_id as entry_key, b.checked_at as happened_at, b.user_id,
        t.text as task_text, coalesce(r.status = 'confirmed', false) as confirmed, answerer.display_name as confirmed_by,
        e.path as photo
      from target join public.board_cells b on b.game_id = target.id and b.checked_at is not null
      join public.tasks t on t.id = b.task_id
      left join public.evidence e on e.game_id = b.game_id and e.user_id = b.user_id and e.task_id = b.task_id
      left join public.confirmation_requests r
        on r.game_id = b.game_id and r.user_id = b.user_id and r.task_id = b.task_id
      left join public.profiles answerer on answerer.id = r.answered_by
      union all
      select 'bingo', '2-' || l.user_id || '-' || row_number() over (partition by l.user_id, l.checked_at), l.checked_at,
        l.user_id, null, false, null, null
      from target cross join lateral public.full_lines(target.id) l
    )
    select e.kind, e.entry_key, e.happened_at, e.user_id, pr.display_name, e.task_text, e.confirmed, e.confirmed_by, e.photo
    from entries e left join public.profiles pr on pr.id = e.user_id
    where before_time is null or (e.happened_at, e.entry_key collate "C") < (before_time, before_key collate "C")
    order by e.happened_at desc, e.entry_key collate "C" desc
    limit least(greatest(amount, 1), 200)
  $$;

revoke all on function public.evidence_ids(text), public.is_abandoned_evidence(uuid[]) from public, anon, authenticated;
revoke all on function public.may_upload_evidence(text), public.may_see_evidence(text), public.may_delete_evidence(text),
  public.add_photo(uuid, text, text, timestamptz), public.remove_photo(text), public.evidence_leftovers(),
  public.game_feed(uuid, timestamptz, text, int) from public, anon;
grant execute on function public.may_upload_evidence(text), public.may_see_evidence(text),
  public.may_delete_evidence(text), public.add_photo(uuid, text, text, timestamptz), public.remove_photo(text),
  public.evidence_leftovers(), public.game_feed(uuid, timestamptz, text, int) to authenticated;
