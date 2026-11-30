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
      <div className="flex flex-wrap items-center gap-2 rounded-md border border-ce-rule-strong bg-ce-surface-2 px-3 py-2 text-xs text-ce-ink">
        <span>Replace the clips you haven&rsquo;t rendered?</span>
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
          className="rounded bg-ce-ink px-2 py-0.5 font-medium text-ce-bg hover:bg-ce-ink-hover disabled:opacity-50"
        >
          {busy ? "Starting…" : "Yes, find clips again"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => setConfirming(false)}
          className="rounded border border-ce-rule-strong px-2 py-0.5 text-ce-ink hover:border-ce-ink"
        >
          Cancel
        </button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2">
      {error ? (
        <span className="ce-error text-xs text-ce-ink">{error}</span>
      ) : null}
      <button
        type="button"
        onClick={() => setConfirming(true)}
        className="inline-flex h-8 items-center rounded-md border border-ce-rule-strong px-3 text-[13px] font-medium text-ce-ink hover:border-ce-rule-strong hover:text-white"
        title="Delete current candidates and run a fresh analyze with the latest prompt + metadata."
      >
        Find clips again
      </button>
    </div>
  );
}
