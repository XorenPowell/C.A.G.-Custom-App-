-- =====================================================================
-- 087 — be-online minimum, and the contact email
--
-- Adds:
--   * settings.online_lead_minutes_default (from 084) is now the MINIMUM:
--     the Local Admin sets it (set_online_lead_min), every seat starts at
--     it, and a dispatcher may raise a seat above it but never below.
--   * set_seat_details() refuses a lead under the minimum. Otherwise the
--     same as in 084.
--   * The public pages use contact@callaguychicago.com, the real inbox.
-- Safe to re-run.
-- =====================================================================

create or replace function set_online_lead_min(p_minutes integer) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_local_admin() then
    raise exception 'Only the Local Admin can set the be-online minimum';
  end if;
  if p_minutes is null or p_minutes < 0 or p_minutes > 240 then
    raise exception 'Pick between 0 and 240 minutes';
  end if;
  update settings set online_lead_minutes_default = p_minutes where id = true;
  -- Seats on the default follow the new minimum; seats raised above it keep theirs.
  update job_workers w
     set be_online_by = job_be_online_by(w.job_id, w.online_lead_minutes)
   where w.online_lead_minutes is null and w.entity_id is not null and w.released_at is null;
end $$;
comment on function set_online_lead_min(integer) is 'Local Admin: the be-online minimum in minutes before arrival. Seats start here; dispatchers may only raise it.';
grant execute on function set_online_lead_min(integer) to authenticated;

create or replace function set_seat_details(p_seat uuid, p_leader boolean, p_poc boolean, p_lead integer)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_seat job_workers%rowtype;
  v_min  integer;
begin
  select * into v_seat from job_workers where id = p_seat and released_at is null;
  if not found then
    raise exception 'That seat does not exist';
  end if;
  if not (is_staff() and my_job_access(v_seat.job_id)) then
    raise exception 'You are not allowed to change the seats on this job';
  end if;
  select coalesce(online_lead_minutes_default, 15) into v_min from settings where id = true;
  v_min := coalesce(v_min, 15);
  if p_lead is not null and (p_lead < v_min or p_lead > 240) then
    raise exception 'Be online by: pick between % and 240 minutes before arrival (% is the minimum the Local Admin set)', v_min, v_min;
  end if;
  if (coalesce(p_leader, false) or coalesce(p_poc, false)) then
    if v_seat.entity_id is null then
      raise exception 'Fill the seat first. Only a worker can be the crew leader or point of contact';
    end if;
    if v_seat.crew_member_id is not null then
      raise exception 'A crew member in a seat can not be the leader or point of contact. Pick the crew seat itself';
    end if;
  end if;

  if coalesce(p_leader, false) then
    update job_workers set is_leader = false where job_id = v_seat.job_id and is_leader and id <> p_seat;
  end if;
  if coalesce(p_poc, false) then
    update job_workers set is_point_of_contact = false
     where job_id = v_seat.job_id and is_point_of_contact and id <> p_seat;
  end if;

  update job_workers
     set is_leader = coalesce(p_leader, false),
         is_point_of_contact = coalesce(p_poc, false),
         online_lead_minutes = p_lead,
         be_online_by = case when entity_id is not null then job_be_online_by(job_id, p_lead) else be_online_by end
   where id = p_seat;
end $$;
grant execute on function set_seat_details(uuid, boolean, boolean, integer) to authenticated;

update legal_pages
   set body = replace(body, 'support@callaguychicago.com', 'contact@callaguychicago.com'), updated_at = now()
 where body like '%support@callaguychicago.com%';
