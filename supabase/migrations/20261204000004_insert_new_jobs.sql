-- FR-AGT-3, FR-APR-6: one transaction for "new job + its new_match application".
-- PostgREST cannot span two tables in one transaction, so a crash between the two inserts left a
-- job with no application (every retry then counted it as a duplicate). Server only: the
-- /api/agent/v1/jobs route calls this with the service role and the user_id from the device token.
create function public.insert_new_jobs(p_user_id uuid, p_jobs jsonb)
returns table (application_id uuid, nuworks_job_id text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  return query
  with new_jobs as (
    insert into public.jobs as j (user_id, nuworks_job_id, title, employer, location, deadline,
                                  postdate, description, url, score, matched_terms, required_docs,
                                  manual_reason)
    select p_user_id, r.nuworks_job_id, r.title, r.employer, r.location, r.deadline, r.postdate,
           r.description, r.url, r.score, r.matched_terms, r.required_docs, r.manual_reason
      from jsonb_to_recordset(p_jobs) as r(
        nuworks_job_id text, title text, employer text, location text, deadline timestamptz,
        postdate timestamptz, description text, url text, score int, matched_terms text[],
        required_docs public.doc_type[], manual_reason text)
    on conflict (user_id, nuworks_job_id) do nothing
    returning j.id, j.nuworks_job_id
  ), new_apps as (
    insert into public.applications as a (user_id, job_id)
    select p_user_id, nj.id from new_jobs nj
    returning a.id, a.job_id
  )
  select na.id, nj.nuworks_job_id
    from new_apps na join new_jobs nj on nj.id = na.job_id;
end
$$;

-- Supabase's default privileges grant EXECUTE to anon and authenticated: revoke explicitly.
revoke execute on function public.insert_new_jobs(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.insert_new_jobs(uuid, jsonb) to service_role;
