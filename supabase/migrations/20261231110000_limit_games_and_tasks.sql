-- Obergrenzen gegen eine volle Datenbank (Issue #57): höchstens 50 selbst angelegte Spiele je Konto und 200 Aufgaben je
-- Spiel. Ohne sie könnte ein einziges Konto an der App vorbei den Speicher füllen, und niemand könnte mehr etwas
-- speichern. Gezählt wird, was es noch gibt, auch beendete und kopierte Spiele und Aufgaben unter „Nicht mehr auf dem
-- Brett“. Die Trigger zählen nur beim Anlegen: Was schon über der Grenze liegt, bleibt und lässt sich ändern und löschen.
-- Beim Zurückspielen einer Sicherung ruhen sie (scripts/restore-backup.ts).
--
-- Je Zeile und nicht je Anfrage, damit eine Anfrage mit Tausenden Zeilen an der Grenze abbricht, statt erst alles zu
-- schreiben; auch die Zeilen derselben Anfrage zählen schon mit. Die Sperre lässt gleichzeitiges Anlegen nacheinander
-- laufen, sonst zählten zwei Geräte beide den alten Stand (G135). Sie gilt nur je Konto bzw. Spiel.
--
-- Mit den Rechten der Person, die anlegt: Wer ein Spiel nicht sehen darf, erfährt so auch nicht, dass es voll ist.
-- Die Meldungen sind fest, damit die App sie erkennt (src/lib/games.ts).
create function public.check_game_limit() returns trigger
  language plpgsql set search_path = '' as $$
  begin
    perform pg_advisory_xact_lock(hashtextextended(new.creator_id::text, 57));
    if (select count(*) from public.games g where g.creator_id = new.creator_id) >= 50 then
      raise exception 'too_many_games' using errcode = 'check_violation';
    end if;
    return new;
  end
  $$;

create trigger games_check_limit before insert on public.games
  for each row execute function public.check_game_limit();

create function public.check_task_limit() returns trigger
  language plpgsql set search_path = '' as $$
  begin
    perform pg_advisory_xact_lock(hashtextextended(new.game_id::text, 57));
    if (select count(*) from public.tasks t where t.game_id = new.game_id) >= 200 then
      raise exception 'too_many_tasks' using errcode = 'check_violation';
    end if;
    return new;
  end
  $$;

create trigger tasks_check_limit before insert on public.tasks
  for each row execute function public.check_task_limit();

revoke all on function public.check_game_limit(), public.check_task_limit() from public, anon, authenticated;
