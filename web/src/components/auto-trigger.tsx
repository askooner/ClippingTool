"use client";

import { useEffect, useRef, useState } from "react";

import { retryAnalyze } from "@/app/actions/projects";

/**
 * Auto-fires the Modal trigger once when the project page mounts in
 * `pending` state without a Modal job already in flight. Server-side
 * idempotency (retryAnalyze checks projects.modal_job_id) prevents
 * duplicates if React strict-mode double-invokes useEffect.
 */
export function AutoTrigger({ projectId }: { projectId: string }) {
  const fired = useRef(false);
  const [status, setStatus] = useState<"idle" | "firing" | "ok" | "error">(
    "idle",
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (fired.current) return;
    fired.current = true;
    setStatus("firing");
    retryAnalyze(projectId)
      .then((res) => {
        if (res.ok) {
          setStatus("ok");
        } else {
          setStatus("error");
          setError(res.error ?? "unknown");
        }
      })
      .catch((e) => {
        setStatus("error");
        setError(e instanceof Error ? e.message : String(e));
      });
  }, [projectId]);

  if (status === "idle" || status === "firing") {
    return (
      <p className="mt-3 text-xs text-zinc-500">
        Kicking off the worker… (cold starts can take ~30s)
      </p>
    );
  }
  if (status === "ok") {
    return (
      <p className="mt-3 text-xs text-emerald-400">
        Worker spawned. Refresh in a few seconds to see progress.
      </p>
    );
  }
  return (
    <p className="mt-3 text-xs text-red-400">
      Couldn't reach the worker: {error}. Click "Retry / kick the worker" below.
    </p>
  );
}
