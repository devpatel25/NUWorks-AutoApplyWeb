// Writes SeedData with a database-owner connection. The caller owns the transaction.
// Idempotent: the demo user's rows are deleted and re-inserted under fixed ids, so a rerun
// leaves exactly the same state. The status guard is switched off only inside this
// transaction (it refuses inserts that start past new_match); ALTER TABLE is transactional,
// so a failure or rollback restores it.
import type { SeedData } from "./seed-data.ts";

export interface Queryable {
  query(sql: string, args?: unknown[]): Promise<unknown>;
}

// begin/commit around fn. A failing rollback (dead connection) must not hide the real error.
export async function runInTransaction(
  db: Queryable,
  fn: () => Promise<void>,
): Promise<void> {
  await db.query("begin");
  try {
    await fn();
    await db.query("commit");
  } catch (e) {
    await db.query("rollback").catch(() => {});
    throw e;
  }
}

export async function applySeed(db: Queryable, s: SeedData): Promise<void> {
  const u = s.user.id;
  // Raw auth.users insert: GoTrue's sign-up hook is bypassed on purpose. GoTrue still has to
  // find this user to email a sign-in code, so it needs the default instance_id, empty-string
  // tokens (NULLs break its row scan) and an email identity. Rerun also repairs older seeds.
  await db.query(
    `insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at,
                             updated_at, raw_app_meta_data, raw_user_meta_data,
                             confirmation_token, recovery_token, email_change,
                             email_change_token_new)
     values ($1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', $2,
             now(), now(), now(), '{"provider":"email","providers":["email"]}', '{}',
             '', '', '', '')
     on conflict (id) do update set
       instance_id = excluded.instance_id, confirmation_token = '', recovery_token = '',
       email_change = '', email_change_token_new = '', email_change_token_current = '',
       phone_change = '', phone_change_token = '', reauthentication_token = '',
       raw_app_meta_data = excluded.raw_app_meta_data`,
    [u, s.user.email],
  );
  await db.query(
    `insert into auth.identities (id, user_id, provider_id, provider, identity_data,
                                  last_sign_in_at, created_at, updated_at)
     values (gen_random_uuid(), $1::uuid, $1::text, 'email',
             jsonb_build_object('sub', $1::text, 'email', $2::text, 'email_verified', true),
             now(), now(), now())
     on conflict (provider_id, provider) do nothing`,
    [u, s.user.email],
  );

  // Children before parents: agent_events references devices.
  for (const t of [
    "tailored_documents",
    "agent_uploads",
    "applications",
    "jobs",
    "project_sources",
    "search_configs",
    "agent_events",
    "held_pushes",
    "push_subscriptions",
    "pairing_codes",
    "devices",
    "nuworks_filter_snapshots",
  ])
    await db.query(`delete from public.${t} where user_id = $1`, [u]);

  await db.query(
    `update public.profiles set display_name = $2, profile_json = $3::jsonb,
            setup_step = $4, first_scrape_done_at = now(), transcript_added = false
      where user_id = $1`,
    [u, s.user.display_name, JSON.stringify(s.profile), s.user.setup_step],
  );
  const c = s.search_config;
  await db.query(
    `insert into public.search_configs (user_id, posted_within_days, exclude_keywords,
            exclude_companies, coop_cycle, check_interval_min)
     values ($1, $2, $3, $4, $5, $6)`,
    [
      u,
      c.posted_within_days,
      c.exclude_keywords,
      c.exclude_companies,
      c.coop_cycle,
      c.check_interval_min,
    ],
  );
  for (const p of s.projects)
    await db.query(
      `insert into public.project_sources (id, user_id, source, title, summary)
       values ($1, $2, 'manual', $3, $4::jsonb)`,
      [p.id, u, p.title, JSON.stringify(p.summary)],
    );
  for (const j of s.jobs)
    await db.query(
      `insert into public.jobs (id, user_id, nuworks_job_id, title, employer, location, deadline,
              postdate, description, url, score, matched_terms, required_docs, manual_reason)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::public.doc_type[],$14)`,
      [
        j.id,
        u,
        j.nuworks_job_id,
        j.title,
        j.employer,
        j.location,
        j.deadline,
        j.postdate,
        j.description,
        j.url,
        j.score,
        j.matched_terms,
        j.required_docs,
        j.manual_reason,
      ],
    );

  await db.query(
    "alter table public.applications disable trigger applications_status_guard",
  );
  for (const a of s.applications)
    await db.query(
      `insert into public.applications (id, user_id, job_id, status, approved_at, approved_versions,
              submitted_at, failure_reason, outcome, outcome_at, nudged_at)
       values ($1,$2,$3,$4::public.application_status,$5,$6::jsonb,$7,$8,$9::public.outcome,$10,$11)`,
      [
        a.id,
        u,
        a.job_id,
        a.status,
        a.approved_at,
        a.approved_versions && JSON.stringify(a.approved_versions),
        a.submitted_at,
        a.failure_reason,
        a.outcome,
        a.outcome_at,
        a.nudged_at,
      ],
    );
  await db.query(
    "alter table public.applications enable trigger applications_status_guard",
  );

  for (const d of s.documents)
    await db.query(
      `insert into public.tailored_documents (id, user_id, application_id, doc_type, content_json,
              pdf_path, version, profile_version)
       values ($1,$2,$3,$4::public.doc_type,$5::jsonb,$6,$7,$8)`,
      [
        d.id,
        u,
        d.application_id,
        d.doc_type,
        JSON.stringify(d.content_json),
        d.pdf_path,
        d.version,
        d.profile_version,
      ],
    );
}
