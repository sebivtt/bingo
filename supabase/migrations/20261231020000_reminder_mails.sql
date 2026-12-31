-- Gerüst (Issue #115); der Inhalt folgt nach den Tests.
create table public.reminder_mails (
  game_id uuid not null, user_id uuid not null, kind text not null, sent_at timestamptz not null default now(),
  primary key (game_id, user_id, kind)
);
alter table public.reminder_mails enable row level security;
create function public.due_reminders(daily_limit int) returns table (game_id uuid, user_id uuid, kind text)
  language sql stable set search_path = '' as $$ select null::uuid, null::uuid, null::text where false $$;
create function public.mark_reminder_sent(game uuid, player uuid, reminder text) returns void
  language sql volatile set search_path = '' as $$ select $$;
