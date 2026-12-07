create table public.video_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  prompt text not null check (char_length(prompt) between 1 and 500),
  duration_s int not null default 3 check (duration_s between 1 and 10),
  status text not null default 'queued' check (status in ('queued', 'processing', 'done', 'failed')),
  video_path text,
  error text,
  created_at timestamptz not null default now()
);

create index video_jobs_user_created_idx on public.video_jobs (user_id, created_at desc);

alter table public.video_jobs enable row level security;

create policy "video_jobs_select_own" on public.video_jobs
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "video_jobs_insert_own" on public.video_jobs
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and status = 'queued'
    and video_path is null
    and error is null
  );

create policy "video_jobs_delete_own" on public.video_jobs
  for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Pas de policy UPDATE : seul le service role (serveur) modifie status / video_path / error.

-- Limite dure de 3 jobs par jour (UTC), même si l'API est contournée via PostgREST.
create or replace function public.enforce_daily_job_limit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (
    select count(*)
    from public.video_jobs
    where user_id = new.user_id
      and created_at >= (date_trunc('day', now() at time zone 'utc') at time zone 'utc')
  ) >= 3 then
    raise exception 'daily_limit_reached' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger video_jobs_daily_limit
  before insert on public.video_jobs
  for each row execute function public.enforce_daily_job_limit();

-- Bucket privé. Les uploads se font côté serveur (service role) ; les utilisateurs
-- ne peuvent lire / supprimer que leur dossier {user_id}/.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('videos', 'videos', false, 52428800, array['video/mp4'])
on conflict (id) do nothing;

create policy "videos_select_own_folder" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'videos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "videos_delete_own_folder" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'videos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
