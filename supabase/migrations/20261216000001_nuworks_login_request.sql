-- FR-AGT-2: a student's "log in to NUworks again" request. null = no request.
-- The student sets it from the web app; the server (service role) clears it when a heartbeat
-- reports nuworks_session = ok. The existing profiles_update policy already denies the agent JWT
-- (not is_agent()), so no policy change. profiles grants are column-level, so the new column
-- needs its own update grant.
alter table public.profiles add column nuworks_login_requested_at timestamptz null;

grant update (nuworks_login_requested_at) on public.profiles to authenticated;
