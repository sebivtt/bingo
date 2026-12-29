-- „Name weg“ auch bei Ablehnungen und Zeugen (S33, S34; docs/entscheidungen.md, 2026-12-29, „Bestätigung durch einen
-- Mitspieler (#8)“, Nr. 5): Wer entfernt wird oder austritt, dessen Name verschwindet aus allen Anfragen der anderen in
-- diesem Spiel. Der Grund einer Ablehnung bleibt, bis neu gefragt wird, und eine offene Anfrage läuft weiter. Ersetzt
-- forget_confirmer aus 20261229170000_confirmations_without_names.sql; warum gelöscht und warum als Trigger, steht dort.
drop trigger players_forget_confirmer on public.players;
drop function public.forget_confirmer();

create function public.forget_leaver() returns trigger
  language plpgsql security definer set search_path = '' as $$
  begin
    update public.confirmation_requests r
      set answered_by = nullif(r.answered_by, old.user_id), witness_id = nullif(r.witness_id, old.user_id)
      where r.game_id = old.game_id and old.user_id in (r.answered_by, r.witness_id);
    return null;
  end
  $$;

create trigger players_forget_leaver after delete on public.players
  for each row execute function public.forget_leaver();

revoke all on function public.forget_leaver() from public, anon, authenticated;
