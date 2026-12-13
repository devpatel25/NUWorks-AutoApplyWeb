// FR-ONB-1: only @northeastern.edu addresses can create an account, even when Auth is
// called directly with the anon key (the "before user created" hook), and the profiles row
// copies its email from auth.users. Runs against `supabase start`; mail goes to local Mailpit.
// URL and anon key are read at runtime from `supabase status -o env` and never printed.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";

const supabaseDir = fileURLToPath(new URL("..", import.meta.url));

function localEnv(): Record<string, string> {
  const out = execFileSync("supabase", ["status", "-o", "env"], {
    cwd: supabaseDir,
    encoding: "utf8",
  });
  const env: Record<string, string> = {};
  for (const line of out.split("\n")) {
    const m = /^([A-Z0-9_]+)="?(.*?)"?$/.exec(line.trim());
    if (m?.[1] && m[2] !== undefined) env[m[1]] = m[2];
  }
  return env;
}

// Counts auth.users rows through the local db container (superuser, local only).
function authUserCount(email: string): number {
  const config = readFileSync(
    new URL("../config.jsonc", import.meta.url),
    "utf8",
  );
  const projectId = /"project_id":\s*"([^"]+)"/.exec(config)?.[1];
  if (!projectId)
    throw new Error("project_id not found in supabase/config.jsonc");
  const out = execFileSync(
    "docker",
    [
      "exec",
      "-i",
      `supabase_db_${projectId}`,
      "psql",
      "-U",
      "postgres",
      "-tA",
      "-v",
      `email=${email}`,
    ],
    // stdin, not -c: psql interpolates :'email' (quoted) only in scripts.
    {
      encoding: "utf8",
      input: "select count(*) from auth.users where email = :'email';",
    },
  );
  return Number(out.trim());
}

async function otpFromMailpit(
  mailpitUrl: string,
  email: string,
): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const res = await fetch(
      `${mailpitUrl}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`,
    );
    const body = (await res.json()) as { messages?: { ID: string }[] };
    const id = body.messages?.[0]?.ID;
    if (id) {
      const msg = (await (
        await fetch(`${mailpitUrl}/api/v1/message/${id}`)
      ).json()) as { Text: string };
      const code = /\b(\d{6})\b/.exec(msg.Text)?.[1];
      if (code) return code;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("no OTP email arrived in Mailpit");
}

describe("FR-ONB-1 auth domain restriction (anon key, bypassing the UI)", () => {
  let env: Record<string, string>;
  let supabase: SupabaseClient;

  beforeAll(() => {
    env = localEnv();
    const url = env.API_URL;
    const anonKey = env.ANON_KEY;
    if (!url || !anonKey)
      throw new Error("supabase is not running: run `supabase start`");
    supabase = createClient(url, anonKey, { auth: { persistSession: false } });
  });

  it("FR-ONB-1 signInWithOtp for a gmail address is refused and creates no user", async () => {
    const email = "someone@gmail.com";
    const { error } = await supabase.auth.signInWithOtp({ email });
    expect(error).not.toBeNull();
    expect(authUserCount(email)).toBe(0);
  });

  it("FR-ONB-1 signUp for a gmail address is refused and creates no user", async () => {
    const email = "someone@gmail.com";
    const { error } = await supabase.auth.signUp({
      email,
      password: "not-a-real-password-123",
    });
    expect(error).not.toBeNull();
    expect(authUserCount(email)).toBe(0);
  });

  it("FR-ONB-1 signInWithOtp for a northeastern address succeeds and creates a matching profile", async () => {
    // Unique per run so reruns don't collide; local Auth sends at most 2 emails an hour.
    const email = `x${Date.now()}@northeastern.edu`;
    const { error } = await supabase.auth.signInWithOtp({ email });
    expect(error).toBeNull();

    const token = await otpFromMailpit(env.MAILPIT_URL ?? "", email);
    const { data, error: verifyError } = await supabase.auth.verifyOtp({
      email,
      token,
      type: "email",
    });
    expect(verifyError).toBeNull();
    const userId = data.user?.id;
    expect(userId).toBeDefined();

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("email")
      .eq("user_id", userId ?? "")
      .single();
    expect(profileError).toBeNull();
    expect(profile?.email).toBe(email);
  });
});
