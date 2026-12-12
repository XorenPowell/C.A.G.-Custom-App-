-- Fix for 109: the trigger read NEW.job_id / NEW.id in one CASE, which broke inserts
-- on jobs ("CASE types text and uuid cannot be matched"). Read the key from the row's
-- JSON instead, cast to uuid, so the same function works on every table.
create or replace function touch_job_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_job uuid;
begin
  v_job := (to_jsonb(new) ->> (case when tg_table_name = 'jobs' then 'id' else 'job_id' end))::uuid;
  insert into job_live (job_id, customer_profile_id)
    select j.id, j.customer_profile_id from jobs j where j.id = v_job
  on conflict (job_id) do update
    set touched_at = now(), customer_profile_id = excluded.customer_profile_id;
  return null;
end $$;
