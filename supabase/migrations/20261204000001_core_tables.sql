-- FR-ONB-1, FR-ONB-4, FR-APR-6: core tables, enums, constraints and RLS.
-- Foundation plan Task 4. Status-transition rules are Task 5.

-- ---------------------------------------------------------------- enums
create type public.application_status as enum (
  'new_match', 'tailoring', 'pending_approval', 'approved', 'submitting',
  'submitted', 'failed', 'skipped', 'expired'
);
create type public.outcome as enum ('interview', 'reject', 'ghosted');
create type public.doc_type as enum ('resume', 'cover_letter', 'work_sample', 'transcript');
create type public.pending_request as enum ('none', 'redo', 'edit');

-- ---------------------------------------------------------------- helpers
-- True when the caller holds the agent's short-lived /session JWT. Write policies require
-- `not is_agent()`, so that token can read its student's rows but never write them.
create function public.is_agent() returns boolean
language sql stable set search_path = '' as $$
  select coalesce((auth.jwt() ->> 'agent')::boolean, false)
$$;

-- ---------------------------------------------------------------- FR-ONB-1 auth domain
-- "Before user created" auth hook (supabase/config.jsonc): refuses any account whose email
-- is not @northeastern.edu, whichever client calls Auth.
create function public.hook_before_user_created(event jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case
    when lower(event -> 'user' ->> 'email') like '%@northeastern.edu' then '{}'::jsonb
    else jsonb_build_object('error', jsonb_build_object(
      'http_code', 403,
      'message', 'Only @northeastern.edu email addresses can sign up.'))
  end
$$;
revoke execute on function public.hook_before_user_created(jsonb) from public, anon, authenticated;
grant usage on schema public to supabase_auth_admin;
grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;

-- An existing account may not change its email to another domain.
create function public.enforce_northeastern_email() returns trigger
language plpgsql set search_path = '' as $$
begin
  if lower(coalesce(new.email, '')) not like '%@northeastern.edu' then
    raise exception 'email must be an @northeastern.edu address' using errcode = 'check_violation';
  end if;
  return new;
end
$$;
create trigger enforce_northeastern_email
  before update of email on auth.users
  for each row execute function public.enforce_northeastern_email();

-- ---------------------------------------------------------------- profiles
create table public.profiles (
  user_id uuid primary key references auth.users (id),
  email text check (email ilike '%@northeastern.edu'),
  display_name text,
  profile_json jsonb,
  profile_version int not null default 1,
  github_username text,
  transcript_added boolean not null default false,
  setup_step text,
  first_scrape_done_at timestamptz,
  updated_at timestamptz not null default now()
);

-- profiles.email is copied from auth.users, never written by the client.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (user_id, email) values (new.id, new.email);
  return new;
end
$$;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- profile_version and updated_at are server-owned (no client grant): bump the version when
-- profile_json changes, so tailored documents can record which profile they were built from.
create function public.profiles_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.profile_json is distinct from old.profile_json then
    new.profile_version := old.profile_version + 1;
  end if;
  new.updated_at := now();
  return new;
end
$$;
create trigger profiles_touch
  before update on public.profiles
  for each row execute function public.profiles_touch();

-- ---------------------------------------------------------------- search_configs
create table public.search_configs (
  user_id uuid primary key references auth.users (id),
  nuworks_filters jsonb,
  filter_version int not null default 1,
  posted_within_days int not null default 30 check (posted_within_days in (7, 14, 30, 60)),
  exclude_keywords text[],
  exclude_companies text[],
  coop_cycle text,
  check_interval_min int not null default 30,
  quiet_hours jsonb,
  cycle_nudged_at timestamptz,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- jobs
create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id),
  nuworks_job_id text not null check (nuworks_job_id ~ '^[0-9a-f]{32}$'),
  title text not null,
  employer text not null,
  location text,
  deadline timestamptz,
  postdate timestamptz,
  description text,
  url text not null check (url ~ '^https://northeastern-csm\.symplicity\.com/'),
  first_seen_at timestamptz not null default now(),
  score int not null check (score between 0 and 100),
  matched_terms text[],
  required_docs public.doc_type[],
  manual_reason text,
  unique (user_id, nuworks_job_id),
  unique (id, user_id)
);

-- ---------------------------------------------------------------- applications
create table public.applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id),
  job_id uuid not null,
  status public.application_status not null default 'new_match',
  approved_at timestamptz,
  approved_versions jsonb,
  submitted_at timestamptz,
  failure_reason text,
  outcome public.outcome,
  outcome_at timestamptz,
  nudged_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (user_id, job_id),
  unique (id, user_id),
  foreign key (job_id, user_id) references public.jobs (id, user_id)
);

-- ---------------------------------------------------------------- tailored_documents
create table public.tailored_documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id),
  application_id uuid not null,
  doc_type public.doc_type not null check (doc_type <> 'transcript'),
  content_json jsonb,
  pdf_path text,
  version int not null default 1,
  redo_note text,
  pending_request public.pending_request not null default 'none',
  profile_version int,
  updated_at timestamptz not null default now(),
  unique (application_id, doc_type),
  foreign key (application_id, user_id) references public.applications (id, user_id)
);

-- ---------------------------------------------------------------- grants
-- Supabase's default privileges give anon and authenticated everything on new public tables,
-- so revoke first; column grants only bite once the table-wide grant is gone. anon gets nothing.
revoke all on public.profiles, public.search_configs, public.jobs, public.applications,
  public.tailored_documents from anon, authenticated;
grant select on public.profiles, public.search_configs, public.jobs, public.applications,
  public.tailored_documents to authenticated;
-- profiles: students write only their own columns (PRD section 5). email, profile_version,
-- first_scrape_done_at and updated_at are set by triggers or server code.
grant update (display_name, profile_json, github_username, transcript_added, setup_step)
  on public.profiles to authenticated;
grant insert, update on public.search_configs to authenticated;
grant update (status, outcome, outcome_at) on public.applications to authenticated;
grant update (content_json, redo_note, pending_request) on public.tailored_documents to authenticated;

-- ---------------------------------------------------------------- RLS (default deny, no delete policies)
alter table public.profiles enable row level security;
alter table public.search_configs enable row level security;
alter table public.jobs enable row level security;
alter table public.applications enable row level security;
alter table public.tailored_documents enable row level security;

create policy profiles_select on public.profiles for select to authenticated
  using (user_id = (select auth.uid()));
create policy profiles_update on public.profiles for update to authenticated
  using (user_id = (select auth.uid()) and not (select public.is_agent()))
  with check (user_id = (select auth.uid()) and not (select public.is_agent()));

create policy search_configs_select on public.search_configs for select to authenticated
  using (user_id = (select auth.uid()));
create policy search_configs_insert on public.search_configs for insert to authenticated
  with check (user_id = (select auth.uid()) and not (select public.is_agent()));
create policy search_configs_update on public.search_configs for update to authenticated
  using (user_id = (select auth.uid()) and not (select public.is_agent()))
  with check (user_id = (select auth.uid()) and not (select public.is_agent()));

create policy jobs_select on public.jobs for select to authenticated
  using (user_id = (select auth.uid()));

create policy applications_select on public.applications for select to authenticated
  using (user_id = (select auth.uid()));
create policy applications_update on public.applications for update to authenticated
  using (user_id = (select auth.uid()) and not (select public.is_agent()))
  with check (user_id = (select auth.uid()) and not (select public.is_agent()));

create policy tailored_documents_select on public.tailored_documents for select to authenticated
  using (user_id = (select auth.uid()));
-- Redo / Edit only while the parent application waits for approval.
create policy tailored_documents_update on public.tailored_documents for update to authenticated
  using (
    user_id = (select auth.uid()) and not (select public.is_agent())
    and exists (select 1 from public.applications a
                where a.id = application_id and a.user_id = tailored_documents.user_id
                  and a.status = 'pending_approval'))
  with check (user_id = (select auth.uid()) and not (select public.is_agent()));

-- FR-APR-4: the agent subscribes to Postgres Changes on these tables (RLS still scopes
-- events to the owning student; the agent JWT is read-only).
alter publication supabase_realtime add table public.applications, public.tailored_documents;
