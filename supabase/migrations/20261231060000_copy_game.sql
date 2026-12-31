-- Ein Brett als Vorlage für ein neues Spiel kopieren (Issue #13; BRT-07). Rechte prüft die Datenbank selbst
-- (CONTRIBUTING.md, Abschnitt 4): Es kopiert nur, wer im Spiel ist und die Aufgaben sehen darf, nach derselben Regel wie
-- „Ersteller und Mitspieler sehen die Aufgaben“ (20261206130000_boards.sql). Wer kopiert, wird Ersteller der Kopie.

-- Läuft als eine Transaktion: Die Kopie entsteht ganz oder gar nicht. Die Kennung `copy` erzeugt die App und behält sie
-- bei Wiederholungen; eine zweite Kopie scheitert dann an der schon vergebenen Kennung (G54), wie beim Anlegen.
-- „security definer“, weil der Ersteller nach dem Start die Aufgaben unter „Nicht mehr auf dem Brett“ selbst nicht mehr
-- lesen darf, sie aber in seine Kopie mitnimmt (S82). Andere Mitspieler sehen diese Liste nie und bekommen sie auch hier
-- nicht (V62). Mitspieler, Bretter, Beweise, Einladung und Enddatum bleiben zurück, weil nur das Folgende übernommen wird.
create function public.copy_game(game uuid, copy uuid, new_title text) returns void
  language plpgsql volatile security definer set search_path = '' as $$
  declare
    me uuid := (select auth.uid());
    source public.games;
  begin
    -- Die Sperre wartet ab, wenn der Ersteller gerade verkleinert oder jemanden entfernt; danach gilt der neue Stand.
    select * into source from public.games g where g.id = game for share;
    if source.id is null or not public.is_player(source.id) or not (
      source.creator_id = me or source.started_at is not null or source.tasks_visible_before_start
    ) then
      raise exception 'not_allowed' using errcode = 'insufficient_privilege';
    end if;
    insert into public.games
        (id, creator_id, title, size, free_cell, shuffle_per_player, tasks_visible_before_start, default_proof_types)
      values (copy, me, new_title, source.size, source.free_cell, source.shuffle_per_player,
        source.tasks_visible_before_start, source.default_proof_types);
    insert into public.tasks (game_id, row_index, column_index, text, keyword, proof_types)
      select copy, t.row_index, t.column_index, t.text, t.keyword, t.proof_types
      from public.tasks t
      where t.game_id = source.id and (t.row_index is not null or source.creator_id = me);
  end
  $$;

revoke all on function public.copy_game(uuid, uuid, text) from public, anon;
grant execute on function public.copy_game(uuid, uuid, text) to authenticated;
