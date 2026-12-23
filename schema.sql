-- Можно выполнять повторно: Supabase → SQL Editor → New query → вставить → Run.

create table if not exists public.progress (
  user_id uuid primary key references auth.users on delete cascade,
  name text,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create table if not exists public.mentors (
  user_id uuid primary key references auth.users on delete cascade
);
create table if not exists public.messages (
  user_id uuid primary key references auth.users on delete cascade,
  msg text,
  at timestamptz not null default now()
);

alter table public.progress enable row level security;
alter table public.mentors  enable row level security;
alter table public.messages enable row level security;

create or replace function public.is_mentor() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.mentors where user_id = auth.uid());
$$;

-- progress: каждый пишет только свою строку; читает свою, наставник читает все
drop policy if exists "progress read" on public.progress;
create policy "progress read" on public.progress for select to authenticated using (user_id = auth.uid() or public.is_mentor());
drop policy if exists "progress insert" on public.progress;
create policy "progress insert" on public.progress for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "progress update" on public.progress;
create policy "progress update" on public.progress for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- mentors: каждый видит только себя (чтобы понять, наставник ли он)
drop policy if exists "mentors read self" on public.mentors;
create policy "mentors read self" on public.mentors for select to authenticated using (user_id = auth.uid());

-- messages: ученик читает своё, наставник читает и пишет все
drop policy if exists "messages read" on public.messages;
create policy "messages read" on public.messages for select to authenticated using (user_id = auth.uid() or public.is_mentor());
drop policy if exists "messages insert" on public.messages;
create policy "messages insert" on public.messages for insert to authenticated with check (public.is_mentor());
drop policy if exists "messages update" on public.messages;
create policy "messages update" on public.messages for update to authenticated using (public.is_mentor()) with check (public.is_mentor());

-- доступ к таблицам через API (нужно, если при создании проекта не включён «Grant API access»)
grant usage on schema public to authenticated;
grant select, insert, update on public.progress to authenticated;
grant select on public.mentors to authenticated;
grant select, insert, update on public.messages to authenticated;
grant execute on function public.is_mentor() to authenticated;

-- ПОСЛЕ того как ты зарегистрируешься на сайте, сделай себя наставником
-- (подставь свой email и выполни только эту строку):
-- insert into public.mentors (user_id) select id from auth.users where email = 'ТВОЙ_EMAIL';
