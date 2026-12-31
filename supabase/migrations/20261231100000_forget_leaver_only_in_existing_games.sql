-- Konto löschen scheiterte, wenn in einem selbst angelegten Spiel jemand anderes als der genannte Zeuge geantwortet hatte
-- (Issue #126). Mit dem Konto verschwindet das Spiel samt allen Mitspielern, und forget_leaver
-- (20261229180000_forget_names_of_leavers.sql) änderte dieselbe Anfrage zweimal, für den Zeugen und für die Antwort. Beim
-- zweiten Mal prüft die Datenbank den Verweis auf das Feld erneut, und das ist da schon gelöscht. Gibt es das Spiel nicht
-- mehr, verschwinden seine Anfragen ohnehin, und mit ihnen die Namen.
create or replace function public.forget_leaver() returns trigger
  language plpgsql security definer set search_path = '' as $$
  begin
    if not exists (select 1 from public.games g where g.id = old.game_id) then
      return null;
    end if;
    update public.confirmation_requests r
      set answered_by = nullif(r.answered_by, old.user_id), witness_id = nullif(r.witness_id, old.user_id)
      where r.game_id = old.game_id and old.user_id in (r.answered_by, r.witness_id);
    return null;
  end
  $$;
