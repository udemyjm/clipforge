-- Un dossier par vidéo : chaque clip généré est un fichier rangé sous {user_id}/{video_id}/.

alter table public.clip_jobs
  add column video_title text check (video_title is null or char_length(video_title) <= 200),
  add column video_author text check (video_author is null or char_length(video_author) <= 200);

create table public.clip_files (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  job_id uuid not null references public.clip_jobs (id) on delete cascade,
  video_id text not null check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  clip_index int not null check (clip_index >= 0),
  start_s numeric not null check (start_s >= 0),
  end_s numeric not null check (end_s > start_s),
  title text not null check (char_length(title) <= 200),
  style jsonb not null,
  path text not null,
  size_bytes bigint not null check (size_bytes > 0),
  created_at timestamptz not null default now(),
  unique (job_id, clip_index)
);

create index clip_files_user_video_idx on public.clip_files (user_id, video_id);

alter table public.clip_files enable row level security;

revoke all on table public.clip_files from anon, authenticated, service_role;
grant select, insert, update, delete on public.clip_files to authenticated;
grant all on public.clip_files to service_role;

create policy "clip_files_select_own" on public.clip_files
  for select to authenticated using ((select auth.uid()) = user_id);

create policy "clip_files_insert_own" on public.clip_files
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and split_part(path, '/', 1) = (select auth.uid())::text
    and exists (
      select 1 from public.clip_jobs j
      where j.id = job_id and j.user_id = (select auth.uid())
    )
  );

create policy "clip_files_update_own" on public.clip_files
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and split_part(path, '/', 1) = (select auth.uid())::text
  );

create policy "clip_files_delete_own" on public.clip_files
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Bucket privé : le navigateur envoie le clip rendu directement (pas de limite de corps Vercel).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('clips', 'clips', false, 52428800, array['video/mp4', 'video/webm'])
on conflict (id) do nothing;

create policy "clips_select_own_folder" on storage.objects
  for select to authenticated
  using (bucket_id = 'clips' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "clips_insert_own_folder" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'clips' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "clips_delete_own_folder" on storage.objects
  for delete to authenticated
  using (bucket_id = 'clips' and (storage.foldername(name))[1] = (select auth.uid())::text);
