-- Die Mail-Adresse eines Kontos lässt sich nicht ändern (Issue #92). Die App bietet das noch nicht an (#28), der
-- Anmeldedienst von Supabase nimmt es über seine Schnittstelle aber an. #28 muss diese Regel durch eine sichere
-- Fassung ersetzen, nicht nur entfernen.
--
-- `auth.users` gehört Supabase. Deshalb tut der Trigger so wenig wie möglich: Er liest keine anderen Tabellen und läuft
-- nur, wenn eine neue Adresse vorgemerkt würde, womit der Dienst jede Änderung beginnt. Notfalls abschalten:
-- docs/betrieb.md, „Wenn etwas schiefgeht“.
create function public.reject_email_change() returns trigger
  language plpgsql set search_path = '' as $$
  begin
    raise exception 'Die Mail-Adresse lässt sich nicht ändern (reject_email_change, #92).';
  end
  $$;

revoke all on function public.reject_email_change() from public, anon, authenticated;

create trigger users_reject_email_change before insert or update on auth.users
  for each row when (new.email_change <> '') execute function public.reject_email_change();

-- Schon begonnene Änderungen verfallen. Sonst ließen sie sich noch bestätigen, und der Trigger wiese jedes Speichern
-- dieser Konten ab, auch beim Anmelden. Anmeldungen auf den Geräten hängen nicht daran und bleiben bestehen.
update auth.users
set email_change = '', email_change_token_new = '', email_change_token_current = '', email_change_sent_at = null,
  email_change_confirm_status = 0
where email_change <> '';

delete from auth.one_time_tokens where token_type in ('email_change_token_new', 'email_change_token_current');
