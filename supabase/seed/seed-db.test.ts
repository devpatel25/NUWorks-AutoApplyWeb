// Runs the seed against the local stack (`supabase start`) inside a transaction that is rolled
// back, so other suites sharing the stack never see the demo rows. Skips when it isn't running.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applySeed } from "./apply-seed.ts";
import { buildSeed } from "./seed-data.ts";

const supabaseDir = fileURLToPath(new URL("..", import.meta.url));

function localDbUrl(): string | null {
  try {
    const out = execFileSync("supabase", ["status", "-o", "env"], {
      cwd: supabaseDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return /^DB_URL="?([^"\n]+)"?$/m.exec(out)?.[1] ?? null;
  } catch {
    return null;
  }
}

const url = localDbUrl();
const seed = buildSeed(new Date("2026-12-13T15:00:00Z"));

describe.skipIf(!url)("applySeed (local database)", () => {
  const client = new pg.Client({ connectionString: url ?? undefined });
  beforeAll(async () => {
    await client.connect();
  });
  afterAll(async () => {
    await client.end();
  });

  const count = async (sql: string, args: unknown[] = []) =>
    Number((await client.query(sql, args)).rows[0].n);

  it("FR-ONB-2 the demo user is a complete GoTrue user, so its email code can be sent", async () => {
    await client.query("begin");
    try {
      await applySeed(client, seed);
      const user = (
        await client.query(
          `select instance_id, confirmation_token, recovery_token, email_change,
                  email_change_token_new from auth.users where id = $1`,
          [seed.user.id],
        )
      ).rows[0];
      expect(user).toEqual({
        instance_id: "00000000-0000-0000-0000-000000000000",
        confirmation_token: "",
        recovery_token: "",
        email_change: "",
        email_change_token_new: "",
      });
      expect(
        await count(
          `select count(*) n from auth.identities
            where user_id = $1 and provider = 'email' and identity_data->>'email' = $2`,
          [seed.user.id, seed.user.email],
        ),
      ).toBe(1);
    } finally {
      await client.query("rollback");
    }
  });

  it("FR-ONB-2 a rerun repairs an old-shape demo user (no instance_id, NULL tokens, no identity)", async () => {
    await client.query("begin");
    try {
      const { id, email } = seed.user;
      // A local stack may already hold the repaired demo user, so degrade it in place
      // (this transaction is rolled back).
      await client.query("delete from auth.identities where user_id = $1", [
        id,
      ]);
      // The shape the seed produced before #94: GoTrue cannot scan this row.
      await client.query(
        `insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at,
                                 raw_app_meta_data, raw_user_meta_data, confirmation_token,
                                 recovery_token, email_change, email_change_token_new,
                                 email_change_token_current, phone_change, phone_change_token,
                                 reauthentication_token)
         values ($1, 'authenticated', 'authenticated', $2, now(), now(), now(), '{}', '{}',
                 null, null, null, null, null, null, null, null)
         on conflict (id) do update set instance_id = null, confirmation_token = null,
           recovery_token = null, email_change = null, email_change_token_new = null,
           email_change_token_current = null, phone_change = null,
           phone_change_token = null, reauthentication_token = null`,
        [id, email],
      );
      await applySeed(client, seed);
      const user = (
        await client.query(
          `select instance_id, confirmation_token, recovery_token, email_change,
                  email_change_token_new, email_change_token_current, phone_change,
                  phone_change_token, reauthentication_token
             from auth.users where id = $1`,
          [id],
        )
      ).rows[0];
      expect(user.instance_id).toBe("00000000-0000-0000-0000-000000000000");
      // GoTrue scans these into plain strings, so none may stay NULL.
      for (const [col, v] of Object.entries(user).filter(
        ([k]) => k !== "instance_id",
      ))
        expect(v, col).toBe("");
      expect(
        await count(
          `select count(*) n from auth.identities
            where user_id = $1 and provider = 'email' and identity_data->>'email' = $2`,
          [id, email],
        ),
      ).toBe(1);
    } finally {
      await client.query("rollback");
    }
  });

  it("inserts every status and outcome, and a rerun changes nothing", async () => {
    await client.query("begin");
    try {
      await applySeed(client, seed);
      const snap = async () =>
        (
          await client.query(
            `select status, outcome, count(*)::int n from public.applications
              where user_id = $1 group by 1, 2 order by 1, 2`,
            [seed.user.id],
          )
        ).rows;
      const first = await snap();
      expect(new Set(first.map((r) => r.status)).size).toBe(9);
      expect(new Set(first.map((r) => r.outcome).filter(Boolean)).size).toBe(3);

      // Rows the app or agent add for the demo student between runs must not survive a rerun.
      const u = seed.user.id;
      await client.query(
        `insert into public.devices (id, user_id, name, token_hash) values ($1, $2, 'laptop', 'h')`,
        ["5eed0000-0000-4000-8000-000600000001", u],
      );
      await client.query(
        `insert into public.agent_events (user_id, device_id, type) values ($1, $2, 'heartbeat')`,
        [u, "5eed0000-0000-4000-8000-000600000001"],
      );
      await client.query(
        `insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values ($1, 'https://push.example/e', 'k', 'a')`,
        [u],
      );
      await client.query(
        `insert into public.held_pushes (user_id, kind, payload) values ($1, 'new_match', '{}')`,
        [u],
      );
      await client.query(
        `insert into public.pairing_codes (code_hash, user_id, expires_at) values ('c', $1, now() + interval '10 minutes')`,
        [u],
      );
      await client.query(
        `insert into public.nuworks_filter_snapshots (user_id, definitions, fetched_at) values ($1, '{}', now())`,
        [u],
      );

      await applySeed(client, seed);
      expect(await snap()).toEqual(first);
      for (const t of [
        "devices",
        "agent_events",
        "push_subscriptions",
        "held_pushes",
        "pairing_codes",
        "nuworks_filter_snapshots",
      ])
        expect(
          await count(`select count(*) n from public.${t} where user_id = $1`, [
            u,
          ]),
        ).toBe(0);
      expect(
        await count("select count(*) n from public.jobs where user_id = $1", [
          seed.user.id,
        ]),
      ).toBe(seed.jobs.length);
      expect(
        await count(
          "select count(*) n from public.profiles where user_id = $1 and email = $2",
          [seed.user.id, seed.user.email],
        ),
      ).toBe(1);
      // the status guard is back on before the transaction ends
      expect(
        await count(
          `select count(*) n from pg_trigger
            where tgname = 'applications_status_guard' and tgenabled = 'O'`,
        ),
      ).toBe(1);
    } finally {
      await client.query("rollback");
    }
  });
});
