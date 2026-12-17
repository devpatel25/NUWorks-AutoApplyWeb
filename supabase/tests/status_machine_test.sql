-- FR-APR-3, FR-APR-5, FR-APR-6, FR-APR-7: database-enforced status machine.
-- Foundation plan Task 5 (Global Constraints transition table, 17 rows: 8 web, 5 agent, 4 system).
-- Student A = 1111..., student B = 2222... (fictional emails only).
-- Actors: web = role authenticated with A's claims; agent = service_role calling agent_set_status;
-- system = service_role calling expire_overdue. Setup walks rows legally through pg_temp.mv as
-- postgres (web moves with authenticated claims, agent/system moves with claims cleared and
-- app.actor set), so the guard trigger accepts every setup step.
create extension if not exists pgtap with schema extensions;

begin;
select plan(63);

-- ---------------------------------------------------------------- seed (as postgres)
insert into auth.users (id, email, aud, role) values
  ('11111111-1111-1111-1111-111111111111', 'a@northeastern.edu', 'authenticated', 'authenticated'),
  ('22222222-2222-2222-2222-222222222222', 'b@northeastern.edu', 'authenticated', 'authenticated');

-- Jobs n = 1..30 for A: job id aaaaaaaa-0000-0000-0000-<n>, application id aaaaaaaa-0000-0000-0001-<n>.
-- Jobs 20..23 have no application (insert tests).
insert into public.jobs (id, user_id, nuworks_job_id, title, employer, location, postdate,
                         description, url, score, matched_terms, required_docs)
select ('aaaaaaaa-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid,
       '11111111-1111-1111-1111-111111111111', lpad(to_hex(n), 32, '0'),
       'Software Co-op ' || n, 'Acme Widgets', 'Boston, MA', now(), 'Build things.',
       'https://northeastern-csm.symplicity.com/students/app/jobs/detail/' || lpad(to_hex(n), 32, '0'),
       80, '{python}', '{resume}'
from generate_series(1, 30) n;

insert into public.jobs (id, user_id, nuworks_job_id, title, employer, location, postdate,
                         description, url, score, matched_terms, required_docs) values
  ('bbbbbbbb-0000-0000-0000-00000000000b', '22222222-2222-2222-2222-222222222222',
   repeat('b', 32), 'Data Co-op', 'Globex Labs', 'Remote', now(), 'Analyse things.',
   'https://northeastern-csm.symplicity.com/students/app/jobs/detail/' || repeat('b', 32),
   60, '{sql}', '{resume}');

insert into public.applications (id, user_id, job_id)
select ('aaaaaaaa-0000-0000-0001-' || lpad(n::text, 12, '0'))::uuid,
       '11111111-1111-1111-1111-111111111111',
       ('aaaaaaaa-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid
from generate_series(1, 30) n
where n not between 20 and 23;

insert into public.applications (id, user_id, job_id) values
  ('bbbbbbbb-0000-0000-0001-00000000000b', '22222222-2222-2222-2222-222222222222',
   'bbbbbbbb-0000-0000-0000-00000000000b');

-- Setup helper (postgres only): one legal move as the given actor.
create function pg_temp.mv(p_n int, p_actor text, p_to text) returns void language plpgsql as $$
begin
  if p_actor = 'web' then
    perform set_config('request.jwt.claims', '{"role":"authenticated"}', true);
    perform set_config('app.actor', '', true);
  else
    perform set_config('request.jwt.claims', '{}', true);
    perform set_config('app.actor', p_actor, true);
  end if;
  update public.applications
     set status = p_to::public.application_status,
         failure_reason = case when p_to = 'failed' then 'test failure' else failure_reason end
   where id = ('aaaaaaaa-0000-0000-0001-' || lpad(p_n::text, 12, '0'))::uuid;
  perform set_config('app.actor', '', true);
  perform set_config('request.jwt.claims', '{}', true);
end $$;

create function pg_temp.app(p_n int) returns uuid language sql as $$
  select ('aaaaaaaa-0000-0000-0001-' || lpad(p_n::text, 12, '0'))::uuid
$$;

create function pg_temp.st(p_n int) returns text language sql as $$
  select status::text from public.applications
   where id = ('aaaaaaaa-0000-0000-0001-' || lpad(p_n::text, 12, '0'))::uuid
$$;

-- Walk rows into their starting states.
select pg_temp.mv(n, 'web', 'tailoring') from unnest(array[3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 15, 16, 17, 18, 19, 25]) n;
select pg_temp.mv(n, 'agent', 'pending_approval') from unnest(array[3, 4, 5, 6, 11, 12, 13, 16, 18, 25]) n;
select pg_temp.mv(n, 'agent', 'failed') from unnest(array[7, 17]) n;
select pg_temp.mv(n, 'web', 'skipped') from unnest(array[8, 24]) n;
-- 6: approved -> submitting -> failed (submit failed, approved_at set)
select pg_temp.mv(n, 'web', 'approved') from unnest(array[6, 11, 12, 13, 18]) n;
select pg_temp.mv(n, 'agent', 'submitting') from unnest(array[6, 12, 13]) n;
select pg_temp.mv(6, 'agent', 'failed');
-- 27: same walk to failed (approved_at set), then its deadline passes (Retry past the deadline).
select pg_temp.mv(27, 'web', 'tailoring');
select pg_temp.mv(27, 'agent', 'pending_approval');
select pg_temp.mv(27, 'web', 'approved');
select pg_temp.mv(27, 'agent', 'submitting');
select pg_temp.mv(27, 'agent', 'failed');
update public.jobs set deadline = now() - interval '1 day'
 where id = 'aaaaaaaa-0000-0000-0000-000000000027';

-- Documents on application 4: resume v2, cover_letter v1, resume has a pending Redo.
insert into public.tailored_documents (user_id, application_id, doc_type, content_json, version, pending_request) values
  ('11111111-1111-1111-1111-111111111111', pg_temp.app(4), 'resume', '{"v": 2}', 2, 'redo'),
  ('11111111-1111-1111-1111-111111111111', pg_temp.app(4), 'cover_letter', '{"v": 1}', 1, 'none');

-- Job 26 needs a manual application (Open on NUworks, no Tailor).
update public.jobs set manual_reason = 'requires references'
 where id = 'aaaaaaaa-0000-0000-0000-000000000026';
-- Restore past the deadline (24) and Approve past the deadline (25).
update public.jobs set deadline = now() - interval '1 day'
 where id in ('aaaaaaaa-0000-0000-0000-000000000024', 'aaaaaaaa-0000-0000-0000-000000000025');

select is(pg_temp.st(4), 'pending_approval', 'setup: application 4 walked legally to pending_approval');
select is(pg_temp.st(6), 'failed', 'setup: application 6 walked legally to failed after submitting');
select ok((select approved_at is not null from public.applications where id = pg_temp.app(6)),
  'FR-APR-3 setup: Approve on application 6 set approved_at');

-- ---------------------------------------------------------------- agent-claim JWT (FR-APR-3, read-only)
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","agent":true}';
select is_empty($$update public.applications set status = 'approved' where id = pg_temp.app(4) returning 1$$,
  'FR-APR-3 agent-claim token cannot Approve (pending_approval -> approved)');
select is_empty($$update public.applications set status = 'tailoring' where id = pg_temp.app(1) returning 1$$,
  'FR-APR-5 agent-claim token cannot Tailor (new_match -> tailoring)');
reset role;
select is(pg_temp.st(4), 'pending_approval', 'FR-APR-3 application 4 unchanged after agent-claim Approve');
select is(pg_temp.st(1), 'new_match', 'FR-APR-5 application 1 unchanged after agent-claim Tailor');

-- ---------------------------------------------------------------- web client (student A)
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';

-- web attempting agent moves (FR-APR-5 Review Focus 1)
select throws_ok($$update public.applications set status = 'submitting' where id = pg_temp.app(11)$$,
  '23514', 'illegal transition approved -> submitting', 'FR-APR-5 web cannot move approved -> submitting');
select throws_ok($$update public.applications set status = 'submitted' where id = pg_temp.app(12)$$,
  '23514', 'illegal transition submitting -> submitted', 'FR-APR-6 web cannot move submitting -> submitted');
select throws_ok($$update public.applications set status = 'submitted' where id = pg_temp.app(5)$$,
  '23514', 'illegal transition pending_approval -> submitted', 'FR-APR-3 web cannot skip straight to submitted');
-- a student cannot borrow the agent path by setting app.actor
set local app.actor = 'agent';
select throws_ok($$update public.applications set status = 'submitting' where id = pg_temp.app(11)$$,
  '23514', null, 'FR-APR-5 web with app.actor = agent still cannot move approved -> submitting');
set local app.actor = '';

-- Tailor refused when the job needs a manual application
select throws_ok($$update public.applications set status = 'tailoring' where id = pg_temp.app(26)$$,
  '23514', null, 'FR-APR-5 web cannot Tailor a job with manual_reason');

-- Approve blocked by a pending Redo (FR-APR-3 Review Focus 7)
select throws_ok($$update public.applications set status = 'approved' where id = pg_temp.app(4)$$,
  '23514', null, 'FR-APR-3 Approve refused while a document has pending_request = redo');
reset role;
select is(pg_temp.st(4), 'pending_approval', 'FR-APR-3 application 4 still pending_approval after refused Approve');
update public.tailored_documents set pending_request = 'none' where application_id = pg_temp.app(4);
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';

-- Approve past the job deadline (FR-APR-7)
select throws_ok($$update public.applications set status = 'approved' where id = pg_temp.app(25)$$,
  '23514', null, 'FR-APR-7 Approve refused after the job deadline');
-- Restore past the job deadline
select throws_ok($$update public.applications set status = 'new_match' where id = pg_temp.app(24)$$,
  '23514', null, 'FR-APR-5 Restore (skipped -> new_match) refused after the job deadline');
-- Retry split by approved_at (Review Focus 2)
select throws_ok($$update public.applications set status = 'approved' where id = pg_temp.app(7)$$,
  '23514', null, 'FR-APR-5 failed -> approved refused when approved_at is null');
select throws_ok($$update public.applications set status = 'tailoring' where id = pg_temp.app(6)$$,
  '23514', null, 'FR-APR-5 failed -> tailoring refused when approved_at is set');

select throws_ok($$update public.applications set status = 'approved' where id = pg_temp.app(27)$$,
  '23514', null, 'FR-APR-5 failed -> approved (Retry submit) refused after the job deadline');

-- the 8 web rows
select lives_ok($$update public.applications set status = 'tailoring' where id = pg_temp.app(1)$$,
  'FR-APR-5 web new_match -> tailoring');
select lives_ok($$update public.applications set status = 'skipped' where id = pg_temp.app(2)$$,
  'FR-APR-5 web new_match -> skipped');
select lives_ok($$update public.applications set status = 'tailoring' where id = pg_temp.app(3)$$,
  'FR-APR-5 web pending_approval -> tailoring (Redo / Edit)');
select lives_ok($$update public.applications set status = 'approved' where id = pg_temp.app(4)$$,
  'FR-APR-3 web pending_approval -> approved');
select lives_ok($$update public.applications set status = 'skipped' where id = pg_temp.app(5)$$,
  'FR-APR-5 web pending_approval -> skipped');
select lives_ok($$update public.applications set status = 'approved' where id = pg_temp.app(6)$$,
  'FR-APR-5 web failed -> approved (Retry submit, approved_at set)');
select lives_ok($$update public.applications set status = 'tailoring' where id = pg_temp.app(7)$$,
  'FR-APR-5 web failed -> tailoring (Retry generation, approved_at null)');
select lives_ok($$update public.applications set status = 'new_match' where id = pg_temp.app(8)$$,
  'FR-APR-5 web skipped -> new_match (Restore, no deadline)');
select is((select failure_reason from public.applications where id = pg_temp.app(6)), null,
  'FR-APR-8 Retry submit (failed -> approved) clears failure_reason');
select is((select failure_reason from public.applications where id = pg_temp.app(7)), null,
  'FR-APR-8 Retry generation (failed -> tailoring) clears failure_reason');
reset role;

select is(array(select pg_temp.st(n) from generate_series(1, 8) n),
  array['tailoring', 'skipped', 'tailoring', 'approved', 'skipped', 'approved', 'tailoring', 'new_match'],
  'FR-APR-5 web rows landed in their target statuses');
select is((select approved_versions from public.applications where id = pg_temp.app(4)),
  '{"resume": 2, "cover_letter": 1}'::jsonb, 'FR-APR-3 Approve stores {doc_type: version} in approved_versions');
select ok((select approved_at is not null from public.applications where id = pg_temp.app(4)),
  'FR-APR-3 Approve sets approved_at');
select is(pg_temp.st(25), 'pending_approval', 'FR-APR-7 application 25 unchanged after refused Approve');
select is(pg_temp.st(24), 'skipped', 'FR-APR-5 application 24 unchanged after refused Restore');
select is(pg_temp.st(26), 'new_match', 'FR-APR-5 application 26 unchanged after refused Tailor');
select is(array[pg_temp.st(11), pg_temp.st(12)], array['approved', 'submitting'],
  'FR-APR-5 rows unchanged after web attempts at agent moves');

-- ---------------------------------------------------------------- function privileges (42501)
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
select throws_ok($$select public.agent_set_status('11111111-1111-1111-1111-111111111111', pg_temp.app(9), 'pending_approval')$$,
  '42501', null, 'FR-APR-5 authenticated cannot execute agent_set_status');
select throws_ok($$select public.expire_overdue()$$,
  '42501', null, 'FR-APR-7 authenticated cannot execute expire_overdue');
reset role;
select is(pg_temp.st(9), 'tailoring', 'FR-APR-5 application 9 unchanged after denied agent_set_status');

-- ---------------------------------------------------------------- agent (service_role -> agent_set_status)
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';

-- cross-tenant: B's user id with A's application id changes nothing
select lives_ok($$select public.agent_set_status('22222222-2222-2222-2222-222222222222', pg_temp.app(19), 'pending_approval')$$,
  'FR-APR-5 agent_set_status with another student''s user id runs');
select is(pg_temp.st(19), 'tailoring', 'FR-APR-5 agent_set_status with another student''s user id changes 0 rows');

-- reason required for failed
select throws_ok($$select public.agent_set_status('11111111-1111-1111-1111-111111111111', pg_temp.app(10), 'failed', null)$$,
  '23514', null, 'FR-APR-8 agent_set_status to failed without a reason throws');
select is(pg_temp.st(10), 'tailoring', 'FR-APR-8 application 10 unchanged after reasonless failed');

-- web moves are refused on the agent path
select throws_ok($$select public.agent_set_status('11111111-1111-1111-1111-111111111111', pg_temp.app(25), 'approved')$$,
  '23514', null, 'FR-APR-3 agent cannot Approve (pending_approval -> approved)');

-- the 5 agent rows
select lives_ok($$select public.agent_set_status('11111111-1111-1111-1111-111111111111', pg_temp.app(9), 'pending_approval')$$,
  'FR-APR-5 agent tailoring -> pending_approval');
select lives_ok($$select public.agent_set_status('11111111-1111-1111-1111-111111111111', pg_temp.app(10), 'failed', 'generation failed')$$,
  'FR-APR-5 agent tailoring -> failed (with reason)');
select lives_ok($$select public.agent_set_status('11111111-1111-1111-1111-111111111111', pg_temp.app(11), 'submitting')$$,
  'FR-APR-5 agent approved -> submitting');
select lives_ok($$select public.agent_set_status('11111111-1111-1111-1111-111111111111', pg_temp.app(12), 'submitted')$$,
  'FR-APR-6 agent submitting -> submitted');
select lives_ok($$select public.agent_set_status('11111111-1111-1111-1111-111111111111', pg_temp.app(13), 'failed', 'upload rejected')$$,
  'FR-APR-5 agent submitting -> failed (with reason)');

-- submitted is terminal (FR-APR-6)
select throws_ok($$select public.agent_set_status('11111111-1111-1111-1111-111111111111', pg_temp.app(12), 'failed', 'again')$$,
  '23514', null, 'FR-APR-6 submitted is terminal');
reset role;

select is(array(select pg_temp.st(n) from generate_series(9, 13) n),
  array['pending_approval', 'failed', 'submitting', 'submitted', 'failed'],
  'FR-APR-5 agent rows landed in their target statuses');
select is((select failure_reason from public.applications where id = pg_temp.app(10)),
  'generation failed', 'FR-APR-8 agent_set_status stores failure_reason');
select is((select failure_reason from public.applications where id = pg_temp.app(13)),
  'upload rejected', 'FR-APR-8 agent_set_status stores failure_reason on submit failure');
select ok((select submitted_at is not null from public.applications where id = pg_temp.app(12)),
  'FR-APR-6 submitting -> submitted sets submitted_at');
select is(pg_temp.st(25), 'pending_approval', 'FR-APR-3 application 25 unchanged after agent Approve attempt');

-- ---------------------------------------------------------------- system (expire_overdue)
-- Clear deadlines 25 and 27 so only 14..18 are overdue: 14 new_match, 15 tailoring, 16 pending_approval,
-- 17 failed expire; 18 approved stays. 24 (skipped, overdue) is not expirable.
update public.jobs set deadline = null
 where id in ('aaaaaaaa-0000-0000-0000-000000000025', 'aaaaaaaa-0000-0000-0000-000000000027');
-- expire_overdue sweeps every student: clear other students' deadlines (rolled back at the end) so
-- rows already in a shared local stack do not change the count.
update public.jobs set deadline = null
 where user_id not in ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222');
update public.jobs set deadline = now() - interval '1 hour'
 where id in (select ('aaaaaaaa-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid from generate_series(14, 18) n);

set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select lives_ok($$select set_config('test.expired', public.expire_overdue()::text, true)$$,
  'FR-APR-7 service_role runs expire_overdue');
reset role;
select is(current_setting('test.expired', true), '4', 'FR-APR-7 expire_overdue returns the number of rows expired');
select is(current_setting('app.actor', true), '',
  'FR-APR-5 app.actor does not leak past agent_set_status or expire_overdue');
select is(array(select pg_temp.st(n) from generate_series(14, 18) n),
  array['expired', 'expired', 'expired', 'expired', 'approved'],
  'FR-APR-7 system new_match/tailoring/pending_approval/failed -> expired; approved untouched');

-- ---------------------------------------------------------------- insert guard (any role)
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select throws_ok($$insert into public.applications (user_id, job_id, status)
  values ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-000000000020', 'approved')$$,
  '23514', null, 'FR-APR-3 service_role cannot insert an approved application');
select throws_ok($$insert into public.applications (user_id, job_id, approved_at)
  values ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-000000000022', now())$$,
  '23514', null, 'FR-APR-3 service_role cannot insert a new_match row with approved_at set');
reset role;
select throws_ok($$insert into public.applications (user_id, job_id, status)
  values ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-000000000021', 'approved')$$,
  '23514', null, 'FR-APR-3 postgres cannot insert an approved application');
select lives_ok($$insert into public.applications (user_id, job_id)
  values ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-000000000023')$$,
  'FR-APR-5 inserting a plain new_match application still works');

select * from finish();
rollback;
