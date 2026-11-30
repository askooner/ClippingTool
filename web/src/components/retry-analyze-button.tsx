"use client";

import { useEffect, useState, useTransition } from "react";

import { retryAnalyze } from "@/app/actions/projects";

/**
 * Small secondary control that appears only if a project stays in
 * "pending" for longer than ~30s (indicating the worker didn't pick
 * it up). The auto-kick has already fired by then; this is the
 * "I've been waiting too long" escape hatch, not a primary action.
 */
export function RetryAnalyzeButton({
  projectId,
  startedAt,
}: {
  projectId: string;
  startedAt: string | null;
}) {
  const [visible, setVisible] = useState(false);
  const [busy, startTransition] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    const started = startedAt ? new Date(startedAt).getTime() : Date.now();
    const already = Date.now() - started;
    if (already >= 30_000) {
      setVisible(true);
      return;
    }
    const t = setTimeout(() => setVisible(true), 30_000 - already);
    return () => clearTimeout(t);
  }, [startedAt]);

  if (!visible) return null;

  return (
    <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-ce-rule pt-4 text-xs text-ce-ink-3">
      <span>Still stuck on pending?</span>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          startTransition(async () => {
            const res = await retryAnalyze(projectId, { force: true });
            setMsg(
              res.ok
                ? "Kicked. Should move any moment."
                : `Failed: ${res.error ?? "unknown"}`,
            );
          });
        }}
        className="rounded border border-ce-rule-strong px-2.5 py-1 font-medium text-ce-ink hover:border-ce-rule-strong disabled:opacity-50"
      >
        {busy ? "Kicking…" : "Retry worker"}
      </button>
      {msg ? <span className="text-ce-ink-2">{msg}</span> : null}
    </div>
  );
}
