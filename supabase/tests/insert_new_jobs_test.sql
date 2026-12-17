-- FR-AGT-3, FR-APR-6: insert_new_jobs creates each new job and its new_match application in one
-- transaction, skips jobs the student already has, and is callable by the service role only.
-- Student A = 1111..., student B = 2222... (fictional emails only).
create extension if not exists pgtap with schema extensions;

begin;
select plan(13);

insert into auth.users (id, email, aud, role) values
  ('11111111-1111-1111-1111-111111111111', 'a@northeastern.edu', 'authenticated', 'authenticated'),
  ('22222222-2222-2222-2222-222222222222', 'b@northeastern.edu', 'authenticated', 'authenticated');

create function pg_temp.job(n int, url text default null) returns jsonb language sql as $$
  select jsonb_build_object(
    'nuworks_job_id', lpad(to_hex(n), 32, '0'), 'title', 'Software Co-op ' || n,
    'employer', 'Acme Widgets', 'location', 'Boston, MA', 'deadline', null,
    'postdate', '2026-12-01T00:00:00Z', 'description', 'Build things.',
    'url', coalesce(url, 'https://northeastern-csm.symplicity.com/students/app/jobs/detail/'
                          || lpad(to_hex(n), 32, '0')),
    'score', 80, 'matched_terms', jsonb_build_array('python'),
    'required_docs', jsonb_build_array('resume'), 'manual_reason', null)
$$;

-- ---------------------------------------------------------------- function privileges
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
select throws_ok($$select * from public.insert_new_jobs('11111111-1111-1111-1111-111111111111',
  jsonb_build_array(pg_temp.job(1)))$$, '42501', null, 'FR-AGT-3 authenticated cannot execute insert_new_jobs');
reset role;
set local role anon;
select throws_ok($$select * from public.insert_new_jobs('11111111-1111-1111-1111-111111111111',
  jsonb_build_array(pg_temp.job(1)))$$, '42501', null, 'FR-AGT-3 anon cannot execute insert_new_jobs');
reset role;
-- Scoped to the test students so rows already in a shared local stack do not count.
select is((select count(*) from public.jobs
            where user_id in ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222')),
  0::bigint, 'FR-AGT-3 denied calls inserted nothing');

-- ---------------------------------------------------------------- service role
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
create temp table first_run on commit drop as
  select * from public.insert_new_jobs('11111111-1111-1111-1111-111111111111',
    jsonb_build_array(pg_temp.job(1), pg_temp.job(2)));
grant all on first_run to public;
select is((select count(*) from first_run), 2::bigint, 'FR-AGT-3 two new jobs return two rows');
select is((select count(*) from public.applications a join first_run f on f.application_id = a.id
            where a.status = 'new_match' and a.user_id = '11111111-1111-1111-1111-111111111111'),
  2::bigint, 'FR-APR-6 each new job has one new_match application for the right student');
select is((select count(*) from public.jobs where user_id = '11111111-1111-1111-1111-111111111111'),
  2::bigint, 'FR-AGT-3 both jobs stored under the student');

-- a repeat batch with one old and one new job returns only the new one
select is((select count(*) from public.insert_new_jobs('11111111-1111-1111-1111-111111111111',
  jsonb_build_array(pg_temp.job(2), pg_temp.job(3)))), 1::bigint,
  'FR-APR-6 jobs the student already has are skipped');
select is((select count(*) from public.insert_new_jobs('11111111-1111-1111-1111-111111111111',
  jsonb_build_array(pg_temp.job(1), pg_temp.job(3)))), 0::bigint,
  'FR-APR-6 an all-duplicate batch returns nothing');
select is((select count(*) from public.applications where user_id = '11111111-1111-1111-1111-111111111111'),
  3::bigint, 'FR-APR-6 still one application per job');

-- same id twice in one batch: created once
select is((select count(*) from public.insert_new_jobs('11111111-1111-1111-1111-111111111111',
  jsonb_build_array(pg_temp.job(4), pg_temp.job(4)))), 1::bigint,
  'FR-AGT-3 the same job twice in one batch is created once');

-- atomic: a later bad row rolls back the earlier good row of the same call
select throws_ok($$select * from public.insert_new_jobs('11111111-1111-1111-1111-111111111111',
  jsonb_build_array(pg_temp.job(5), pg_temp.job(6, 'https://evil.example.com/x')))$$,
  '23514', null, 'FR-AGT-3 a bad url in the batch fails the call');
select is((select count(*) from public.jobs where nuworks_job_id = lpad(to_hex(5), 32, '0')),
  0::bigint, 'FR-AGT-3 the earlier good job in the failed batch was not kept');

-- another student with the same NUworks job id is independent
select is((select count(*) from public.insert_new_jobs('22222222-2222-2222-2222-222222222222',
  jsonb_build_array(pg_temp.job(1)))), 1::bigint,
  'FR-APR-6 the same NUworks job is new for a different student');
reset role;

select * from finish();
rollback;
