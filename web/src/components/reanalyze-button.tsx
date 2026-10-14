"use client";

import { useState, useTransition } from "react";

import { reanalyzeProject } from "@/app/actions/projects";

/**
 * "Re-analyze" button on done / awaiting-selection projects. Deletes
 * all unrendered candidate clips (keeps anything already rendered),
 * clears the modal_job_id, and fires a fresh analyze — picks up the
 * current prompt + metadata pipeline without the user having to
 * re-upload or paste the URL again.
 *
 * Confirms once before firing because this nukes candidate clips the
 * user may have been reviewing. Rendered clips are preserved.
 */
export function ReanalyzeButton({ projectId }: { projectId: string }) {
  const [busy, startTransition] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (confirming) {
    return (
      <div className="flex items-center gap-2 rounded-md border border-amber-700/60 bg-amber-950/40 px-3 py-1.5 text-xs text-amber-200">
        <span>Delete current candidates and run analyze again?</span>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setError(null);
            startTransition(async () => {
              const res = await reanalyzeProject(projectId);
              if (!res.ok) {
                setError(res.error ?? "Re-analyze failed.");
                setConfirming(false);
                return;
              }
              // Page will revalidate; the status badge will flip to
              // analyzing and the auto-poller takes over.
              setConfirming(false);
              if (typeof window !== "undefined") window.location.reload();
            });
          }}
          className="rounded bg-amber-500 px-2 py-0.5 font-medium text-black hover:bg-amber-400 disabled:opacity-50"
        >
          {busy ? "Kicking…" : "Yes, re-analyze"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => setConfirming(false)}
          className="rounded border border-amber-700 px-2 py-0.5 text-amber-200 hover:border-amber-500"
        >
          Cancel
        </button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2">
      {error ? (
        <span className="text-xs text-red-400">{error}</span>
      ) : null}
      <button
        type="button"
        onClick={() => setConfirming(true)}
        className="rounded border border-zinc-700 px-2.5 py-1 text-xs text-zinc-300 hover:border-zinc-500 hover:text-white"
        title="Delete current candidates and run a fresh analyze with the latest prompt + metadata."
      >
        Re-analyze
      </button>
    </div>
  );
}
