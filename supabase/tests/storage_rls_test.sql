-- FR-AGT-5, FR-TLR-6: private `resumes` bucket with a folder-per-student policy.
-- Foundation plan Task 6. Student A = 1111..., student B = 2222... (fictional emails only).
-- Only the agent-claim (/session) token writes, and only under its own {user_id}/ prefix.
-- Students read their own folder; nobody but the service role deletes (cleanup is plan 3 cron).
-- storage.protect_delete() blocks every direct SQL delete unless storage.allow_delete_query is
-- 'true' (the Storage API sets it), so the delete checks set it to reach the RLS layer.
create extension if not exists pgtap with schema extensions;

begin;
select plan(21);

-- ---------------------------------------------------------------- seed (as postgres)
insert into auth.users (id, email, aud, role) values
  ('11111111-1111-1111-1111-111111111111', 'a@northeastern.edu', 'authenticated', 'authenticated'),
  ('22222222-2222-2222-2222-222222222222', 'b@northeastern.edu', 'authenticated', 'authenticated');

-- ---------------------------------------------------------------- bucket
select is((select count(*) from storage.buckets where id = 'resumes'), 1::bigint,
  'FR-AGT-5 resumes bucket exists');
select is((select public from storage.buckets where id = 'resumes'), false,
  'FR-AGT-5 resumes bucket is private');

select is((select file_size_limit from storage.buckets where id = 'resumes'), 5242880::bigint,
  'FR-AGT-5 resumes bucket caps files at 5 MB');
select is((select allowed_mime_types from storage.buckets where id = 'resumes'), array['application/pdf'],
  'FR-AGT-5 resumes bucket accepts PDFs only');

-- ---------------------------------------------------------------- agent token for A writes its own prefix
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","agent":true}';

select lives_ok($$insert into storage.objects (bucket_id, name)
  values ('resumes', '11111111-1111-1111-1111-111111111111/aaaaaaaa-0000-0000-0000-0000000000a1/resume.pdf')$$,
  'FR-AGT-5 agent token for A inserts A/<app>/resume.pdf');
select isnt_empty($$update storage.objects set metadata = '{"size": 2}'
  where bucket_id = 'resumes'
    and name = '11111111-1111-1111-1111-111111111111/aaaaaaaa-0000-0000-0000-0000000000a1/resume.pdf'
  returning 1$$,
  'FR-TLR-6 agent token for A overwrites A/<app>/resume.pdf on regenerate');
select throws_ok($$update storage.objects
  set name = '22222222-2222-2222-2222-222222222222/aaaaaaaa-0000-0000-0000-0000000000a1/resume.pdf'
  where bucket_id = 'resumes'
    and name = '11111111-1111-1111-1111-111111111111/aaaaaaaa-0000-0000-0000-0000000000a1/resume.pdf'$$,
  '42501', null, 'FR-AGT-5 agent token for A cannot move an object out of its own prefix');
select throws_ok($$insert into storage.objects (bucket_id, name)
  values ('resumes', '22222222-2222-2222-2222-222222222222/bbbbbbbb-0000-0000-0000-0000000000b1/resume.pdf')$$,
  '42501', null, 'FR-AGT-5 agent token for A cannot insert under B prefix');
select isnt_empty($$select 1 from storage.objects where bucket_id = 'resumes'
  and name like '11111111-1111-1111-1111-111111111111/%'$$,
  'FR-AGT-5 agent token for A reads its own objects');

-- ---------------------------------------------------------------- agent token for B cannot touch A's prefix
set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated","agent":true}';
select throws_ok($$insert into storage.objects (bucket_id, name)
  values ('resumes', '11111111-1111-1111-1111-111111111111/aaaaaaaa-0000-0000-0000-0000000000a1/cover_letter.pdf')$$,
  '42501', null, 'FR-AGT-5 agent token for B cannot insert under A prefix');
select is_empty($$update storage.objects set metadata = '{"size": 666}'
  where bucket_id = 'resumes' and name like '11111111-1111-1111-1111-111111111111/%' returning 1$$,
  'FR-AGT-5 agent token for B cannot update A objects');

-- ---------------------------------------------------------------- plain student tokens
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
select throws_ok($$insert into storage.objects (bucket_id, name)
  values ('resumes', '11111111-1111-1111-1111-111111111111/aaaaaaaa-0000-0000-0000-0000000000a1/work_sample.pdf')$$,
  '42501', null, 'FR-AGT-5 plain student token cannot insert, even under its own prefix');
select is_empty($$update storage.objects set metadata = '{"size": 3}'
  where bucket_id = 'resumes' and name like '11111111-1111-1111-1111-111111111111/%' returning 1$$,
  'FR-AGT-5 plain student token cannot update its own objects');
select isnt_empty($$select 1 from storage.objects where bucket_id = 'resumes'
  and name like '11111111-1111-1111-1111-111111111111/%'$$,
  'FR-TLR-6 student A selects own objects');

set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';
select is_empty($$select 1 from storage.objects where bucket_id = 'resumes'
  and name like '11111111-1111-1111-1111-111111111111/%'$$,
  'FR-TLR-6 student B selects 0 objects in A folder');
select is_empty($$update storage.objects set metadata = '{"size": 666}'
  where bucket_id = 'resumes' and name like '11111111-1111-1111-1111-111111111111/%' returning 1$$,
  'FR-AGT-5 student B cannot update A objects');

-- ---------------------------------------------------------------- deletes: no delete policy
set local storage.allow_delete_query = 'true';
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
select is_empty($$delete from storage.objects where bucket_id = 'resumes'
  and name like '11111111-1111-1111-1111-111111111111/%' returning 1$$,
  'FR-AGT-5 student A deletes 0 objects (cleanup is service role only)');
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","agent":true}';
select is_empty($$delete from storage.objects where bucket_id = 'resumes'
  and name like '11111111-1111-1111-1111-111111111111/%' returning 1$$,
  'FR-AGT-5 agent token for A deletes 0 objects');

-- ---------------------------------------------------------------- anon
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select is_empty($$select 1 from storage.objects where bucket_id = 'resumes'$$,
  'FR-AGT-5 anon selects 0 resumes objects');
select throws_ok($$insert into storage.objects (bucket_id, name)
  values ('resumes', '11111111-1111-1111-1111-111111111111/aaaaaaaa-0000-0000-0000-0000000000a1/anon.pdf')$$,
  '42501', null, 'FR-AGT-5 anon cannot insert into resumes');

-- A's object is intact after the denied writes
reset role;
select is((select metadata from storage.objects where bucket_id = 'resumes'
  and name = '11111111-1111-1111-1111-111111111111/aaaaaaaa-0000-0000-0000-0000000000a1/resume.pdf'),
  '{"size": 2}'::jsonb, 'FR-TLR-6 A object unchanged and not deleted after denied writes');

select * from finish();
rollback;
