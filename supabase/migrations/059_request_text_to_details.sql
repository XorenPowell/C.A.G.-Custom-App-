-- =====================================================================
-- 059 — the "What do you need done?" text also goes into the job's Details
--
-- A website request already saves the customer's words to
-- jobs.customer_description. The job form's Details box (jobs.details) is
-- where the dispatcher reads and edits the job's site text, so the same words
-- are copied there too. Customer description stays as it is.
--
-- Changes submit_request (056) only: it copies p_description into details
-- after the job is created. Also fills details on existing website requests
-- that have none yet. Additive; safe to re-run.
-- =====================================================================

create or replace function submit_request(
  p_name text, p_phone text, p_email text,
  p_service_category_id uuid, p_answers jsonb,
  p_stops text[], p_date date, p_window text, p_time time,
  p_parking text, p_access text, p_rules text, p_flags jsonb,
  p_description text,
  p_onsite_same boolean, p_onsite_name text, p_onsite_phone text,
  p_guest_token uuid, p_lat double precision, p_lng double precision
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_result jsonb;
  v_job    uuid;
begin
  if auth.uid() is null and p_guest_token is null then
    raise exception 'a device token is required for a guest request';
  end if;

  v_result := create_job_request(
    p_name, p_phone, p_email, p_service_category_id, p_answers,
    p_stops, p_date, p_window, p_time, p_parking, p_access, p_rules, p_flags,
    p_description, p_onsite_same, p_onsite_name, p_onsite_phone
  );
  v_job := (v_result->>'job_id')::uuid;

  if auth.uid() is null then
    update jobs set guest_token = p_guest_token where id = v_job;
  end if;

  -- The customer's own words also go into the job's Details box.
  update jobs set details = p_description where id = v_job;

  if p_lat is not null and p_lng is not null then
    update job_stops set lat = p_lat, lng = p_lng
     where job_id = v_job and position = 0;
    -- Null here means no zone holds the address, so it waits for the Local Admin.
    update jobs set book_id = zone_book_for_point(p_lat, p_lng) where id = v_job;
  end if;

  return v_result;
end;
$$;
comment on function submit_request(text,text,text,uuid,jsonb,text[],date,text,time,text,text,text,jsonb,text,boolean,text,text,uuid,double precision,double precision)
  is 'Sends a customer request from a signed-in account or a guest device, places it in the zone that holds its first address, and copies the request text into the job''s Details.';

-- Existing website requests that have the customer text but no Details yet.
update jobs
   set details = customer_description
 where status = 'Inquiry'
   and customer_description is not null
   and (details is null or details = '');
