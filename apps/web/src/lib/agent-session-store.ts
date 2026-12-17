// FR-AGT-2 where the banner reads the latest agent heartbeat and records a
// login request, as an interface so the component can use a fake.
import type { LatestHeartbeat } from "@/lib/agent-session";

export type AgentSessionLoaded =
  | { kind: "signed-out"; latest: null }
  | { kind: "error"; latest: null }
  | { kind: "ok"; latest: LatestHeartbeat | null };

export type AgentSessionStore = {
  load(): Promise<AgentSessionLoaded>;
  requestLogin(): Promise<"ok" | "error">;
};
