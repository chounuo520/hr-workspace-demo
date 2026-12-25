-- Server-only state. No browser role can read administrator secrets or HR data.
create table public.hr_workspace_state (
  id integer primary key check (id = 1),
  revision uuid not null,
  data jsonb not null,
  files jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.hr_workspace_state enable row level security;
revoke all on public.hr_workspace_state from anon, authenticated;
grant select, insert, update on public.hr_workspace_state to service_role;
insert into storage.buckets (id, name, public, file_size_limit)
values ('hr-private', 'hr-private', false, 4194304)
on conflict (id) do nothing;

