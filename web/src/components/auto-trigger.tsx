"use client";

import { useEffect, useRef } from "react";

import { retryAnalyze } from "@/app/actions/projects";

/**
 * Auto-fires the Modal trigger once when the project page mounts in
 * `pending` state without a Modal job already in flight. Server-side
 * idempotency (retryAnalyze checks projects.modal_job_id) prevents
 * duplicates if React strict-mode double-invokes useEffect.
 * Renders nothing — the page's AnalyzeProgress covers user-facing
 * state, this component just does the kick.
 */
export function AutoTrigger({ projectId }: { projectId: string }) {
  const fired = useRef(false);
  useEffect(() => {
    if (fired.current) return;
    fired.current = true;
    retryAnalyze(projectId).catch(() => {
      /* If it errored, the "Retry" button will appear after ~30s. */
    });
  }, [projectId]);
  return null;
}
