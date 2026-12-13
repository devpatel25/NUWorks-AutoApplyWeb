-- FR-ONB-1, FR-ONB-4, FR-APR-6, FR-AGT-3: core tables, constraints and two-student RLS.
-- Foundation plan Task 4. Student A = 1111..., student B = 2222... (fictional emails only).
-- Owner inserts only search_configs; jobs, applications and tailored_documents are seeded
-- as postgres because only the server creates them. RLS-filtered updates return 0 rows;
-- column-grant violations and missing grants raise 42501.
create extension if not exists pgtap with schema extensions;

begin;
select plan(104);

-- ---------------------------------------------------------------- seed (as postgres)
insert into auth.users (id, email, aud, role) values
  ('11111111-1111-1111-1111-111111111111', 'a@northeastern.edu', 'authenticated', 'authenticated'),
  ('22222222-2222-2222-2222-222222222222', 'b@northeastern.edu', 'authenticated', 'authenticated');

insert into public.jobs (id, user_id, nuworks_job_id, title, employer, location, postdate,
                         description, url, score, matched_terms, required_docs) values
  ('aaaaaaaa-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111',
   repeat('a', 32), 'Software Co-op', 'Acme Widgets', 'Boston, MA', now(), 'Build things.',
   'https://northeastern-csm.symplicity.com/students/app/jobs/detail/' || repeat('a', 32),
   80, '{python}', '{resume}'),
  ('bbbbbbbb-0000-0000-0000-00000000000b', '22222222-2222-2222-2222-222222222222',
   repeat('b', 32), 'Data Co-op', 'Globex Labs', 'Remote', now(), 'Analyse things.',
   'https://northeastern-csm.symplicity.com/students/app/jobs/detail/' || repeat('b', 32),
   60, '{sql}', '{resume}');

insert into public.applications (id, user_id, job_id) values
  ('aaaaaaaa-0000-0000-0000-0000000000a1', '11111111-1111-1111-1111-111111111111',
   'aaaaaaaa-0000-0000-0000-00000000000a'),
  ('bbbbbbbb-0000-0000-0000-0000000000b1', '22222222-2222-2222-2222-222222222222',
   'bbbbbbbb-0000-0000-0000-00000000000b');

insert into public.tailored_documents (id, user_id, application_id, doc_type, content_json) values
  ('aaaaaaaa-0000-0000-0000-0000000000d1', '11111111-1111-1111-1111-111111111111',
   'aaaaaaaa-0000-0000-0000-0000000000a1', 'resume', '{"v": "original"}');

insert into public.search_configs (user_id) values ('22222222-2222-2222-2222-222222222222');

-- ---------------------------------------------------------------- schema basics
select is((select email from public.profiles where user_id = '11111111-1111-1111-1111-111111111111'),
  'a@northeastern.edu', 'FR-ONB-1 handle_new_user creates profiles row with the auth email');
select is((select count(*) from pg_class
           where relnamespace = 'public'::regnamespace and relrowsecurity
             and relname in ('profiles', 'search_configs', 'jobs', 'applications', 'tailored_documents')),
  5::bigint, 'RLS enabled on all five core tables');
select is((select status::text from public.applications where id = 'aaaaaaaa-0000-0000-0000-0000000000a1'),
  'new_match', 'FR-APR-5 applications.status defaults to new_match');
select is((select pending_request::text from public.tailored_documents where id = 'aaaaaaaa-0000-0000-0000-0000000000d1'),
  'none', 'tailored_documents.pending_request defaults to none');
select is((select version from public.tailored_documents where id = 'aaaaaaaa-0000-0000-0000-0000000000d1'),
  1, 'tailored_documents.version defaults to 1');

-- ---------------------------------------------------------------- owner A
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';

-- profiles
select is((select email from public.profiles where user_id = '11111111-1111-1111-1111-111111111111'),
  'a@northeastern.edu', 'FR-ONB-1 owner selects own profile');
select isnt_empty($$update public.profiles set display_name = 'Alice'
  where user_id = '11111111-1111-1111-1111-111111111111' returning 1$$, 'FR-ONB-1 owner updates own profile');
select throws_ok($$update public.profiles set email = 'b@northeastern.edu'
  where user_id = '11111111-1111-1111-1111-111111111111'$$, '42501', null, 'FR-ONB-1 client cannot write profiles.email');
select throws_ok($$update public.profiles set user_id = '22222222-2222-2222-2222-222222222222'
  where user_id = '11111111-1111-1111-1111-111111111111'$$, '42501', null, 'owner cannot change profiles.user_id');
select throws_ok($$insert into public.profiles (user_id, email)
  values ('11111111-1111-1111-1111-111111111111', 'a@northeastern.edu')$$, '42501', null,
  'FR-ONB-1 client cannot insert profiles (handle_new_user only)');

-- server-owned profile columns (PRD section 5 column grants)
select throws_ok($$update public.profiles set profile_version = 99
  where user_id = '11111111-1111-1111-1111-111111111111'$$, '42501', null,
  'FR-ONB-1 client cannot write profiles.profile_version');
select throws_ok($$update public.profiles set first_scrape_done_at = now()
  where user_id = '11111111-1111-1111-1111-111111111111'$$, '42501', null,
  'FR-ONB-1 client cannot write profiles.first_scrape_done_at');
select throws_ok($$update public.profiles set updated_at = now()
  where user_id = '11111111-1111-1111-1111-111111111111'$$, '42501', null,
  'FR-ONB-1 client cannot write profiles.updated_at');
select isnt_empty($$update public.profiles set display_name = 'Alice', profile_json = '{"skills": ["sql"]}',
  github_username = 'alice-dev', transcript_added = true, setup_step = 'filters'
  where user_id = '11111111-1111-1111-1111-111111111111' returning 1$$,
  'FR-ONB-1 owner writes the student-owned profile columns');
select is((select profile_version from public.profiles where user_id = '11111111-1111-1111-1111-111111111111'),
  2, 'FR-ONB-1 profile_json change bumps profile_version by 1');
update public.profiles set setup_step = 'feed', profile_json = '{"skills": ["sql"]}'
  where user_id = '11111111-1111-1111-1111-111111111111';
select is((select profile_version from public.profiles where user_id = '11111111-1111-1111-1111-111111111111'),
  2, 'FR-ONB-1 profile_version unchanged when profile_json is unchanged');

-- search_configs
select lives_ok($$insert into public.search_configs (user_id) values ('11111111-1111-1111-1111-111111111111')$$,
  'FR-ONB-4 owner inserts own search_configs');
select is((select posted_within_days from public.search_configs where user_id = '11111111-1111-1111-1111-111111111111'),
  30, 'FR-ONB-4 posted_within_days defaults to 30');
select is((select check_interval_min from public.search_configs where user_id = '11111111-1111-1111-1111-111111111111'),
  30, 'FR-ONB-4 check_interval_min defaults to 30');
select is((select filter_version from public.search_configs where user_id = '11111111-1111-1111-1111-111111111111'),
  1, 'FR-ONB-4 filter_version defaults to 1');
select isnt_empty($$update public.search_configs set exclude_keywords = '{senior}'
  where user_id = '11111111-1111-1111-1111-111111111111' returning 1$$, 'FR-ONB-4 owner updates own search_configs');
select throws_ok($$update public.search_configs set posted_within_days = 21
  where user_id = '11111111-1111-1111-1111-111111111111'$$, '23514', null, 'FR-ONB-4 posted_within_days = 21 rejected');
select lives_ok($$update public.search_configs set posted_within_days = 60
  where user_id = '11111111-1111-1111-1111-111111111111'$$, 'FR-ONB-4 posted_within_days = 60 accepted');

-- jobs (select only)
select isnt_empty($$select 1 from public.jobs where id = 'aaaaaaaa-0000-0000-0000-00000000000a'$$,
  'FR-AGT-3 owner selects own job');
select throws_ok($$insert into public.jobs (user_id, nuworks_job_id, title, employer, location, postdate, description, url, score)
  values ('11111111-1111-1111-1111-111111111111', repeat('c', 32), 'x', 'E', 'L', now(), 'D',
          'https://northeastern-csm.symplicity.com/x', 1)$$, '42501', null, 'FR-AGT-3 client cannot insert jobs');
select throws_ok($$update public.jobs set title = 'x' where id = 'aaaaaaaa-0000-0000-0000-00000000000a'$$,
  '42501', null, 'FR-AGT-3 client cannot update jobs');

-- applications
select isnt_empty($$select 1 from public.applications where id = 'aaaaaaaa-0000-0000-0000-0000000000a1'$$,
  'FR-APR-6 owner selects own application');
select isnt_empty($$update public.applications set outcome = 'interview', outcome_at = now()
  where id = 'aaaaaaaa-0000-0000-0000-0000000000a1' returning 1$$, 'FR-ANL-2 owner sets outcome');
select throws_ok($$insert into public.applications (user_id, job_id)
  values ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-00000000000a')$$,
  '42501', null, 'FR-APR-6 client cannot insert applications');
select throws_ok($$update public.applications set approved_at = now()
  where id = 'aaaaaaaa-0000-0000-0000-0000000000a1'$$, '42501', null, 'FR-APR-3 client cannot set approved_at');
select throws_ok($$update public.applications set submitted_at = now()
  where id = 'aaaaaaaa-0000-0000-0000-0000000000a1'$$, '42501', null, 'FR-APR-6 client cannot set submitted_at');
select throws_ok($$update public.applications set approved_versions = '{"resume": 1}'
  where id = 'aaaaaaaa-0000-0000-0000-0000000000a1'$$, '42501', null, 'FR-APR-3 client cannot set approved_versions');

-- tailored_documents
select isnt_empty($$select 1 from public.tailored_documents where id = 'aaaaaaaa-0000-0000-0000-0000000000d1'$$,
  'FR-TLR-6 owner selects own document');
select throws_ok($$insert into public.tailored_documents (user_id, application_id, doc_type, content_json, pdf_path)
  values ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-0000000000a1', 'cover_letter', '{}', '11111111-1111-1111-1111-111111111111/aaaaaaaa-0000-0000-0000-0000000000a1/cover_letter.pdf')$$,
  '42501', null, 'FR-TLR-6 client cannot insert tailored_documents');
select is_empty($$update public.tailored_documents set content_json = '{"v": "edited"}'
  where id = 'aaaaaaaa-0000-0000-0000-0000000000d1' returning 1$$,
  'FR-TLR-7 no document edit while application is not pending_approval');
select throws_ok($$update public.tailored_documents set version = 9
  where id = 'aaaaaaaa-0000-0000-0000-0000000000d1'$$, '42501', null, 'FR-APR-3 client cannot set document version');

-- deletes: no delete grant or policy on any table
select throws_ok($$delete from public.profiles where user_id = '11111111-1111-1111-1111-111111111111'$$,
  '42501', null, 'owner cannot delete profiles');
select throws_ok($$delete from public.search_configs where user_id = '11111111-1111-1111-1111-111111111111'$$,
  '42501', null, 'owner cannot delete search_configs');
select throws_ok($$delete from public.jobs where id = 'aaaaaaaa-0000-0000-0000-00000000000a'$$,
  '42501', null, 'owner cannot delete jobs');
select throws_ok($$delete from public.applications where id = 'aaaaaaaa-0000-0000-0000-0000000000a1'$$,
  '42501', null, 'owner cannot delete applications');
select throws_ok($$delete from public.tailored_documents where id = 'aaaaaaaa-0000-0000-0000-0000000000d1'$$,
  '42501', null, 'owner cannot delete tailored_documents');

-- parent application walks legally to pending_approval (FR-APR-5 status guard): Tailor as the
-- web client, then tailoring -> pending_approval as the agent via agent_set_status. Then the owner may edit.
update public.applications set status = 'tailoring' where id = 'aaaaaaaa-0000-0000-0000-0000000000a1';
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
do $$ begin
  perform public.agent_set_status('11111111-1111-1111-1111-111111111111',
    'aaaaaaaa-0000-0000-0000-0000000000a1', 'pending_approval');
end $$;
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
select isnt_empty($$update public.tailored_documents set content_json = '{"v": "edited"}', redo_note = 'shorter',
  pending_request = 'redo' where id = 'aaaaaaaa-0000-0000-0000-0000000000d1' returning 1$$,
  'FR-TLR-7 owner edits document while application is pending_approval');

-- ---------------------------------------------------------------- other student B
set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';

select is_empty($$select 1 from public.profiles where user_id = '11111111-1111-1111-1111-111111111111'$$,
  'FR-ONB-1 B cannot read A profile');
select is_empty($$select 1 from public.search_configs where user_id = '11111111-1111-1111-1111-111111111111'$$,
  'FR-ONB-4 B cannot read A search_configs');
select is_empty($$select 1 from public.jobs where user_id = '11111111-1111-1111-1111-111111111111'$$,
  'FR-AGT-3 B cannot read A jobs');
select is_empty($$select 1 from public.applications where user_id = '11111111-1111-1111-1111-111111111111'$$,
  'FR-APR-6 B cannot read A applications');
select is_empty($$select 1 from public.tailored_documents where user_id = '11111111-1111-1111-1111-111111111111'$$,
  'FR-TLR-6 B cannot read A tailored_documents');
select isnt_empty($$select 1 from public.jobs where user_id = '22222222-2222-2222-2222-222222222222'$$,
  'B still reads own jobs');

select is_empty($$update public.profiles set display_name = 'hacked'
  where user_id = '11111111-1111-1111-1111-111111111111' returning 1$$, 'FR-ONB-1 B cannot update A profile');
select is_empty($$update public.search_configs set exclude_keywords = '{hacked}'
  where user_id = '11111111-1111-1111-1111-111111111111' returning 1$$, 'FR-ONB-4 B cannot update A search_configs');
select throws_ok($$update public.jobs set title = 'hacked' where id = 'aaaaaaaa-0000-0000-0000-00000000000a'$$,
  '42501', null, 'FR-AGT-3 B cannot update A jobs (no update grant)');
select is_empty($$update public.applications set outcome = 'reject'
  where id = 'aaaaaaaa-0000-0000-0000-0000000000a1' returning 1$$, 'FR-APR-6 B cannot update A application');
select is_empty($$update public.tailored_documents set content_json = '{"v": "hacked"}'
  where id = 'aaaaaaaa-0000-0000-0000-0000000000d1' returning 1$$, 'FR-TLR-7 B cannot update A document');

select throws_ok($$insert into public.profiles (user_id, display_name)
  values ('11111111-1111-1111-1111-111111111111', 'hacked')$$, '42501', null, 'FR-ONB-1 B cannot insert profile as A');
select throws_ok($$insert into public.search_configs (user_id)
  values ('11111111-1111-1111-1111-111111111111')$$, '42501', null, 'FR-ONB-4 B cannot insert search_configs as A');
select throws_ok($$insert into public.jobs (user_id, nuworks_job_id, title, employer, location, postdate, description, url, score)
  values ('11111111-1111-1111-1111-111111111111', repeat('d', 32), 'x', 'E', 'L', now(), 'D',
          'https://northeastern-csm.symplicity.com/x', 1)$$, '42501', null, 'FR-AGT-3 B cannot insert job as A');
select throws_ok($$insert into public.applications (user_id, job_id)
  values ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-00000000000a')$$,
  '42501', null, 'FR-APR-6 B cannot insert application as A');
select throws_ok($$insert into public.tailored_documents (user_id, application_id, doc_type, content_json, pdf_path)
  values ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-0000000000a1', 'cover_letter', '{}', '11111111-1111-1111-1111-111111111111/aaaaaaaa-0000-0000-0000-0000000000a1/cover_letter.pdf')$$,
  '42501', null, 'FR-TLR-6 B cannot insert document as A');

-- A's rows are intact after B's denied writes
reset role;
select is((select display_name from public.profiles where user_id = '11111111-1111-1111-1111-111111111111'),
  'Alice', 'A profile unchanged after B writes');
select is((select exclude_keywords from public.search_configs where user_id = '11111111-1111-1111-1111-111111111111'),
  '{senior}'::text[], 'A search_configs unchanged after B writes');
select is((select title from public.jobs where id = 'aaaaaaaa-0000-0000-0000-00000000000a'),
  'Software Co-op', 'A job unchanged after B writes');
select is((select outcome::text from public.applications where id = 'aaaaaaaa-0000-0000-0000-0000000000a1'),
  'interview', 'A application unchanged after B writes');
select is((select content_json from public.tailored_documents where id = 'aaaaaaaa-0000-0000-0000-0000000000d1'),
  '{"v": "edited"}'::jsonb, 'A document unchanged after B writes');

-- ---------------------------------------------------------------- anon
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select throws_ok($$select 1 from public.profiles$$, '42501', null, 'anon denied on profiles');
select throws_ok($$select 1 from public.search_configs$$, '42501', null, 'anon denied on search_configs');
select throws_ok($$select 1 from public.jobs$$, '42501', null, 'anon denied on jobs');
select throws_ok($$select 1 from public.applications$$, '42501', null, 'anon denied on applications');
select throws_ok($$select 1 from public.tailored_documents$$, '42501', null, 'anon denied on tailored_documents');
select throws_ok($$insert into public.search_configs (user_id) values ('11111111-1111-1111-1111-111111111111')$$,
  '42501', null, 'anon cannot insert search_configs');

-- ---------------------------------------------------------------- agent-claim JWT for A (read-only)
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","agent":true}';
select is(public.is_agent(), true, 'is_agent() true with agent claim');
select isnt_empty($$select 1 from public.profiles where user_id = '11111111-1111-1111-1111-111111111111'$$,
  'agent token reads own profile');
select isnt_empty($$select 1 from public.applications where id = 'aaaaaaaa-0000-0000-0000-0000000000a1'$$,
  'agent token reads own applications (Realtime)');
select is_empty($$update public.profiles set display_name = 'agent'
  where user_id = '11111111-1111-1111-1111-111111111111' returning 1$$, 'agent token cannot update profiles');
select is_empty($$update public.search_configs set exclude_keywords = '{agent}'
  where user_id = '11111111-1111-1111-1111-111111111111' returning 1$$, 'agent token cannot update search_configs');
select is_empty($$update public.applications set outcome = 'ghosted'
  where id = 'aaaaaaaa-0000-0000-0000-0000000000a1' returning 1$$, 'agent token cannot update applications');
select is_empty($$update public.tailored_documents set redo_note = 'agent'
  where id = 'aaaaaaaa-0000-0000-0000-0000000000d1' returning 1$$, 'agent token cannot update tailored_documents');
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
select is(public.is_agent(), false, 'is_agent() false without agent claim');
reset role;

-- ---------------------------------------------------------------- FR-ONB-1 domain checks
select throws_ok($$insert into public.profiles (user_id, email)
  values ('33333333-3333-3333-3333-333333333333', 'a@gmail.com')$$, '23514', null,
  'FR-ONB-1 non-northeastern email rejected');
select is(public.hook_before_user_created('{"user":{"email":"a@gmail.com"}}'::jsonb) -> 'error' ->> 'http_code',
  '403', 'FR-ONB-1 auth hook refuses non-northeastern signup');
select is(public.hook_before_user_created('{"user":{"email":"a@northeastern.edu.evil.com"}}'::jsonb) -> 'error' ->> 'http_code',
  '403', 'FR-ONB-1 auth hook refuses northeastern.edu as a subdomain prefix');
select is(public.hook_before_user_created('{"user":{"email":"a@notnortheastern.edu"}}'::jsonb) -> 'error' ->> 'http_code',
  '403', 'FR-ONB-1 auth hook refuses look-alike domain');
select is(public.hook_before_user_created('{"user":{"phone":"15555550100"}}'::jsonb) -> 'error' ->> 'http_code',
  '403', 'FR-ONB-1 auth hook refuses signup without an email');
select is(public.hook_before_user_created('{"user":{"email":"x@northeastern.edu"}}'::jsonb),
  '{}'::jsonb, 'FR-ONB-1 auth hook allows northeastern email');
select is(public.hook_before_user_created('{"user":{"email":"X@NorthEastern.EDU"}}'::jsonb),
  '{}'::jsonb, 'FR-ONB-1 auth hook allows mixed-case northeastern email');
select ok(has_function_privilege('supabase_auth_admin', 'public.hook_before_user_created(jsonb)', 'execute'),
  'FR-ONB-1 supabase_auth_admin can execute the hook');
select ok(not has_function_privilege('authenticated', 'public.hook_before_user_created(jsonb)', 'execute'),
  'FR-ONB-1 authenticated cannot execute the hook');
select ok(not has_function_privilege('anon', 'public.hook_before_user_created(jsonb)', 'execute'),
  'FR-ONB-1 anon cannot execute the hook');
select throws_ok($$update auth.users set email = 'a@gmail.com'
  where id = '11111111-1111-1111-1111-111111111111'$$, null, null,
  'FR-ONB-1 auth email cannot change to another domain');
select lives_ok($$update auth.users set email = 'a2@northeastern.edu'
  where id = '22222222-2222-2222-2222-222222222222'$$, 'FR-ONB-1 auth email may change within northeastern.edu');

-- ---------------------------------------------------------------- constraints (as postgres)
select throws_ok($$insert into public.jobs (user_id, nuworks_job_id, title, employer, location, postdate, description, url, score)
  values ('11111111-1111-1111-1111-111111111111', repeat('a', 32), 'dup', 'E', 'L', now(), 'D',
          'https://northeastern-csm.symplicity.com/x', 1)$$, '23505', null, 'FR-AGT-3 duplicate job rejected');
select lives_ok($$insert into public.jobs (user_id, nuworks_job_id, title, employer, location, postdate, description, url, score)
  values ('22222222-2222-2222-2222-222222222222', repeat('a', 32), 'same posting', 'E', 'L', now(), 'D',
          'https://northeastern-csm.symplicity.com/x', 1)$$, 'FR-AGT-3 same posting allowed for another student');
select throws_ok($$insert into public.applications (user_id, job_id)
  values ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-00000000000a')$$,
  '23505', null, 'FR-APR-6 one application per job');
select throws_ok($$insert into public.jobs (user_id, nuworks_job_id, title, employer, location, postdate, description, url, score)
  values ('11111111-1111-1111-1111-111111111111', 'not-a-job-id', 'x', 'E', 'L', now(), 'D',
          'https://northeastern-csm.symplicity.com/x', 1)$$, '23514', null, 'FR-AGT-3 malformed nuworks_job_id rejected');
select throws_ok($$insert into public.jobs (user_id, nuworks_job_id, title, employer, location, postdate, description, url, score)
  values ('11111111-1111-1111-1111-111111111111', repeat('e', 32), 'x', 'E', 'L', now(), 'D',
          'https://evil.example.com/x', 1)$$, '23514', null, 'FR-AGT-3 non-symplicity url rejected');
select throws_ok($$insert into public.jobs (user_id, nuworks_job_id, title, employer, location, postdate, description, url, score)
  values ('11111111-1111-1111-1111-111111111111', repeat('e', 32), 'x', 'E', 'L', now(), 'D',
          'http://northeastern-csm.symplicity.com/x', 1)$$, '23514', null, 'FR-AGT-3 plain http url rejected');
select throws_ok($$insert into public.jobs (user_id, nuworks_job_id, title, employer, location, postdate, description, url, score)
  values ('11111111-1111-1111-1111-111111111111', repeat('e', 32), 'x', 'E', 'L', now(), 'D',
          'https://northeastern-csm.symplicity.com.evil.com/x', 1)$$, '23514', null, 'FR-AGT-3 look-alike host rejected');
select throws_ok($$insert into public.jobs (user_id, nuworks_job_id, title, employer, location, postdate, description, url, score)
  values ('11111111-1111-1111-1111-111111111111', repeat('e', 32), 'x', 'E', 'L', now(), 'D',
          'https://northeastern-csm.symplicity.com/x', 101)$$, '23514', null, 'FR-AGT-4 score 101 rejected');
select throws_ok($$insert into public.jobs (user_id, nuworks_job_id, title, employer, location, postdate, description, url, score)
  values ('11111111-1111-1111-1111-111111111111', repeat('e', 32), 'x', 'E', 'L', now(), 'D',
          'https://northeastern-csm.symplicity.com/x', -1)$$, '23514', null, 'FR-AGT-4 negative score rejected');
select throws_ok($$insert into public.tailored_documents (user_id, application_id, doc_type, content_json, pdf_path)
  values ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-0000000000a1', 'transcript', '{}', '11111111-1111-1111-1111-111111111111/aaaaaaaa-0000-0000-0000-0000000000a1/transcript.pdf')$$,
  '23514', null, 'FR-TLR-9 transcript is never a tailored document');
select throws_ok($$insert into public.tailored_documents (user_id, application_id, doc_type, content_json, pdf_path)
  values ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-0000000000a1', 'resume', '{}', '11111111-1111-1111-1111-111111111111/aaaaaaaa-0000-0000-0000-0000000000a1/resume.pdf')$$,
  '23505', null, 'FR-TLR-6 one document per type per application');

-- cross-tenant references (plan Review Focus 6)
select throws_ok($$insert into public.applications (user_id, job_id)
  values ('22222222-2222-2222-2222-222222222222', 'aaaaaaaa-0000-0000-0000-00000000000a')$$,
  '23503', null, 'FR-APR-6 B application cannot point at A job');
select throws_ok($$insert into public.tailored_documents (user_id, application_id, doc_type, content_json, pdf_path)
  values ('22222222-2222-2222-2222-222222222222', 'aaaaaaaa-0000-0000-0000-0000000000a1', 'cover_letter', '{}', '22222222-2222-2222-2222-222222222222/aaaaaaaa-0000-0000-0000-0000000000a1/cover_letter.pdf')$$,
  '23503', null, 'FR-TLR-6 B document cannot point at A application');

-- FR-APR-4: Realtime must publish status/document changes to the agent.
select is((select count(*)::int from pg_publication_tables
  where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'applications'),
  1, 'FR-APR-4 applications is in the supabase_realtime publication');
select is((select count(*)::int from pg_publication_tables
  where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'tailored_documents'),
  1, 'FR-APR-4 tailored_documents is in the supabase_realtime publication');

select * from finish();
rollback;
