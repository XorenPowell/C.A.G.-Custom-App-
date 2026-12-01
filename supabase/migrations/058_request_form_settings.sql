-- =====================================================================
-- 058 — the job questionnaire's questions, kept in the Local Admin settings
--
-- The website shows the questionnaire. Its questions, options and wording
-- come from this column, so the Local Admin can change them in the app and
-- the website picks them up on the next page load.
--
-- If the column is empty, the app uses its built-in default questions.
--
-- Safe to re-run.
-- =====================================================================

alter table settings add column if not exists request_form jsonb;
comment on column settings.request_form is 'The job questionnaire: its questions and options. Null means the built-in defaults.';

-- Anyone may read the questionnaire (the website shows it to visitors).
-- Only the questions are returned, nothing else from settings.
create or replace function get_request_form() returns jsonb
language sql stable security definer set search_path = public as $$
  select request_form from settings where id = true;
$$;
grant execute on function get_request_form() to anon, authenticated;

-- Save the questionnaire. Local Admin only.
create or replace function save_request_form(p_form jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_local_admin() then
    raise exception 'Only a Local Admin can change the request form';
  end if;
  if p_form is null or jsonb_typeof(p_form) <> 'object' or jsonb_typeof(p_form->'questions') <> 'array' then
    raise exception 'The request form needs a list of questions';
  end if;
  update settings set request_form = p_form where id = true;
end;
$$;
grant execute on function save_request_form(jsonb) to authenticated;
