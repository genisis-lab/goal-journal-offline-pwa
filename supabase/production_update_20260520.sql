alter table public.tasks add column if not exists tag text;
alter table public.tasks add column if not exists repeat_rule text;
alter table public.tasks add column if not exists last_notified_at timestamptz;

do $$
begin
  alter table public.tasks
    add constraint tasks_repeat_rule_check
    check (repeat_rule in ('daily', 'weekdays', 'weekly') or repeat_rule is null);
exception
  when duplicate_object then null;
end $$;

grant delete on public.tasks to authenticated;
grant delete on public.journal_entries to authenticated;
grant delete on public.history_events to authenticated;

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  subscription jsonb not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.push_subscriptions enable row level security;
grant select, insert, update, delete on public.push_subscriptions to authenticated;

do $$
begin
  create policy "Users can manage own push subscriptions"
    on public.push_subscriptions for all
    to authenticated
    using (auth.uid() = owner_id)
    with check (auth.uid() = owner_id);
exception
  when duplicate_object then null;
end $$;

create index if not exists push_subscriptions_owner_idx on public.push_subscriptions(owner_id);
create index if not exists tasks_due_notification_idx on public.tasks(status, reminder_at, last_notified_at);
