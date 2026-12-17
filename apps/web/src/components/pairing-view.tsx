"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { PAIR_EXPLAINER, pairInstallSteps } from "@/lib/agent-session";
import {
  PAIRING_MESSAGES,
  type DeviceItem,
  buildDevices,
  countdown,
  pairCommand,
} from "@/lib/pairing";
import type { PairingScreenStore } from "@/lib/pairing-screen-store";

type Props = {
  /** Codes and devices, or null when Supabase isn't configured. */
  store: PairingScreenStore | null;
  /** This site's address, for the agent's --api-url. */
  origin: string;
  navigate: (path: string) => void;
};

type List =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; devices: DeviceItem[] };
type Code = { code: string; expiresAt: string };

// FR-ONB-3: a one-time code for `agent pair`, and the student's laptops with
// Revoke. Rules live in lib/pairing.ts; the code is made on the server.
export function PairingView({ store, origin, navigate }: Props) {
  const [list, setList] = useState<List>(
    store
      ? { kind: "loading" }
      : { kind: "error", message: PAIRING_MESSAGES.notSetUp },
  );
  const [code, setCode] = useState<Code | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");

  const load = useCallback(async () => {
    if (!store) return;
    setList({ kind: "loading" });
    const loaded = await store
      .devices()
      .catch(() => ({ kind: "error" }) as const);
    if (loaded.kind === "signed-out") {
      navigate("/sign-in");
      return;
    }
    setList(
      loaded.kind === "ok"
        ? { kind: "ready", devices: buildDevices(loaded.devices) }
        : { kind: "error", message: PAIRING_MESSAGES.loadFailed },
    );
  }, [store, navigate]);

  useEffect(() => {
    void load();
  }, [load]);

  // Tick once a second while a code is on screen.
  useEffect(() => {
    if (!code) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [code]);

  if (!store) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {PAIRING_MESSAGES.notSetUp}
      </p>
    );
  }

  async function getCode() {
    if (!store) return;
    setBusy(true);
    setAlert(null);
    const result = await store
      .newCode()
      .catch(() => ({ kind: "error" }) as const);
    setBusy(false);
    if (result.kind === "signed-out") {
      navigate("/sign-in");
      return;
    }
    if (result.kind === "ok") {
      setCopy("idle");
      setCode({ code: result.code, expiresAt: result.expiresAt });
      return;
    }
    setAlert(
      result.kind === "rate-limited"
        ? PAIRING_MESSAGES.rateLimited
        : PAIRING_MESSAGES.codeFailed,
    );
  }

  async function copyCommand(command: string) {
    const ok = await navigator.clipboard
      .writeText(command)
      .then(() => true)
      .catch(() => false);
    setCopy(ok ? "copied" : "failed");
  }

  async function revoke(deviceId: string) {
    if (!store) return;
    setBusy(true);
    setAlert(null);
    const result = await store.revoke(deviceId).catch(() => "error" as const);
    setBusy(false);
    setConfirming(null);
    if (result === "error") {
      setAlert(PAIRING_MESSAGES.revokeFailed);
      return;
    }
    await load();
  }

  const left = code ? countdown(code.expiresAt, now) : null;
  const live = code && left && !left.expired ? code : null;

  return (
    <div className="space-y-8">
      {alert && (
        <p role="alert" className="text-sm text-destructive">
          {alert}
        </p>
      )}

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Pair a laptop</h2>
        <p className="text-sm text-muted-foreground">
          Install the agent on your laptop, then run the command below. The code
          works once, for 10 minutes.
        </p>
        {live && left ? (
          <div className="space-y-2 rounded-lg border p-4">
            <p className="font-mono text-3xl font-semibold tracking-widest">
              {live.code}
            </p>
            <p className="text-sm text-muted-foreground">
              Expires in {left.text}
            </p>
            <ol className="list-decimal space-y-1 pl-5 text-sm">
              {pairInstallSteps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <code className="block rounded bg-muted p-2 text-sm break-all">
              {pairCommand(live.code, origin)}
            </code>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => void copyCommand(pairCommand(live.code, origin))}
              >
                Copy
              </Button>
              {copy === "copied" && <span className="text-sm">Copied</span>}
              {copy === "failed" && (
                <span className="text-sm">
                  Couldn&apos;t copy. Select the command and copy it by hand.
                </span>
              )}
            </div>
            <p className="text-sm text-muted-foreground">{PAIR_EXPLAINER}</p>
          </div>
        ) : (
          code && (
            <p className="text-sm text-muted-foreground">
              {PAIRING_MESSAGES.expired}
            </p>
          )
        )}
        <Button disabled={busy} onClick={() => void getCode()}>
          {code ? "Get a new code" : "Get a pairing code"}
        </Button>
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xl font-semibold">Your laptops</h2>
          <Button
            variant="outline"
            size="sm"
            disabled={busy || list.kind === "loading"}
            onClick={() => void load()}
          >
            Refresh
          </Button>
        </div>
        {list.kind === "loading" && (
          <p className="text-muted-foreground">Loading your laptops…</p>
        )}
        {list.kind === "error" && (
          <div className="space-y-2">
            <p role="alert" className="text-sm text-destructive">
              {list.message}
            </p>
            <Button variant="outline" onClick={() => void load()}>
              Try again
            </Button>
          </div>
        )}
        {list.kind === "ready" &&
          (list.devices.length === 0 ? (
            <p className="text-muted-foreground">
              {PAIRING_MESSAGES.noDevices}
            </p>
          ) : (
            <ul className="space-y-2">
              {list.devices.map((d) => (
                <li key={d.id} className="space-y-2 rounded-lg border p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="font-medium">{d.name}</p>
                      <p className="text-sm text-muted-foreground">
                        {d.detail}
                      </p>
                    </div>
                    {!d.revoked && confirming !== d.id && (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={() => setConfirming(d.id)}
                      >
                        Revoke
                      </Button>
                    )}
                  </div>
                  {confirming === d.id && (
                    <div className="space-y-2">
                      <p className="text-sm font-medium">Revoke {d.name}?</p>
                      <p className="text-sm text-muted-foreground">
                        {PAIRING_MESSAGES.revokeWarning}
                      </p>
                      <div className="flex gap-2">
                        <Button
                          variant="destructive"
                          size="sm"
                          disabled={busy}
                          onClick={() => void revoke(d.id)}
                        >
                          Yes, revoke
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busy}
                          onClick={() => setConfirming(null)}
                        >
                          Cancel
                        </Button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          ))}
      </section>
    </div>
  );
}
