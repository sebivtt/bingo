-- Ohne Netz: App öffnen mit letztem Stand (Issue #40, G35). Fehlt ein Spiel, das die App noch gespeichert hat, muss sie
-- sagen können, warum: entfernt worden oder etwa selbst auf einem anderen Handy ausgetreten.

-- Ob die angemeldete Person selbst aus diesem Spiel entfernt wurde; über andere sagt die Funktion nichts. „security
-- definer“, weil die Liste der Entfernten sonst nur der Ersteller lesen darf. Bisher erfuhr man es erst über den
-- Einladungscode (`invite_preview`).
create function public.was_removed(game uuid) returns boolean
  language sql stable security definer set search_path = '' as $$
    select exists (
      select 1 from public.removed_players r where r.game_id = was_removed.game and r.user_id = (select auth.uid()));
  $$;

revoke all on function public.was_removed(uuid) from public, anon;
grant execute on function public.was_removed(uuid) to authenticated;
