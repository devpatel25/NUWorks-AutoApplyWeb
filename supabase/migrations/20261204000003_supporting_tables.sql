-- FR-ONB-3, FR-AGT-5, FR-AGT-6, FR-APR-1 (+ FR-TLR-8, FR-ONB-4): supporting tables, RLS and the
-- private `resumes` bucket. Foundation plan Task 6. Depends only on 0001 objects.

-- ---------------------------------------------------------------- FR-ONB-3 devices, pairing
create table public.devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id),
  name text,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,
  revoked_at timestamptz,
  unique (id, user_id)
);

-- Service role only (pairing route): never readable or writable by students or the agent.
create table public.pairing_codes (
  code_hash text primary key,
  user_id uuid not null references auth.users (id),
  expires_at timestamptz not null,
  used_at timestamptz
);

-- ---------------------------------------------------------------- FR-APR-1 push
-- Service role only for now (web subscribe route decision pending, see PR).
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id),
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

create table public.held_pushes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id),
  kind text not null,
  payload jsonb,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- FR-AGT-6 agent_events
create table public.agent_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id),
  device_id uuid,
  type text not null,
  detail jsonb,
  created_at timestamptz not null default now(),
  -- Composite FK: an event can only reference a device of the same student.
  foreign key (device_id, user_id) references public.devices (id, user_id)
);

-- ---------------------------------------------------------------- FR-AGT-5 agent_uploads
create table public.agent_uploads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id),
  nuworks_document_id text not null,
  application_id uuid,
  is_transcript boolean not null default false,
  uploaded_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (user_id, nuworks_document_id),
  foreign key (application_id, user_id) references public.applications (id, user_id)
);

-- ---------------------------------------------------------------- FR-TLR-8 project_sources
create table public.project_sources (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id),
  source text not null check (source in ('github', 'manual')),
  repo_full_name text,
  title text not null,
  summary jsonb,
  ticked boolean not null default true,
  updated_at timestamptz not null default now()
);
-- One row per repo per student, so a refresh upserts instead of duplicating.
create unique index project_sources_github_repo_key
  on public.project_sources (user_id, repo_full_name) where source = 'github';

-- ---------------------------------------------------------------- FR-ONB-4 filter snapshots
create table public.nuworks_filter_snapshots (
  user_id uuid primary key references auth.users (id),
  definitions jsonb not null,
  fetched_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- grants
-- Supabase default privileges grant everything on new public tables; revoke first.
-- pairing_codes, push_subscriptions and held_pushes get no grants at all: service role only.
revoke all on public.devices, public.pairing_codes, public.push_subscriptions, public.held_pushes,
  public.agent_events, public.agent_uploads, public.project_sources,
  public.nuworks_filter_snapshots from anon, authenticated;
grant select on public.devices, public.agent_events, public.agent_uploads, public.project_sources,
  public.nuworks_filter_snapshots to authenticated;
grant update (revoked_at) on public.devices to authenticated;
-- FR-TLR-5: github rows are written only by the agent route (service role). Students insert
-- manual rows (policy) and may edit but never relabel or re-point a row (no source/repo_full_name).
grant insert, update (title, summary, ticked, updated_at) on public.project_sources to authenticated;

-- ---------------------------------------------------------------- RLS (default deny, no delete policies)
alter table public.devices enable row level security;
alter table public.pairing_codes enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.held_pushes enable row level security;
alter table public.agent_events enable row level security;
alter table public.agent_uploads enable row level security;
alter table public.project_sources enable row level security;
alter table public.nuworks_filter_snapshots enable row level security;

-- Not for the agent token: it has no use for token_hash.
create policy devices_select on public.devices for select to authenticated
  using (user_id = (select auth.uid()) and not (select public.is_agent()));
-- Revoke: the column grant limits student updates to revoked_at.
create policy devices_update on public.devices for update to authenticated
  using (user_id = (select auth.uid()) and not (select public.is_agent()))
  with check (user_id = (select auth.uid()) and not (select public.is_agent()));

-- A07: revoking is one-way and the time is server-set. Once revoked_at is set it cannot change,
-- and a client-supplied time (null or future) cannot weaken a new revoke.
create function public.devices_revoke_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at then
    raise exception 'device is already revoked' using errcode = '42501';
  end if;
  if old.revoked_at is null and new.revoked_at is not null then
    new.revoked_at := now();
  end if;
  return new;
end $$;
create trigger devices_revoke_guard before update on public.devices
  for each row execute function public.devices_revoke_guard();

-- FR-TLR-5: a student may tick or untick a github row but not rewrite what the agent fetched.
-- Server-side writes (service role, postgres) are unaffected.
create function public.project_sources_github_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.source = 'github' and current_user in ('authenticated', 'anon')
     and (new.title is distinct from old.title or new.summary is distinct from old.summary) then
    raise exception 'github project text is agent-owned' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger project_sources_github_guard before update on public.project_sources
  for each row execute function public.project_sources_github_guard();

create policy agent_events_select on public.agent_events for select to authenticated
  using (user_id = (select auth.uid()));

create policy agent_uploads_select on public.agent_uploads for select to authenticated
  using (user_id = (select auth.uid()));

create policy project_sources_select on public.project_sources for select to authenticated
  using (user_id = (select auth.uid()));
create policy project_sources_insert on public.project_sources for insert to authenticated
  with check (user_id = (select auth.uid()) and not (select public.is_agent())
              and source = 'manual');
create policy project_sources_update on public.project_sources for update to authenticated
  using (user_id = (select auth.uid()) and not (select public.is_agent()))
  with check (user_id = (select auth.uid()) and not (select public.is_agent()));

create policy nuworks_filter_snapshots_select on public.nuworks_filter_snapshots for select
  to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------- Storage: private resumes bucket
-- Paths are {user_id}/{application_id}/{doc_type}.pdf. Students read their own folder; only the
-- agent /session token writes, and only under its own prefix. No delete policy: cleanup (plan 3
-- cron) runs as service role.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('resumes', 'resumes', false, 5242880, array['application/pdf']);

create policy resumes_select on storage.objects for select to authenticated
  using (bucket_id = 'resumes'
         and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy resumes_agent_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'resumes'
              and (storage.foldername(name))[1] = (select auth.uid())::text
              and (select public.is_agent()));
-- Checked in both using and with check so the agent can't move an object out of its prefix.
create policy resumes_agent_update on storage.objects for update to authenticated
  using (bucket_id = 'resumes'
         and (storage.foldername(name))[1] = (select auth.uid())::text
         and (select public.is_agent()))
  with check (bucket_id = 'resumes'
              and (storage.foldername(name))[1] = (select auth.uid())::text
              and (select public.is_agent()));
