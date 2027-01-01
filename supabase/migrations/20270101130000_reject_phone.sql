-- Telefonnummern bei Konten ablehnen (Issue #96). Die App fragt nirgends danach, der Anmeldedienst von Supabase nimmt
-- sie über seine Schnittstelle aber ohne Bestätigung an.
--
-- `auth.users` gehört Supabase. Deshalb tun die Trigger so wenig wie möglich: Sie lesen keine anderen Tabellen und
-- laufen nur, wenn eine Nummer neu eingetragen oder geändert würde, bestätigt (`phone`) oder erst vorgemerkt
-- (`phone_change`). Wer aus früherer Zeit schon eine Nummer hat, kann sich weiter anmelden, und sie lässt sich leeren.
-- Zwei Trigger, weil es den Vergleich mit dem bisherigen Wert nur beim Ändern gibt. Notfalls abschalten:
-- docs/betrieb.md, „Wenn etwas schiefgeht“.
create function public.reject_phone() returns trigger
  language plpgsql set search_path = '' as $$
  begin
    raise exception 'Telefonnummern werden nicht gespeichert (reject_phone, #96).';
  end
  $$;

revoke all on function public.reject_phone() from public, anon, authenticated;

create trigger users_reject_phone_insert before insert on auth.users
  for each row when (new.phone <> '' or new.phone_change <> '') execute function public.reject_phone();

create trigger users_reject_phone_update before update on auth.users
  for each row when (
    (new.phone <> '' and new.phone is distinct from old.phone)
    or (new.phone_change <> '' and new.phone_change is distinct from old.phone_change)
  ) execute function public.reject_phone();
