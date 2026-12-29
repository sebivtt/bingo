-- Passwörter nie speichern (Issue #56). Die App meldet nur mit Code oder Link per Mail an (ANM-01), der Anmeldedienst
-- von Supabase nimmt über seine Schnittstelle aber auch Passwörter an und lässt sich dafür nicht einzeln abschalten,
-- ohne die Anmeldung per Mail mit abzuschalten. Ohne gespeichertes Passwort lehnt er jede Anmeldung damit ab.
--
-- `auth.users` gehört Supabase. Deshalb tut der Trigger so wenig wie möglich: Er leert nur dieses eine Feld, liest keine
-- anderen Tabellen und läuft nur, wenn wirklich ein Passwort gespeichert würde. Notfalls abschalten: docs/betrieb.md,
-- „Wenn etwas schiefgeht“.
create function public.discard_password() returns trigger
  language plpgsql set search_path = '' as $$
  begin
    new.encrypted_password := '';
    return new;
  end
  $$;

revoke all on function public.discard_password() from public, anon, authenticated;

create trigger users_discard_password before insert or update on auth.users
  for each row when (new.encrypted_password <> '') execute function public.discard_password();

-- Schon gespeicherte Passwörter; Anmeldungen auf den Geräten hängen nicht daran und bleiben bestehen.
update auth.users set encrypted_password = '' where encrypted_password <> '';
