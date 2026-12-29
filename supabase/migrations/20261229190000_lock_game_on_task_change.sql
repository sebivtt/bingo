-- Gleichzeitig auf zwei Geräten (Issue #58). Bisher las der Trigger das Spiel, ohne es zu sperren. Lief auf dem zweiten
-- Gerät gerade eine Änderung am Spiel, sah er noch den alten Stand: Eine Aufgabe landete auf einem Feld, das beim
-- Verkleinern wegfiel, oder ein Mitspieler bekam beim Start das Brett mit der Anordnung vor dem Tausch. Mit „for share“
-- kommt eins nach dem anderen: Entweder wartet die Aufgabe auf das Spiel und wird dann am neuen Stand geprüft, oder
-- Verkleinern und Starten warten auf die Aufgabe und nehmen sie mit. Mehrere Aufgaben eines Spiels lassen sich weiter
-- gleichzeitig ändern. Treffen sich beide genau in der Mitte, bricht die Datenbank eins von beiden ab, wie beim Leeren
-- (20261206140000_tasks_clear_while_starting.sql); ein halber Stand bleibt nie.
--
-- Anders als dort mit den Rechten der Person, die ändert: Aufgaben ändert nur der Ersteller, und der darf sein Spiel
-- sperren. Fremde sperren so kein Spiel; ihre Änderung lehnt die Zugriffsregel ab.
-- Sonst unverändert aus 20261229150000_bingo.sql.
create or replace function public.check_task_change() returns trigger
  language plpgsql set search_path = '' as $$
  declare
    game public.games;
  begin
    select * into game from public.games g where g.id = new.game_id for share;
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

-- Aufgaben, die vor dieser Korrektur neben das Brett geraten sind, kommen unter „Nicht mehr auf dem Brett“ (G6). Nur
-- vor dem Start; an laufenden und beendeten Spielen ändert sich nichts.
update public.tasks t set row_index = null, column_index = null
  from public.games g
  where g.id = t.game_id and g.started_at is null and t.row_index is not null
    and (t.row_index >= g.size or t.column_index >= g.size
         or (g.free_cell and t.row_index = g.size / 2 and t.column_index = g.size / 2));
