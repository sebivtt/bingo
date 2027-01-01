-- Fehlversuche mit Einladungscodes von selbst löschen (Issue #59). Bisher fielen sie nur weg, wenn jemand den nächsten Code
-- prüfte (invite_attempts_exceeded); nach dem Urlaub blieben sie liegen. Warum so: docs/entscheidungen.md, 2027-01-01
-- „Fehlversuche verschwinden von selbst (#59)“.

-- Löscht nur, was für die Sperre nicht mehr zählt: dieselben 15 Minuten wie in invite_attempts_exceeded.
create function public.delete_old_invite_attempts() returns void
  language sql volatile set search_path = '' as $$
    delete from public.invite_attempts where attempted_at < now() - interval '15 minutes'
  $$;

-- Nur der Zeitplan der Datenbank räumt auf, niemand über die Schnittstelle.
revoke all on function public.delete_old_invite_attempts() from public, anon, authenticated, service_role;

-- Alle 5 Minuten, so liegt nichts länger als 20 Minuten.
select cron.schedule('fehlversuche', '*/5 * * * *', 'select public.delete_old_invite_attempts()');
