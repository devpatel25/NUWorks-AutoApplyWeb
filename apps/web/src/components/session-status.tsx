"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  BANNER_TEXT,
  LOGIN_BUTTON_LABEL,
  LOGIN_FAILED_MESSAGE,
  type LatestHeartbeat,
  isAgentOnline,
  loginRequestMessage,
  sessionExpired,
} from "@/lib/agent-session";
import type { AgentSessionStore } from "@/lib/agent-session-store";
import { browserAgentSessionStore } from "@/lib/supabase/agent-session-store";

const POLL_MS = 30_000;

// FR-AGT-2: while the latest heartbeat says the NUworks session expired, show
// a banner (always) and a dialog (once per page load) with a button that asks
// the laptop agent to open the login. Rules live in lib/agent-session.ts. A
// failed read shows nothing: the banner only helps, it never blocks.
export function SessionStatus({ store }: { store: AgentSessionStore | null }) {
  const [latest, setLatest] = useState<LatestHeartbeat | null>(null);
  const [dialog, setDialog] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const dialogShown = useRef(false);

  useEffect(() => {
    if (!store) return;
    let live = true;
    const poll = () =>
      void store
        .load()
        .catch(() => ({ kind: "error", latest: null }) as const)
        .then((loaded) => {
          if (!live) return;
          // A failed read keeps what we last knew (no banner flicker).
          if (loaded.kind === "error") return;
          setLatest(loaded.latest);
          if (sessionExpired(loaded.latest) && !dialogShown.current) {
            dialogShown.current = true;
            setDialog(true);
          }
        });
    poll();
    const id = setInterval(poll, POLL_MS);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [store]);

  async function requestLogin() {
    if (!store) return;
    const result = await store.requestLogin().catch(() => "error" as const);
    setNotice(
      result === "ok"
        ? loginRequestMessage(
            isAgentOnline(latest?.createdAt ?? null, new Date()),
          )
        : LOGIN_FAILED_MESSAGE,
    );
  }

  if (!sessionExpired(latest)) return null;
  return (
    <>
      <section
        role="alert"
        className="space-y-2 rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-sm"
      >
        <p>{BANNER_TEXT}</p>
        <Button size="sm" onClick={() => void requestLogin()}>
          {LOGIN_BUTTON_LABEL}
        </Button>
        {notice && <p>{notice}</p>}
      </section>
      {dialog && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="NUworks session expired"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-sm space-y-3 rounded-lg bg-background p-4">
            <p className="font-medium">{BANNER_TEXT}</p>
            <Button variant="outline" onClick={() => setDialog(false)}>
              Close
            </Button>
          </div>
        </div>
      )}
    </>
  );
}

/** SessionStatus on the browser's Supabase store; mounted by AppNav. */
export function BrowserSessionStatus() {
  const [store] = useState(browserAgentSessionStore);
  return <SessionStatus store={store} />;
}
