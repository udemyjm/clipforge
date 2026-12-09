alter table public.video_jobs
  add column aspect text not null default '16:9'
  check (aspect in ('16:9', '9:16', '1:1', '4:3'));
