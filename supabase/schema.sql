create table if not exists public.tasks (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  notes text not null default '',
  tag text,
  repeat_rule text check (repeat_rule in ('daily', 'weekdays', 'weekly') or repeat_rule is null),
  reminder_at timestamptz,
  last_notified_at timestamptz,
  status text not null check (status in ('active', 'completed')),
  completed_at timestamptz,
  updated_at timestamptz not null,
  deleted_at timestamptz
);

create table if not exists public.journal_entries (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  entry_date date not null,
  body text not null default '',
  linked_task_ids uuid[] not null default '{}',
  mood text,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  unique (owner_id, entry_date)
);

create table if not exists public.history_events (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  type text not null check (type = 'task_completed'),
  task_id uuid not null,
  title text not null,
  notes text not null default '',
  completed_at timestamptz not null,
  journal_date date not null,
  updated_at timestamptz not null
);

alter table public.tasks enable row level security;
alter table public.journal_entries enable row level security;
alter table public.history_events enable row level security;

grant usage on schema public to authenticated;
grant select, insert, update on public.tasks to authenticated;
grant select, insert, update on public.journal_entries to authenticated;
grant select, insert, update on public.history_events to authenticated;

create policy "Users can read own tasks"
  on public.tasks for select
  to authenticated
  using (auth.uid() = owner_id);

create policy "Users can insert own tasks"
  on public.tasks for insert
  to authenticated
  with check (auth.uid() = owner_id);

create policy "Users can update own tasks"
  on public.tasks for update
  to authenticated
  using (auth.uid() = owner_id)
  with check (auth.uid() = owner_id);

create policy "Users can read own journal entries"
  on public.journal_entries for select
  to authenticated
  using (auth.uid() = owner_id);

create policy "Users can insert own journal entries"
  on public.journal_entries for insert
  to authenticated
  with check (auth.uid() = owner_id);

create policy "Users can update own journal entries"
  on public.journal_entries for update
  to authenticated
  using (auth.uid() = owner_id)
  with check (auth.uid() = owner_id);

create policy "Users can read own history events"
  on public.history_events for select
  to authenticated
  using (auth.uid() = owner_id);

create policy "Users can insert own history events"
  on public.history_events for insert
  to authenticated
  with check (auth.uid() = owner_id);

create policy "Users can update own history events"
  on public.history_events for update
  to authenticated
  using (auth.uid() = owner_id)
  with check (auth.uid() = owner_id);

create index if not exists tasks_owner_updated_idx on public.tasks(owner_id, updated_at desc);
create index if not exists tasks_owner_status_idx on public.tasks(owner_id, status);
create index if not exists tasks_due_notification_idx on public.tasks(status, reminder_at, last_notified_at);
create index if not exists journal_entries_owner_date_idx on public.journal_entries(owner_id, entry_date desc);
create index if not exists history_events_owner_completed_idx on public.history_events(owner_id, completed_at desc);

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

create policy "Users can manage own push subscriptions"
  on public.push_subscriptions for all
  to authenticated
  using (auth.uid() = owner_id)
  with check (auth.uid() = owner_id);

create index if not exists push_subscriptions_owner_idx on public.push_subscriptions(owner_id);
