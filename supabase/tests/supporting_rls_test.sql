-- FR-ONB-3 (devices, pairing_codes), FR-AGT-5 (agent_uploads), FR-AGT-6 (agent_events),
-- FR-APR-1 (push_subscriptions, held_pushes), FR-TLR-8 (project_sources),
-- FR-ONB-4 (nuworks_filter_snapshots): supporting tables, constraints and two-student RLS.
-- Foundation plan Task 6. Student A = 1111..., student B = 2222... (fictional emails, dummy hashes).
-- Server-owned rows are seeded as postgres. RLS-filtered updates return 0 rows; missing grants,
-- column-grant violations and RLS with-check failures raise 42501.
-- push_subscriptions is service role only (open point (a): most restrictive reading, decision for Dev).
create extension if not exists pgtap with schema extensions;

begin;
select plan(94);

-- ---------------------------------------------------------------- seed (as postgres)
insert into auth.users (id, email, aud, role) values
  ('11111111-1111-1111-1111-111111111111', 'a@northeastern.edu', 'authenticated', 'authenticated'),
  ('22222222-2222-2222-2222-222222222222', 'b@northeastern.edu', 'authenticated', 'authenticated');

insert into public.jobs (id, user_id, nuworks_job_id, title, employer, location, postdate,
                         description, url, score) values
  ('aaaaaaaa-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111',
   repeat('a', 32), 'Software Co-op', 'Acme Widgets', 'Boston, MA', now(), 'Build things.',
   'https://northeastern-csm.symplicity.com/students/app/jobs/detail/' || repeat('a', 32), 80),
  ('bbbbbbbb-0000-0000-0000-00000000000b', '22222222-2222-2222-2222-222222222222',
   repeat('b', 32), 'Data Co-op', 'Globex Labs', 'Remote', now(), 'Analyse things.',
   'https://northeastern-csm.symplicity.com/students/app/jobs/detail/' || repeat('b', 32), 60);

insert into public.applications (id, user_id, job_id) values
  ('aaaaaaaa-0000-0000-0000-0000000000a1', '11111111-1111-1111-1111-111111111111',
   'aaaaaaaa-0000-0000-0000-00000000000a'),
  ('bbbbbbbb-0000-0000-0000-0000000000b1', '22222222-2222-2222-2222-222222222222',
   'bbbbbbbb-0000-0000-0000-00000000000b');

insert into public.devices (id, user_id, name, token_hash) values
  ('aaaaaaaa-0000-0000-0000-0000000000e1', '11111111-1111-1111-1111-111111111111', 'A laptop', repeat('a', 64)),
  ('bbbbbbbb-0000-0000-0000-0000000000e1', '22222222-2222-2222-2222-222222222222', 'B laptop', repeat('b', 64));

insert into public.devices (id, user_id, name, token_hash) values
  ('aaaaaaaa-0000-0000-0000-0000000000e2', '11111111-1111-1111-1111-111111111111', 'A phone', repeat('d', 64));

insert into public.pairing_codes (code_hash, user_id, expires_at) values
  (repeat('c', 64), '11111111-1111-1111-1111-111111111111', now() + interval '10 minutes');

insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values
  ('11111111-1111-1111-1111-111111111111', 'https://push.example.com/a', 'dummy-p256dh', 'dummy-auth');

insert into public.held_pushes (user_id, kind, payload) values
  ('11111111-1111-1111-1111-111111111111', 'new_match', '{"count": 1}');

insert into public.agent_events (user_id, device_id, type, detail) values
  ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-0000000000e1', 'heartbeat', '{"nuworks_session": "ok"}');

insert into public.agent_uploads (user_id, nuworks_document_id, application_id) values
  ('11111111-1111-1111-1111-111111111111', 'doc-a-1', 'aaaaaaaa-0000-0000-0000-0000000000a1');

insert into public.project_sources (id, user_id, source, repo_full_name, title, summary) values
  ('aaaaaaaa-0000-0000-0000-0000000000f1', '11111111-1111-1111-1111-111111111111', 'github',
   'student-a/widget-tool', 'Widget tool', '{"languages": ["python"]}');

insert into public.nuworks_filter_snapshots (user_id, definitions, fetched_at) values
  ('11111111-1111-1111-1111-111111111111', '{"filters": []}', now());

-- ---------------------------------------------------------------- schema basics
select is((select count(*) from pg_class
           where relnamespace = 'public'::regnamespace and relrowsecurity
             and relname in ('devices', 'pairing_codes', 'push_subscriptions', 'held_pushes',
                             'agent_events', 'agent_uploads', 'project_sources', 'nuworks_filter_snapshots')),
  8::bigint, 'RLS enabled on all eight supporting tables');
select is((select is_transcript from public.agent_uploads where nuworks_document_id = 'doc-a-1'),
  false, 'FR-AGT-5 agent_uploads.is_transcript defaults to false');
select is((select ticked from public.project_sources where id = 'aaaaaaaa-0000-0000-0000-0000000000f1'),
  true, 'FR-TLR-8 project_sources.ticked defaults to true');
select isnt((select created_at from public.devices where id = 'aaaaaaaa-0000-0000-0000-0000000000e1'),
  null, 'FR-ONB-3 devices.created_at defaults to now()');

-- ---------------------------------------------------------------- owner A
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';

select isnt_empty($$select 1 from public.devices where user_id = '11111111-1111-1111-1111-111111111111'$$,
  'FR-ONB-3 owner selects own devices');
select isnt_empty($$select 1 from public.agent_events where user_id = '11111111-1111-1111-1111-111111111111'$$,
  'FR-AGT-6 owner selects own agent_events');
select isnt_empty($$select 1 from public.agent_uploads where user_id = '11111111-1111-1111-1111-111111111111'$$,
  'FR-AGT-5 owner selects own agent_uploads');
select isnt_empty($$select 1 from public.project_sources where user_id = '11111111-1111-1111-1111-111111111111'$$,
  'FR-TLR-8 owner selects own project_sources');
select isnt_empty($$select 1 from public.nuworks_filter_snapshots where user_id = '11111111-1111-1111-1111-111111111111'$$,
  'FR-ONB-4 owner selects own nuworks_filter_snapshots');

-- service-role-only tables are never selectable by students
select throws_ok($$select 1 from public.pairing_codes$$, '42501', null,
  'FR-ONB-3 pairing_codes not selectable by authenticated');
select throws_ok($$select 1 from public.held_pushes$$, '42501', null,
  'FR-APR-1 held_pushes not selectable by authenticated');
select throws_ok($$select 1 from public.push_subscriptions$$, '42501', null,
  'FR-APR-1 push_subscriptions not selectable by authenticated (service role only)');

-- devices: revoke only
select isnt_empty($$update public.devices set revoked_at = '2026-12-01 00:00:00+00'
  where id = 'aaaaaaaa-0000-0000-0000-0000000000e1' returning 1$$, 'FR-ONB-3 owner revokes own device');
-- A07: a revoked device stays revoked; revoke time is server-set, never client-chosen.
select throws_ok($$update public.devices set revoked_at = null
  where id = 'aaaaaaaa-0000-0000-0000-0000000000e1'$$, '42501', null,
  'FR-ONB-3 owner cannot un-revoke a device');
select throws_ok($$update public.devices set revoked_at = '2099-01-01 00:00:00+00'
  where id = 'aaaaaaaa-0000-0000-0000-0000000000e1'$$, '42501', null,
  'FR-ONB-3 owner cannot move the revoke time of a revoked device');
select lives_ok($$update public.devices set revoked_at = '2099-01-01 00:00:00+00'
  where id = 'aaaaaaaa-0000-0000-0000-0000000000e2'$$, 'FR-ONB-3 owner revokes a second device');
select is((select revoked_at <= now() from public.devices where id = 'aaaaaaaa-0000-0000-0000-0000000000e2'),
  true, 'FR-ONB-3 revoke time is forced to now(), a future time is ignored');
select throws_ok($$update public.devices set token_hash = repeat('f', 64)
  where id = 'aaaaaaaa-0000-0000-0000-0000000000e1'$$, '42501', null, 'FR-ONB-3 owner cannot change token_hash');
select throws_ok($$update public.devices set user_id = '22222222-2222-2222-2222-222222222222'
  where id = 'aaaaaaaa-0000-0000-0000-0000000000e1'$$, '42501', null, 'FR-ONB-3 owner cannot change devices.user_id');
select throws_ok($$insert into public.devices (user_id, name, token_hash)
  values ('11111111-1111-1111-1111-111111111111', 'x', repeat('d', 64))$$, '42501', null,
  'FR-ONB-3 owner cannot insert devices (pairing is server-side)');
select throws_ok($$insert into public.pairing_codes (code_hash, user_id, expires_at)
  values (repeat('d', 64), '11111111-1111-1111-1111-111111111111', now())$$, '42501', null,
  'FR-ONB-3 owner cannot insert pairing_codes');

-- read-only tables
select throws_ok($$update public.agent_events set type = 'x' where user_id = '11111111-1111-1111-1111-111111111111'$$,
  '42501', null, 'FR-AGT-6 owner cannot update agent_events');
select throws_ok($$update public.agent_uploads set deleted_at = now() where user_id = '11111111-1111-1111-1111-111111111111'$$,
  '42501', null, 'FR-AGT-5 owner cannot update agent_uploads');
select throws_ok($$update public.nuworks_filter_snapshots set definitions = '{}' where user_id = '11111111-1111-1111-1111-111111111111'$$,
  '42501', null, 'FR-ONB-4 owner cannot update nuworks_filter_snapshots');
select throws_ok($$insert into public.agent_events (user_id, device_id, type)
  values ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-0000000000e1', 'heartbeat')$$,
  '42501', null, 'FR-AGT-6 owner cannot insert agent_events');
select throws_ok($$insert into public.agent_uploads (user_id, nuworks_document_id)
  values ('11111111-1111-1111-1111-111111111111', 'doc-a-own')$$,
  '42501', null, 'FR-AGT-5 owner cannot insert agent_uploads');
select throws_ok($$insert into public.nuworks_filter_snapshots (user_id, definitions)
  values ('11111111-1111-1111-1111-111111111111', '{}')$$,
  '42501', null, 'FR-ONB-4 owner cannot insert nuworks_filter_snapshots');

-- project_sources: owner insert and update
select lives_ok($$insert into public.project_sources (id, user_id, source, title, summary)
  values ('aaaaaaaa-0000-0000-0000-0000000000f2', '11111111-1111-1111-1111-111111111111', 'manual',
          'Club website', '{"text": "Built the club site"}')$$,
  'FR-TLR-8 owner inserts a manual project_sources row');
select isnt_empty($$update public.project_sources set title = 'Club site', ticked = false
  where id = 'aaaaaaaa-0000-0000-0000-0000000000f2' returning 1$$, 'FR-TLR-8 owner updates own project_sources row');
select isnt_empty($$update public.project_sources set ticked = false
  where id = 'aaaaaaaa-0000-0000-0000-0000000000f1' returning 1$$, 'FR-TLR-8 owner unticks a github project');
-- FR-TLR-5: github rows come from the agent route (service role); students write manual rows only.
select throws_ok($$insert into public.project_sources (user_id, source, repo_full_name, title)
  values ('11111111-1111-1111-1111-111111111111', 'github', 'student-a/fake', 'Fake')$$, '42501', null,
  'FR-TLR-5 owner cannot insert a github project_sources row');
select throws_ok($$update public.project_sources set source = 'github'
  where id = 'aaaaaaaa-0000-0000-0000-0000000000f2'$$, '42501', null,
  'FR-TLR-5 owner cannot relabel a manual row as github');
select throws_ok($$update public.project_sources set repo_full_name = 'student-a/other'
  where id = 'aaaaaaaa-0000-0000-0000-0000000000f1'$$, '42501', null,
  'FR-TLR-5 owner cannot change repo_full_name');
select throws_ok($$update public.project_sources set summary = '{"claim": "invented"}'
  where id = 'aaaaaaaa-0000-0000-0000-0000000000f1'$$, '42501', null,
  'FR-TLR-5 owner cannot rewrite summary of a github row');
select throws_ok($$update public.project_sources set title = 'Invented'
  where id = 'aaaaaaaa-0000-0000-0000-0000000000f1'$$, '42501', null,
  'FR-TLR-5 owner cannot rewrite title of a github row');
select throws_ok($$insert into public.project_sources (user_id, source, title)
  values ('11111111-1111-1111-1111-111111111111', 'gitlab', 'x')$$, '42501', null,
  'FR-TLR-8 owner cannot insert any source other than manual');
select throws_ok($$update public.project_sources set user_id = '22222222-2222-2222-2222-222222222222'
  where id = 'aaaaaaaa-0000-0000-0000-0000000000f2'$$, '42501', null,
  'FR-TLR-8 owner cannot move project_sources row to another student');

-- deletes: no delete grant or policy
select throws_ok($$delete from public.devices where id = 'aaaaaaaa-0000-0000-0000-0000000000e1'$$,
  '42501', null, 'FR-ONB-3 owner cannot delete devices');
select throws_ok($$delete from public.project_sources where id = 'aaaaaaaa-0000-0000-0000-0000000000f2'$$,
  '42501', null, 'FR-TLR-8 owner cannot delete project_sources');
select throws_ok($$delete from public.agent_uploads where user_id = '11111111-1111-1111-1111-111111111111'$$,
  '42501', null, 'FR-AGT-5 owner cannot delete agent_uploads');

-- ---------------------------------------------------------------- other student B
set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';

select is_empty($$select 1 from public.devices where user_id = '11111111-1111-1111-1111-111111111111'$$,
  'FR-ONB-3 B cannot read A devices');
select is_empty($$select 1 from public.agent_events where user_id = '11111111-1111-1111-1111-111111111111'$$,
  'FR-AGT-6 B cannot read A agent_events');
select is_empty($$select 1 from public.agent_uploads where user_id = '11111111-1111-1111-1111-111111111111'$$,
  'FR-AGT-5 B cannot read A agent_uploads');
select is_empty($$select 1 from public.project_sources where user_id = '11111111-1111-1111-1111-111111111111'$$,
  'FR-TLR-8 B cannot read A project_sources');
select is_empty($$select 1 from public.nuworks_filter_snapshots where user_id = '11111111-1111-1111-1111-111111111111'$$,
  'FR-ONB-4 B cannot read A nuworks_filter_snapshots');
select isnt_empty($$select 1 from public.devices where user_id = '22222222-2222-2222-2222-222222222222'$$,
  'FR-ONB-3 B still reads own devices');

select is_empty($$update public.devices set revoked_at = '2030-01-01 00:00:00+00'
  where id = 'aaaaaaaa-0000-0000-0000-0000000000e1' returning 1$$, 'FR-ONB-3 B cannot revoke A device');
select is_empty($$update public.project_sources set title = 'hacked'
  where id = 'aaaaaaaa-0000-0000-0000-0000000000f2' returning 1$$, 'FR-TLR-8 B cannot update A project_sources');

-- insert with the other student's user_id
select throws_ok($$insert into public.project_sources (user_id, source, title)
  values ('11111111-1111-1111-1111-111111111111', 'manual', 'hacked')$$, '42501', null,
  'FR-TLR-8 B cannot insert project_sources as A (RLS with check)');
select throws_ok($$insert into public.devices (user_id, name, token_hash)
  values ('11111111-1111-1111-1111-111111111111', 'x', repeat('e', 64))$$, '42501', null,
  'FR-ONB-3 B cannot insert devices as A');
select throws_ok($$insert into public.pairing_codes (code_hash, user_id, expires_at)
  values (repeat('e', 64), '11111111-1111-1111-1111-111111111111', now())$$, '42501', null,
  'FR-ONB-3 B cannot insert pairing_codes as A');
select throws_ok($$insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
  values ('11111111-1111-1111-1111-111111111111', 'https://push.example.com/b', 'x', 'y')$$, '42501', null,
  'FR-APR-1 B cannot insert push_subscriptions as A');
select throws_ok($$insert into public.held_pushes (user_id, kind, payload)
  values ('11111111-1111-1111-1111-111111111111', 'new_match', '{}')$$, '42501', null,
  'FR-APR-1 B cannot insert held_pushes as A');
select throws_ok($$insert into public.agent_events (user_id, device_id, type)
  values ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-0000000000e1', 'heartbeat')$$,
  '42501', null, 'FR-AGT-6 B cannot insert agent_events as A');
select throws_ok($$insert into public.agent_uploads (user_id, nuworks_document_id)
  values ('11111111-1111-1111-1111-111111111111', 'doc-b-hacked')$$, '42501', null,
  'FR-AGT-5 B cannot insert agent_uploads as A');
select throws_ok($$insert into public.nuworks_filter_snapshots (user_id, definitions)
  values ('11111111-1111-1111-1111-111111111111', '{}')$$, '42501', null,
  'FR-ONB-4 B cannot insert nuworks_filter_snapshots as A');

-- A's rows are intact after B's denied writes (re-select as A)
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
select is((select revoked_at is not null from public.devices where id = 'aaaaaaaa-0000-0000-0000-0000000000e1'),
  true, 'FR-ONB-3 A device unchanged after B writes');
select is((select title from public.project_sources where id = 'aaaaaaaa-0000-0000-0000-0000000000f2'),
  'Club site', 'FR-TLR-8 A project_sources unchanged after B writes');
select is((select count(*) from public.project_sources where user_id = '11111111-1111-1111-1111-111111111111'),
  2::bigint, 'FR-TLR-8 B could not add rows to A project_sources');

-- ---------------------------------------------------------------- anon
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select throws_ok($$select 1 from public.devices$$, '42501', null, 'FR-ONB-3 anon denied on devices');
select throws_ok($$select 1 from public.pairing_codes$$, '42501', null, 'FR-ONB-3 anon denied on pairing_codes');
select throws_ok($$select 1 from public.push_subscriptions$$, '42501', null, 'FR-APR-1 anon denied on push_subscriptions');
select throws_ok($$select 1 from public.held_pushes$$, '42501', null, 'FR-APR-1 anon denied on held_pushes');
select throws_ok($$select 1 from public.agent_events$$, '42501', null, 'FR-AGT-6 anon denied on agent_events');
select throws_ok($$select 1 from public.agent_uploads$$, '42501', null, 'FR-AGT-5 anon denied on agent_uploads');
select throws_ok($$select 1 from public.project_sources$$, '42501', null, 'FR-TLR-8 anon denied on project_sources');
select throws_ok($$select 1 from public.nuworks_filter_snapshots$$, '42501', null,
  'FR-ONB-4 anon denied on nuworks_filter_snapshots');
select throws_ok($$insert into public.project_sources (user_id, source, title)
  values ('11111111-1111-1111-1111-111111111111', 'manual', 'anon')$$, '42501', null,
  'FR-TLR-8 anon cannot insert project_sources');

-- ---------------------------------------------------------------- agent-claim JWT for A (read-only)
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","agent":true}';
select is_empty($$select 1 from public.devices where user_id = '11111111-1111-1111-1111-111111111111'$$,
  'FR-ONB-3 agent token cannot read devices (token_hash)');
select isnt_empty($$select 1 from public.project_sources where user_id = '11111111-1111-1111-1111-111111111111'$$,
  'FR-TLR-8 agent token reads own project_sources');
select isnt_empty($$select 1 from public.agent_uploads where user_id = '11111111-1111-1111-1111-111111111111'$$,
  'FR-AGT-5 agent token reads own agent_uploads');
select throws_ok($$insert into public.project_sources (user_id, source, title)
  values ('11111111-1111-1111-1111-111111111111', 'manual', 'agent')$$, '42501', null,
  'FR-TLR-8 agent token cannot insert project_sources');
select is_empty($$update public.project_sources set title = 'agent'
  where id = 'aaaaaaaa-0000-0000-0000-0000000000f2' returning 1$$, 'FR-TLR-8 agent token cannot update project_sources');
select is_empty($$update public.devices set revoked_at = null
  where id = 'aaaaaaaa-0000-0000-0000-0000000000e1' returning 1$$, 'FR-ONB-3 agent token cannot update devices');
select throws_ok($$insert into public.devices (user_id, name, token_hash)
  values ('11111111-1111-1111-1111-111111111111', 'agent', repeat('9', 64))$$, '42501', null,
  'FR-ONB-3 agent token cannot insert devices');
select throws_ok($$select 1 from public.pairing_codes$$, '42501', null,
  'FR-ONB-3 agent token cannot read pairing_codes');
reset role;

select is((select revoked_at is not null from public.devices where id = 'aaaaaaaa-0000-0000-0000-0000000000e1'),
  true, 'FR-ONB-3 A device still revoked after agent-token write');
select is((select title from public.project_sources where id = 'aaaaaaaa-0000-0000-0000-0000000000f2'),
  'Club site', 'FR-TLR-8 A project_sources unchanged after agent-token write');

-- ---------------------------------------------------------------- constraints (as postgres)
select throws_ok($$insert into public.devices (user_id, name, token_hash)
  values ('22222222-2222-2222-2222-222222222222', 'dup', repeat('a', 64))$$, '23505', null,
  'FR-ONB-3 duplicate devices.token_hash rejected');
select throws_ok($$insert into public.devices (user_id, name, token_hash)
  values ('22222222-2222-2222-2222-222222222222', 'no hash', null)$$, '23502', null,
  'FR-ONB-3 devices.token_hash is required');
select lives_ok($$update public.project_sources set summary = '{"languages": ["python", "sql"]}'
  where id = 'aaaaaaaa-0000-0000-0000-0000000000f1'$$,
  'FR-TLR-5 server side (agent route) can refresh a github row summary');
select throws_ok($$insert into public.project_sources (user_id, source, repo_full_name, title)
  values ('11111111-1111-1111-1111-111111111111', 'github', 'student-a/widget-tool', 'dup')$$, '23505', null,
  'FR-TLR-8 one github row per repo per student');
select throws_ok($$insert into public.pairing_codes (code_hash, user_id, expires_at)
  values (repeat('c', 64), '22222222-2222-2222-2222-222222222222', now())$$, '23505', null,
  'FR-ONB-3 pairing code hash is unique');
select throws_ok($$insert into public.pairing_codes (code_hash, user_id)
  values (repeat('7', 64), '22222222-2222-2222-2222-222222222222')$$, '23502', null,
  'FR-ONB-3 pairing_codes.expires_at is required');
select throws_ok($$insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
  values ('22222222-2222-2222-2222-222222222222', 'https://push.example.com/a', 'x', 'y')$$, '23505', null,
  'FR-APR-1 duplicate push endpoint rejected');
select throws_ok($$insert into public.agent_uploads (user_id, nuworks_document_id)
  values ('11111111-1111-1111-1111-111111111111', 'doc-a-1')$$, '23505', null,
  'FR-AGT-5 duplicate (user_id, nuworks_document_id) rejected');
select lives_ok($$insert into public.agent_uploads (user_id, nuworks_document_id)
  values ('22222222-2222-2222-2222-222222222222', 'doc-a-1')$$,
  'FR-AGT-5 same NUworks document id allowed for another student');
select lives_ok($$insert into public.agent_uploads (user_id, nuworks_document_id, is_transcript)
  values ('11111111-1111-1111-1111-111111111111', 'doc-a-transcript', true)$$,
  'FR-TLR-9 transcript upload has no application_id');
select throws_ok($$insert into public.agent_uploads (user_id, nuworks_document_id)
  values ('11111111-1111-1111-1111-111111111111', null)$$, '23502', null,
  'FR-AGT-5 agent_uploads.nuworks_document_id is required');
select throws_ok($$insert into public.project_sources (user_id, source, title)
  values ('11111111-1111-1111-1111-111111111111', 'bitbucket', 'x')$$, '23514', null,
  'FR-TLR-8 project_sources.source check (github or manual)');
select throws_ok($$insert into public.agent_events (user_id, device_id, type)
  values ('11111111-1111-1111-1111-111111111111', '99999999-9999-9999-9999-999999999999', 'heartbeat')$$,
  '23503', null, 'FR-AGT-6 agent_events.device_id must reference a device');
select throws_ok($$insert into public.agent_events (user_id, device_id, type)
  values ('11111111-1111-1111-1111-111111111111', 'bbbbbbbb-0000-0000-0000-0000000000e1', 'heartbeat')$$,
  '23503', null, 'FR-AGT-6 A agent_events cannot point at B device');
select throws_ok($$insert into public.nuworks_filter_snapshots (user_id, definitions)
  values ('11111111-1111-1111-1111-111111111111', '{}')$$, '23505', null,
  'FR-ONB-4 one nuworks_filter_snapshots row per student');

-- cross-tenant references (plan Review Focus 6)
select throws_ok($$insert into public.agent_uploads (user_id, nuworks_document_id, application_id)
  values ('22222222-2222-2222-2222-222222222222', 'doc-b-cross', 'aaaaaaaa-0000-0000-0000-0000000000a1')$$,
  '23503', null, 'FR-AGT-5 B agent_uploads cannot point at A application');

select * from finish();
rollback;
