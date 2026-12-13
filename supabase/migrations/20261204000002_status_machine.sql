-- FR-APR-3, FR-APR-5, FR-APR-6, FR-APR-7: database-enforced status machine.
-- Foundation plan Task 5. Rows mirror the Global Constraints transition table (17 rows:
-- 8 web, 5 agent, 4 system). Messages carry status names only, never row content.

-- ---------------------------------------------------------------- guard trigger
create function public.applications_status_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_from text;
  v_to text := new.status::text;
  v_actor text;
  v_deadline timestamptz;
  v_manual_reason text;
  v_ok boolean := false;
begin
  -- Inserts: whoever inserts (postgres and service_role included), a row starts as a bare new_match.
  if tg_op = 'INSERT' then
    if new.status <> 'new_match' or new.approved_at is not null
       or new.approved_versions is not null or new.submitted_at is not null then
      raise exception 'illegal transition % -> %', 'none', new.status using errcode = '23514';
    end if;
    return new;
  end if;

  if new.status is not distinct from old.status then
    return new;
  end if;
  v_from := old.status::text;

  select j.deadline, j.manual_reason into v_deadline, v_manual_reason
    from public.jobs j where j.id = new.job_id and j.user_id = new.user_id;

  -- Order matters: the agent-claim JWT is refused outright, and any authenticated session is
  -- held to the web rows before app.actor is read, so a student cannot borrow the agent path.
  if public.is_agent() then
    v_actor := 'agent_jwt';
  elsif coalesce(auth.role(), '') = 'authenticated' then
    v_actor := 'web';
  else
    v_actor := coalesce(current_setting('app.actor', true), '');
  end if;

  if v_actor = 'web' then
    -- Approve reads the documents' pending_request and versions below. Share-lock them first so a
    -- concurrent Redo/Edit (which updates a document row) either commits before these reads or
    -- waits for this transaction; Approve can't commit with a stale approved_versions.
    if v_from = 'pending_approval' and v_to = 'approved' then
      perform 1 from public.tailored_documents d where d.application_id = new.id for share;
    end if;
    v_ok := case v_from || ' -> ' || v_to
      when 'new_match -> tailoring' then v_manual_reason is null
      when 'new_match -> skipped' then true
      when 'pending_approval -> tailoring' then true
      when 'pending_approval -> approved' then
        (v_deadline is null or v_deadline >= now())
        and not exists (select 1 from public.tailored_documents d
                        where d.application_id = new.id and d.pending_request <> 'none')
      when 'pending_approval -> skipped' then true
      when 'failed -> approved' then old.approved_at is not null
        and (v_deadline is null or v_deadline >= now())
      when 'failed -> tailoring' then old.approved_at is null
      when 'skipped -> new_match' then v_deadline is null or v_deadline >= now()
      else false
    end;
  elsif v_actor = 'agent' then
    v_ok := v_from || ' -> ' || v_to in (
      'tailoring -> pending_approval', 'tailoring -> failed', 'approved -> submitting',
      'submitting -> submitted', 'submitting -> failed');
  elsif v_actor = 'system' then
    v_ok := v_to = 'expired'
      and v_from in ('new_match', 'tailoring', 'pending_approval', 'failed')
      and v_deadline < now();
  end if;

  if not coalesce(v_ok, false) then
    raise exception 'illegal transition % -> %', old.status, new.status using errcode = '23514';
  end if;

  -- Column grants are checked against the statement's columns, so web callers still cannot set
  -- these directly; only the trigger writes them.
  if v_from = 'pending_approval' and v_to = 'approved' then
    new.approved_at := now();
    new.approved_versions := (select jsonb_object_agg(d.doc_type, d.version)
                                from public.tailored_documents d where d.application_id = new.id);
  elsif v_to = 'submitted' then
    new.submitted_at := now();
  elsif v_from = 'failed' and v_to in ('approved', 'tailoring') then
    new.failure_reason := null;  -- Retry: a stale reason must not show on the card
  end if;
  return new;
end
$$;

create trigger applications_status_guard
  before insert or update of status on public.applications
  for each row execute function public.applications_status_guard();

-- ---------------------------------------------------------------- agent moves
-- Note: the agent has no approved -> failed move. When documents changed after approval (FR-APR-3)
-- it first moves approved -> submitting, then submitting -> failed with the reason.
-- Called by the /api/agent/v1 routes with the user_id mapped from the device token. Another
-- student's user_id matches 0 rows, silently.
-- app.actor is set transaction-locally and restored before returning, so it never leaks to later
-- statements. (A function SET clause would scope it better, but Supabase's non-superuser postgres
-- role may not SET a placeholder GUC there: 42501.) On error the subtransaction rollback reverts it.
create function public.agent_set_status(
  p_user_id uuid, p_application_id uuid, p_to public.application_status, p_reason text default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_prev text := coalesce(current_setting('app.actor', true), '');
begin
  if p_to = 'failed' and nullif(btrim(p_reason), '') is null then
    raise exception 'failure reason required for -> failed' using errcode = '23514';
  end if;
  perform set_config('app.actor', 'agent', true);
  update public.applications
     set status = p_to,
         failure_reason = case when p_to = 'failed' then p_reason else failure_reason end
   where id = p_application_id and user_id = p_user_id;
  perform set_config('app.actor', v_prev, true);
end
$$;

-- ---------------------------------------------------------------- system moves (daily cron)
create function public.expire_overdue() returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_prev text := coalesce(current_setting('app.actor', true), '');
  v_count int;
begin
  perform set_config('app.actor', 'system', true);
  update public.applications a
     set status = 'expired'
    from public.jobs j
   where j.id = a.job_id and j.user_id = a.user_id
     and a.status in ('new_match', 'tailoring', 'pending_approval', 'failed')
     and j.deadline < now();
  get diagnostics v_count = row_count;
  perform set_config('app.actor', v_prev, true);
  return v_count;
end
$$;

-- Supabase's default privileges grant EXECUTE to anon and authenticated, so revoke explicitly.
revoke execute on function public.applications_status_guard() from public, anon, authenticated;
revoke execute on function public.agent_set_status(uuid, uuid, public.application_status, text)
  from public, anon, authenticated;
revoke execute on function public.expire_overdue() from public, anon, authenticated;
grant execute on function public.agent_set_status(uuid, uuid, public.application_status, text)
  to service_role;
grant execute on function public.expire_overdue() to service_role;
