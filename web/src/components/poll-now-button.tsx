"use client";

import { useState, useTransition } from "react";

import { pollNow } from "@/app/actions/incoming";
import { btn } from "@/lib/ui";

export function PollNowButton() {
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="flex items-center gap-3">
      {msg ? <span className="text-xs text-ce-ink-3">{msg}</span> : null}
      <button
        type="button"
        disabled={busy}
        className={btn.secondaryS}
        onClick={() => {
          setMsg(null);
          start(async () => {
            const res = await pollNow();
            setMsg(res.ok ? "Checking now. New episodes show up in Inbox in about 10s." : res.error ?? "Couldn't check right now.");
          });
        }}
      >
        {busy ? "Checking…" : "Check for new episodes"}
      </button>
    </div>
  );
}
