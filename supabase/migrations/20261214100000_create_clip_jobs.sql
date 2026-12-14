create table public.clip_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  video_id text not null check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  options jsonb not null,
  status text not null default 'processing' check (status in ('processing', 'done', 'failed')),
  clips jsonb,
  error text,
  created_at timestamptz not null default now()
);

create index clip_jobs_user_created_idx on public.clip_jobs (user_id, created_at desc);

alter table public.clip_jobs enable row level security;

revoke all on table public.clip_jobs from anon, authenticated, service_role;
grant select, insert, delete on public.clip_jobs to authenticated;
grant all on public.clip_jobs to service_role;

create policy "clip_jobs_select_own" on public.clip_jobs
  for select to authenticated using ((select auth.uid()) = user_id);

create policy "clip_jobs_insert_own" on public.clip_jobs
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id and status = 'processing' and clips is null and error is null
  );

create policy "clip_jobs_delete_own" on public.clip_jobs
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Pas de policy UPDATE : seul le service role écrit le résultat.

create or replace function public.enforce_daily_clip_limit()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (
    select count(*) from public.clip_jobs
    where user_id = new.user_id
      and created_at >= (date_trunc('day', now() at time zone 'utc') at time zone 'utc')
  ) >= 5 then
    raise exception 'daily_limit_reached' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger clip_jobs_daily_limit
  before insert on public.clip_jobs
  for each row execute function public.enforce_daily_clip_limit();
