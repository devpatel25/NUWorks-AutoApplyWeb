-- FR-AGT-2: profiles.nuworks_login_requested_at (student "log in to NUworks again" request).
-- Student A = 1111..., student B = 2222... (fictional emails only).
-- RLS-filtered updates return 0 rows; the existing profiles_update policy denies the agent JWT.
create extension if not exists pgtap with schema extensions;

begin;
select plan(7);

-- ---------------------------------------------------------------- seed (as postgres)
insert into auth.users (id, email, aud, role) values
  ('11111111-1111-1111-1111-111111111111', 'a@northeastern.edu', 'authenticated', 'authenticated'),
  ('22222222-2222-2222-2222-222222222222', 'b@northeastern.edu', 'authenticated', 'authenticated');

-- ---------------------------------------------------------------- default
select is((select nuworks_login_requested_at from public.profiles
  where user_id = '11111111-1111-1111-1111-111111111111'), null,
  'FR-AGT-2 nuworks_login_requested_at defaults to null');

-- ---------------------------------------------------------------- student A
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
select isnt_empty($$update public.profiles set nuworks_login_requested_at = now()
  where user_id = '11111111-1111-1111-1111-111111111111' returning 1$$,
  'FR-AGT-2 student A can set own nuworks_login_requested_at');
select is_empty($$update public.profiles set nuworks_login_requested_at = now()
  where user_id = '22222222-2222-2222-2222-222222222222' returning 1$$,
  'FR-AGT-2 student A cannot set B nuworks_login_requested_at');
reset role;
select is((select nuworks_login_requested_at from public.profiles
  where user_id = '22222222-2222-2222-2222-222222222222'), null,
  'FR-AGT-2 B nuworks_login_requested_at still null after A attempt');

-- ---------------------------------------------------------------- agent JWT for A
update public.profiles set nuworks_login_requested_at = null
  where user_id = '11111111-1111-1111-1111-111111111111';
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","agent":true}';
select is_empty($$update public.profiles set nuworks_login_requested_at = now()
  where user_id = '11111111-1111-1111-1111-111111111111' returning 1$$,
  'FR-AGT-2 agent token cannot set nuworks_login_requested_at');
reset role;
select is((select nuworks_login_requested_at from public.profiles
  where user_id = '11111111-1111-1111-1111-111111111111'), null,
  'FR-AGT-2 A nuworks_login_requested_at unchanged after agent attempt');

-- ---------------------------------------------------------------- anon
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select throws_ok($$update public.profiles set nuworks_login_requested_at = now()
  where user_id = '11111111-1111-1111-1111-111111111111'$$, '42501', null,
  'FR-AGT-2 anon cannot update nuworks_login_requested_at');
reset role;

select * from finish();
rollback;
