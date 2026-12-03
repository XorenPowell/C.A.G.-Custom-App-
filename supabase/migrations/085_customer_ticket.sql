-- =====================================================================
-- 085 — the customer's job page
--
-- Adds:
--   * customer_job_bill(job): the final bill as the customer sees it. Lines are
--     crew, other costs and fees (commission, POS fee and the CAG fee are
--     summed into one "fees" figure). Same arithmetic as the quote in
--     v_customer_jobs (078): seat_pay() summed over the seats, plus job costs,
--     plus the 5.00 CAG fee, with the commission % and POS fee % on that.
--     Never returns per-person pay, the commission or internal notes.
--     Also: what has been paid, balance due, due date, the payment link and
--     the receipt link.
--   * customer_payments.receipt_url, and set_job_payment(): staff set the
--     payment link (Square), due date and receipt link for a job.
--   * job_crew_for_customer(job): crew first names, photo, vehicles once booked.
--   * job_ratings + job_tips: stars 1-5 per worker, quick tags, a comment, and
--     a tip amount that is only recorded (it is paid in Square).
--     submit_job_rating() (customer, once, after Completed);
--     job_ratings_for_me() (the customer, or staff for their own jobs).
--   * customer_addresses: saved addresses, managed in Account. Own rows only.
--   * notification kind job_rated.
-- Requires 062-084. Safe to re-run.
-- =====================================================================

-- ---------- payment link and receipt ---------------------------------------------------
alter table customer_payments add column if not exists receipt_url text;
comment on column customer_payments.receipt_url is 'Link to the receipt (Square), shown to the customer once paid.';

create or replace function set_job_payment(p_job uuid, p_link text, p_due date default null, p_receipt text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_link text := nullif(btrim(coalesce(p_link, '')), '');
  v_rec  text := nullif(btrim(coalesce(p_receipt, '')), '');
  v_id   uuid;
begin
  if not (is_staff() and my_job_access(p_job)) then
    raise exception 'You are not allowed to change this job';
  end if;
  if v_link is not null and v_link !~* '^https://' then
    raise exception 'The payment link must start with https://';
  end if;
  if v_rec is not null and v_rec !~* '^https://' then
    raise exception 'The receipt link must start with https://';
  end if;

  select id into v_id from customer_payments where job_id = p_job order by created_at desc limit 1;
  if v_id is null then
    insert into customer_payments (job_id, square_link, due_on, receipt_url, set_by, set_at)
    values (p_job, v_link, p_due, v_rec, auth.uid(), now());
  else
    update customer_payments
       set square_link = v_link, due_on = p_due, receipt_url = v_rec, set_by = auth.uid(), set_at = now()
     where id = v_id;
  end if;
end $$;
comment on function set_job_payment(uuid, text, date, text) is 'Staff set the Square payment link, due date and receipt link the customer sees on their job.';
grant execute on function set_job_payment(uuid, text, date, text) to authenticated;

-- ---------- the final bill, customer's view ---------------------------------------------
create or replace function customer_job_bill(p_job uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  j      jobs%rowtype;
  s      settings%rowtype;
  pm     customer_payments%rowtype;
  v_crew numeric;
  v_hours numeric;
  v_other numeric;
  v_base numeric;
  v_comm numeric;
  v_pos  numeric;
  v_total numeric;
  v_paid numeric;
begin
  select * into j from jobs where id = p_job and customer_profile_id = auth.uid();
  if not found then
    return null;
  end if;
  select * into s from settings where id = true;
  select * into pm from customer_payments where job_id = p_job order by created_at desc limit 1;

  select coalesce(sum(seat_pay(w)), 0),
         coalesce(sum(case when w.pay_type <> 'flat' then w.regular_hours + w.travel_hours + w.other_hours else 0 end), 0)
    into v_crew, v_hours
    from job_workers w where w.job_id = p_job and w.released_at is null;
  select coalesce(sum(c.amount), 0) into v_other from job_costs c where c.job_id = p_job;

  v_base  := v_crew + v_other + 5.0;
  v_comm  := round(v_base * coalesce(j.commission_percent_snapshot, s.default_commission_percent) / 100.0, 2);
  v_pos   := round(v_base * coalesce(j.pos_fee_percent, 0) / 100.0, 2);
  v_total := round(v_base + v_comm + v_pos, 2);
  v_paid  := greatest(coalesce(pm.amount_paid, 0) - coalesce(pm.amount_refunded, 0), 0);

  return jsonb_build_object(
    'crew',          round(v_crew, 2),
    'crew_hours',    v_hours,
    'other_costs',   round(v_other, 2),
    'fees',          round(v_total - v_crew - v_other, 2),
    'total',         v_total,
    'paid',          v_paid,
    'balance',       greatest(round(v_total - v_paid, 2), 0),
    'payment_status', coalesce(pm.status, 'none'),
    'payment_link',  pm.square_link,
    'receipt_url',   pm.receipt_url,
    'due_on',        pm.due_on
  );
end $$;
comment on function customer_job_bill(uuid) is 'The signed-in customer''s bill for their job: crew, other costs, fees, total, paid, balance, payment link, receipt. Same money logic as the quote; no worker pay, commission or notes.';
grant execute on function customer_job_bill(uuid) to authenticated;

-- ---------- crew the customer may see ----------------------------------------------------
create or replace function job_crew_for_customer(p_job uuid)
returns table (job_worker_id uuid, first_name text, photo_path text, vehicles text[])
language sql stable security definer set search_path = public as $$
  select cw.id,
         split_part(coalesce(cm.name, p.full_name, e.entity_name), ' ', 1)::text,
         e.photo_path::text,
         (select array_agg(li.name::text) from list_items li where li.id = any(e.vehicle_type_ids))
    from jobs j
    join job_workers cw on cw.job_id = j.id and cw.released_at is null and cw.entity_id is not null
    join entities e on e.id = cw.entity_id
    left join profiles p on p.id = e.profile_id
    left join crew_members cm on cm.id = cw.crew_member_id
   where j.id = p_job
     and j.customer_profile_id = auth.uid()
     and j.status in ('time_changed', 'Booked', 'On the way', 'Working', 'Pending balance', 'Completed')
   order by cw.sort_order, cw.created_at;
$$;
comment on function job_crew_for_customer(uuid) is 'The signed-in customer''s crew on a booked job: seat id, first name, photo and vehicles. Nothing else.';
grant execute on function job_crew_for_customer(uuid) to authenticated;

-- ---------- ratings and tips -------------------------------------------------------------
create table if not exists job_ratings (
  id            uuid primary key default gen_random_uuid(),
  job_id        uuid not null references jobs(id) on delete cascade,
  job_worker_id uuid not null unique references job_workers(id) on delete cascade,
  stars         integer not null check (stars between 1 and 5),
  tags          text[] not null default '{}',
  comment       text,
  created_by    uuid references profiles(id) on delete set null,
  created_at    timestamptz not null default now()
);
comment on table job_ratings is 'The customer''s rating of each worker on a job: 1-5 stars, quick tags, an optional comment. One per seat. Written by submit_job_rating only.';
create index if not exists job_ratings_job_idx on job_ratings (job_id);
alter table job_ratings enable row level security;
drop policy if exists job_ratings_customer_read on job_ratings;
create policy job_ratings_customer_read on job_ratings
  for select to authenticated
  using (exists (select 1 from jobs j where j.id = job_ratings.job_id and j.customer_profile_id = auth.uid()));
drop policy if exists job_ratings_staff_read on job_ratings;
create policy job_ratings_staff_read on job_ratings
  for select to authenticated using (is_staff() and my_job_access(job_id));
-- No write policies: submit_job_rating writes here.

create table if not exists job_tips (
  job_id     uuid primary key references jobs(id) on delete cascade,
  amount     numeric(10,2) not null check (amount >= 0),
  created_at timestamptz not null default now()
);
comment on table job_tips is 'A tip the customer says they will give. Recorded only; it is paid in Square.';
alter table job_tips enable row level security;
drop policy if exists job_tips_customer_read on job_tips;
create policy job_tips_customer_read on job_tips
  for select to authenticated
  using (exists (select 1 from jobs j where j.id = job_tips.job_id and j.customer_profile_id = auth.uid()));
drop policy if exists job_tips_staff_read on job_tips;
create policy job_tips_staff_read on job_tips
  for select to authenticated using (is_staff() and my_job_access(job_id));

insert into notification_kinds (kind, label, description, roles, default_in_app, default_text, default_email, sort_order) values
  ('job_rated', 'Customer rated the crew', 'A customer rated the crew on a finished job.', '{dispatcher,local_admin}', true, false, false, 150)
on conflict (kind) do nothing;

-- p_ratings: [{"job_worker_id": uuid, "stars": 1-5, "tags": ["On time"], "comment": text}]
create or replace function submit_job_rating(p_job uuid, p_ratings jsonb, p_tip numeric default null)
returns text
language plpgsql security definer set search_path = public as $$
declare
  j      jobs%rowtype;
  r      jsonb;
  v_seat uuid;
  v_stars int;
  v_tags text[];
  v_n    int := 0;
begin
  select * into j from jobs where id = p_job and customer_profile_id = auth.uid() for update;
  if not found then
    raise exception 'That job is not yours';
  end if;
  if j.status <> 'Completed' then
    raise exception 'You can rate the crew once the job is completed';
  end if;
  if exists (select 1 from job_ratings where job_id = p_job) then
    raise exception 'You already rated this job. Thank you';
  end if;
  if p_tip is not null and (p_tip < 0 or p_tip > 10000) then
    raise exception 'Enter a tip between 0 and 10,000';
  end if;

  for r in select * from jsonb_array_elements(coalesce(p_ratings, '[]'::jsonb)) loop
    v_seat  := (r->>'job_worker_id')::uuid;
    v_stars := (r->>'stars')::int;
    if v_stars is null or v_stars < 1 or v_stars > 5 then
      raise exception 'Give each person 1 to 5 stars';
    end if;
    if not exists (select 1 from job_workers w where w.id = v_seat and w.job_id = p_job
                      and w.released_at is null and w.entity_id is not null) then
      raise exception 'That person was not on your job';
    end if;
    select coalesce(array_agg(t), '{}') into v_tags
      from jsonb_array_elements_text(coalesce(r->'tags', '[]'::jsonb)) t
     where t in ('On time', 'Careful', 'Friendly', 'Fast');
    insert into job_ratings (job_id, job_worker_id, stars, tags, comment, created_by)
    values (p_job, v_seat, v_stars, v_tags, nullif(left(btrim(coalesce(r->>'comment', '')), 1000), ''), auth.uid())
    on conflict (job_worker_id) do nothing;
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then
    raise exception 'Give at least one person a star rating';
  end if;

  if p_tip is not null and p_tip > 0 then
    insert into job_tips (job_id, amount) values (p_job, p_tip) on conflict (job_id) do nothing;
  end if;

  perform notify_job_dispatcher(p_job, 'job_rated',
    'Crew rated: ' || job_title_text(p_job),
    'The customer rated the crew' || case when p_tip is not null and p_tip > 0 then ' and plans to tip $' || p_tip::text else '' end || '.');
  return 'rated';
end $$;
comment on function submit_job_rating(uuid, jsonb, numeric) is 'The customer rates each worker on a Completed job (1-5 stars, tags, comment) and may record a tip. Once per job.';
grant execute on function submit_job_rating(uuid, jsonb, numeric) to authenticated;

-- The ratings on a job: the customer's own, or staff for jobs they can use.
-- Staff see the worker's full name; the customer sees the first name.
create or replace function job_ratings_for_me(p_job uuid)
returns table (job_worker_id uuid, worker_name text, stars int, tags text[], comment text, tip numeric, rated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select r.job_worker_id,
         (case when is_staff() then coalesce(cm.name, p.full_name, e.entity_name)
               else split_part(coalesce(cm.name, p.full_name, e.entity_name), ' ', 1) end)::text,
         r.stars::int, r.tags, r.comment,
         (select t.amount from job_tips t where t.job_id = r.job_id),
         r.created_at
    from job_ratings r
    join jobs j on j.id = r.job_id
    join job_workers w on w.id = r.job_worker_id
    join entities e on e.id = w.entity_id
    left join profiles p on p.id = e.profile_id
    left join crew_members cm on cm.id = w.crew_member_id
   where r.job_id = p_job
     and (j.customer_profile_id = auth.uid() or (is_staff() and my_job_access(p_job)))
   order by w.sort_order, w.created_at;
$$;
comment on function job_ratings_for_me(uuid) is 'The ratings on a job (and the tip), for its customer or the staff who run it.';
grant execute on function job_ratings_for_me(uuid) to authenticated;

-- ---------- saved addresses ---------------------------------------------------------------
create table if not exists customer_addresses (
  id         uuid primary key default gen_random_uuid(),
  profile_id uuid not null references profiles(id) on delete cascade,
  label      text not null,
  line1      text not null,
  line2      text,
  city       text,
  state      text,
  zip        text,
  lat        double precision,
  lng        double precision,
  created_at timestamptz not null default now()
);
comment on table customer_addresses is 'A customer''s saved addresses (Home, Mom''s, Storage...). Offered on the request form.';
create index if not exists customer_addresses_profile_idx on customer_addresses (profile_id);
alter table customer_addresses enable row level security;
drop policy if exists customer_addresses_own on customer_addresses;
create policy customer_addresses_own on customer_addresses
  for all to authenticated using (profile_id = auth.uid()) with check (profile_id = auth.uid());
