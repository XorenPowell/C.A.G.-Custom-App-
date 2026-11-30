-- =====================================================================
-- 056 — dispatch zones, guest requests, and claiming them on sign-in
--
-- Zones: one labelled area per dispatch book, drawn as four points on one
-- shared map. Zones may not overlap. A request's first address is matched to
-- the zone it falls in, and the request goes into that dispatcher's book. An
-- address outside every zone stays unassigned (book_id null), which only the
-- Local Admin can see.
--
-- Guests: a request can be sent without signing in. The browser keeps an
-- anonymous device token (a cookie with no personal data) and sends it with
-- the request. The request remembers that token. When the person signs in,
-- their requests with that token are linked to their account. No IP addresses
-- are stored.
--
-- Uses PostGIS (installed in the "extensions" schema) for the area maths.
-- Safe to re-run.
-- =====================================================================

create extension if not exists postgis with schema extensions;

-- ---------- zones -------------------------------------------------------
create table if not exists dispatch_zones (
  id          uuid primary key default gen_random_uuid(),
  -- One zone per book, so each dispatcher has one labelled area.
  book_id     uuid not null unique references dispatch_books(id) on delete cascade,
  label       text not null,
  -- The four corners as [{lat, lng}, ...], kept so the map can redraw them.
  points      jsonb not null check (jsonb_typeof(points) = 'array' and jsonb_array_length(points) = 4),
  -- The same shape as a closed polygon, used for the address check.
  area        extensions.geography(Polygon, 4326) not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
comment on table dispatch_zones is 'One labelled area per dispatch book. An address that falls in a zone goes to that book.';

drop trigger if exists dispatch_zones_updated_at on dispatch_zones;
create trigger dispatch_zones_updated_at before update on dispatch_zones
  for each row execute function set_updated_at();

alter table dispatch_zones enable row level security;
drop policy if exists dispatch_zones_read on dispatch_zones;
create policy dispatch_zones_read on dispatch_zones
  for select to authenticated
  using (is_local_admin() or (is_staff() and my_book_access(book_id)));
drop policy if exists dispatch_zones_admin_write on dispatch_zones;
create policy dispatch_zones_admin_write on dispatch_zones
  for all to authenticated
  using (is_local_admin()) with check (is_local_admin());

-- Draw or redraw a book's zone from four points. Local Admin only.
create or replace function save_zone(p_book uuid, p_label text, p_points jsonb) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_geom  extensions.geometry;
  v_pts   extensions.geometry[];
  v_id    uuid;
begin
  if not is_local_admin() then
    raise exception 'Only a Local Admin can draw zones';
  end if;
  if coalesce(trim(p_label), '') = '' then
    raise exception 'Give the zone a label';
  end if;
  if jsonb_typeof(p_points) <> 'array' or jsonb_array_length(p_points) <> 4 then
    raise exception 'A zone needs exactly four points';
  end if;
  if not exists (select 1 from dispatch_books where id = p_book) then
    raise exception 'That book does not exist';
  end if;

  select array_agg(ST_SetSRID(ST_MakePoint((p->>'lng')::float8, (p->>'lat')::float8), 4326) order by ord)
    into v_pts
    from jsonb_array_elements(p_points) with ordinality as t(p, ord);

  v_geom := ST_MakePolygon(ST_AddPoint(ST_MakeLine(v_pts), v_pts[1]));
  if not ST_IsValid(v_geom) then
    raise exception 'The four points do not make a valid shape (the edges cross or the shape folds back)';
  end if;

  if exists (
       select 1 from dispatch_zones z
        where z.book_id <> p_book
          and ST_Intersects(z.area, v_geom::extensions.geography)
     ) then
    raise exception 'This zone overlaps another dispatcher''s zone';
  end if;

  insert into dispatch_zones (book_id, label, points, area)
  values (p_book, trim(p_label), p_points, v_geom::extensions.geography)
  on conflict (book_id) do update
     set label = excluded.label,
         points = excluded.points,
         area = excluded.area
  returning id into v_id;

  return v_id;
end;
$$;
comment on function save_zone(uuid, text, jsonb) is 'Draws or redraws a book''s zone from four points. Refuses overlaps. Local Admin only.';

-- The book whose zone holds this point, or null when no zone does.
create or replace function zone_book_for_point(p_lat double precision, p_lng double precision) returns uuid
language sql stable security definer set search_path = public, extensions as $$
  select z.book_id
    from dispatch_zones z
   where p_lat is not null and p_lng is not null
     and ST_Intersects(z.area, ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::extensions.geography)
   limit 1;
$$;
comment on function zone_book_for_point(double precision, double precision) is 'The dispatch book whose zone contains this point, or null.';

-- ---------- guests -----------------------------------------------------
alter table jobs add column if not exists guest_token uuid;
comment on column jobs.guest_token is 'The device token of the guest who sent this request. Cleared when the request is claimed by a signed-in account.';
create index if not exists jobs_guest_token_idx on jobs (guest_token);

-- Same request as create_job_request (048), plus the device token and the
-- geocoded first address. It places the request in the matching zone's book.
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
  is 'Sends a customer request from a signed-in account or a guest device, and places it in the zone that holds its first address.';
grant execute on function submit_request(text,text,text,uuid,jsonb,text[],date,text,time,text,text,text,jsonb,text,boolean,text,text,uuid,double precision,double precision)
  to anon, authenticated;

-- A guest's own requests, for the device that sent them. Returns only what
-- the guest needs to see.
create or replace function guest_requests(p_token uuid)
returns table (id uuid, job_number text, status text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select j.id, j.job_id, j.status, j.created_at
    from jobs j
   where p_token is not null
     and j.guest_token = p_token
     and j.customer_profile_id is null
   order by j.created_at desc;
$$;
comment on function guest_requests(uuid) is 'The requests this guest device sent that are not yet claimed by an account.';
grant execute on function guest_requests(uuid) to anon, authenticated;

-- After sign-in, link this device''s guest requests to the account.
create or replace function claim_guest_requests(p_token uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_count integer;
begin
  if auth.uid() is null then
    raise exception 'Sign in to claim your requests';
  end if;
  if p_token is null then
    return 0;
  end if;
  update jobs
     set customer_profile_id = auth.uid(),
         customer_linked_at = now(),
         customer_linked_via = 'self_request',
         guest_token = null
   where guest_token = p_token
     and customer_profile_id is null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
comment on function claim_guest_requests(uuid) is 'Links the guest requests from this device to the signed-in account.';
grant execute on function claim_guest_requests(uuid) to authenticated;
