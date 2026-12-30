-- Fotos und Videos 30 Tage nach dem Spielende löschen (Issue #43; NAW-06). Der nächtliche Ablauf
-- (.github/workflows/loeschen.yml) ruft expire_evidence auf und löscht danach die Dateien über den Speicher; die Datenbank
-- selbst kann Dateien nicht löschen. Warum so: docs/entscheidungen.md, 2026-12-31 „Fotos und Videos löschen (#43)“.

-- Nach der Frist gelöscht, im Unterschied zu „vom Ersteller entfernt“ (auch ohne `path`): Das sehen alle Mitspieler.
-- Ob es ein Foto oder Video war, sagt dann `was_video`.
alter table public.evidence add column expired boolean not null default false,
  add constraint evidence_expired_only_without_file check (path is null or not expired);

drop policy "Mitspieler sehen die Fotos ihres Spiels" on public.evidence;
create policy "Mitspieler sehen die Fotos ihres Spiels" on public.evidence
  for select to authenticated using (
    (path is not null or expired or user_id = (select auth.uid())) and (select public.is_player(game_id)));

-- Der letzte Tag, an dem die Fotos und Videos eines Spiels da sind: der 30. nach dem Spielende, nach deutscher Zeit (S64,
-- G51). Leer, solange das Spiel nicht beendet ist (G48). Die einzige Stelle für diese Frist.
create function public.evidence_last_day(target public.games) returns date
  language sql stable set search_path = '' as $$
    select case when public.game_has_ended(target)
      then coalesce((target.ended_at at time zone 'Europe/Berlin')::date, target.ends_on) + 30 end
  $$;

-- Für den Hinweis im Spiel und in „Meine Spiele“ (S64): die eigenen beendeten Spiele, in denen es noch Fotos oder Videos
-- gibt (G47), mit ihrem letzten Tag; danach nicht mehr.
create function public.evidence_deadlines() returns table (game_id uuid, last_day date)
  language sql stable security definer set search_path = '' as $$
    select g.id, public.evidence_last_day(g)
    from public.players me join public.games g on g.id = me.game_id
    where me.user_id = (select auth.uid()) and public.evidence_last_day(g) >= public.berlin_today()
      and exists (select 1 from public.evidence e where e.game_id = g.id and e.path is not null)
  $$;

-- Für den nächtlichen Ablauf: Nimmt den Beweisen aller Spiele, deren Frist um ist, ihre Datei und nennt alles, was von
-- diesen Spielen im Speicher liegt, auch Reste. Ab da sieht die Dateien niemand mehr (V51). Dateien, die beim letzten Mal
-- liegen blieben, nennt sie wieder (G49); ist nichts mehr da, nichts.
create function public.expire_evidence() returns table (bucket text, name text)
  language plpgsql volatile set search_path = '' as $$
  begin
    update public.evidence e
      set path = null, seconds = null, expired = true, was_video = public.evidence_bucket(e.path) = 'evidence-videos'
      from public.games g
      where g.id = e.game_id and e.path is not null and public.berlin_today() > public.evidence_last_day(g);
    return query
      select o.bucket_id, o.name from storage.objects o
      join public.games g on g.id = (public.evidence_ids(o.name))[1]
      where o.bucket_id in ('evidence', 'evidence-videos') and public.berlin_today() > public.evidence_last_day(g)
      order by o.bucket_id, o.name;
  end
  $$;

-- Ob eine Datei nach der Frist gelöscht werden darf: Das Spiel ist über die Frist, und sie gilt nicht mehr als Beweis.
create function public.may_delete_expired(path text) returns boolean
  language sql stable security definer set search_path = '' as $$
    select exists (
      select 1 from public.games g
      where g.id = (public.evidence_ids(path))[1] and public.berlin_today() > public.evidence_last_day(g)
    ) and not exists (
      select 1 from public.evidence e where e.path = any (public.evidence_of_file(may_delete_expired.path))
    )
  $$;

-- Der nächtliche Ablauf löscht ohne Anmeldung, damit er keinen geheimen Schlüssel braucht, der alle Rechte hätte. Löschen
-- lässt sich so nur, was ohnehin weg muss; ansehen lässt sich damit nichts (wie bei „Freigegebene Dateien löschen“).
create policy "Abgelaufene Dateien zum Löschen finden" on storage.objects
  for select to anon using (
    bucket_id in ('evidence', 'evidence-videos') and storage.operation() like '%object.delete%'
    and public.may_delete_expired(name));
create policy "Abgelaufene Dateien löschen" on storage.objects
  for delete to anon using (bucket_id in ('evidence', 'evidence-videos') and public.may_delete_expired(name));

-- Der Verlauf wie in 20261230150000_videos.sql, dazu `expired`: „photo“ oder „video“, wenn es nach der Frist gelöscht ist.
drop function public.game_feed(uuid, timestamptz, text, int);
create function public.game_feed(
  game uuid, before_time timestamptz default null, before_key text default null, amount int default 20
) returns table (kind text, entry_key text, happened_at timestamptz, user_id uuid, player_name text, task_text text,
                 confirmed boolean, confirmed_by text, photo text, seconds smallint, expired text)
  language sql stable security definer set search_path = '' as $$
    with target as (
      select g.id from public.games g where g.id = game and g.started_at is not null and public.is_player(g.id)
    ),
    entries as (
      select 'cell' as kind, '1-' || b.user_id || '-' || b.task_id as entry_key, b.checked_at as happened_at, b.user_id,
        t.text as task_text, coalesce(r.status = 'confirmed', false) as confirmed, answerer.display_name as confirmed_by,
        e.path as photo, e.seconds, case when e.expired then case when e.was_video then 'video' else 'photo' end end as expired
      from target join public.board_cells b on b.game_id = target.id and b.checked_at is not null
      join public.tasks t on t.id = b.task_id
      left join public.evidence e on e.game_id = b.game_id and e.user_id = b.user_id and e.task_id = b.task_id
      left join public.confirmation_requests r
        on r.game_id = b.game_id and r.user_id = b.user_id and r.task_id = b.task_id
      left join public.profiles answerer on answerer.id = r.answered_by
      union all
      select 'bingo', '2-' || l.user_id || '-' || row_number() over (partition by l.user_id, l.checked_at), l.checked_at,
        l.user_id, null, false, null, null, null, null
      from target cross join lateral public.full_lines(target.id) l
    )
    select e.kind, e.entry_key, e.happened_at, e.user_id, pr.display_name, e.task_text, e.confirmed, e.confirmed_by, e.photo,
      e.seconds, e.expired
    from entries e left join public.profiles pr on pr.id = e.user_id
    where before_time is null or (e.happened_at, e.entry_key collate "C") < (before_time, before_key collate "C")
    order by e.happened_at desc, e.entry_key collate "C" desc
    limit least(greatest(amount, 1), 200)
  $$;

revoke all on function public.evidence_last_day(public.games), public.expire_evidence()
  from public, anon, authenticated, service_role;
revoke all on function public.evidence_deadlines(), public.game_feed(uuid, timestamptz, text, int) from public, anon;
grant execute on function public.evidence_deadlines(), public.game_feed(uuid, timestamptz, text, int) to authenticated;
revoke all on function public.may_delete_expired(text) from public, authenticated;
grant execute on function public.may_delete_expired(text) to anon;
