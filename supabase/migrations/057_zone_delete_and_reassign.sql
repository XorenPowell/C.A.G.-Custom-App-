-- =====================================================================
-- 057 — delete a zone, and reassign a zone to another dispatcher
-- Both are Local Admin only. Reassigning moves the zone's shape to another
-- book. It refuses when that book already has a zone (one zone per dispatcher),
-- so the Local Admin deletes or moves the other zone first. Safe to re-run.
-- =====================================================================

create or replace function delete_zone(p_zone uuid) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not is_local_admin() then
    raise exception 'Only a Local Admin can delete zones';
  end if;
  delete from dispatch_zones where id = p_zone;
  if not found then
    raise exception 'That zone does not exist';
  end if;
end;
$$;
comment on function delete_zone(uuid) is 'Deletes a zone. Local Admin only.';

create or replace function reassign_zone(p_zone uuid, p_book uuid) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not is_local_admin() then
    raise exception 'Only a Local Admin can move zones';
  end if;
  if not exists (select 1 from dispatch_zones where id = p_zone) then
    raise exception 'That zone does not exist';
  end if;
  if not exists (select 1 from dispatch_books where id = p_book) then
    raise exception 'That dispatcher book does not exist';
  end if;
  if exists (select 1 from dispatch_zones where book_id = p_book and id <> p_zone) then
    raise exception 'That dispatcher already has a zone. Delete it first, or move it to someone else.';
  end if;
  update dispatch_zones set book_id = p_book where id = p_zone;
end;
$$;
comment on function reassign_zone(uuid, uuid) is 'Moves a zone to another dispatcher book. Refuses when that book already has a zone. Local Admin only.';
