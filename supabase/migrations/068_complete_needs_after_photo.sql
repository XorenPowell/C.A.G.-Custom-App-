-- =====================================================================
-- 068 — a worker completes only after uploading a photo of the finished work
--
-- A "complete" slide is refused unless that worker's seat has at least one
-- "after" photo on the job. When every worker still on the job has completed,
-- on_job_slide (048/063) moves the job to Pending balance.
-- Safe to re-run.
-- =====================================================================

create or replace function check_complete_slide() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'complete' and not exists (
       select 1 from job_photos p
        where p.job_worker_id = new.job_worker_id and p.kind = 'after') then
    raise exception 'Upload at least one After photo of the finished work before completing';
  end if;
  return new;
end $$;
comment on function check_complete_slide() is 'Refuses a complete slide until the seat has an After photo.';

drop trigger if exists job_slides_check_complete on job_slides;
create trigger job_slides_check_complete before insert on job_slides
  for each row execute function check_complete_slide();
