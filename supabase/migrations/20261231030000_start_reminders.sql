-- Gerüst (Issue #115); der Inhalt folgt nach den Tests.
create extension if not exists pg_net;
create function public.start_reminders() returns void language sql as $$ select $$;
