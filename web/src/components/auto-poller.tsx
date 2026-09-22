"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * When the project is in a transient state (pending / analyzing /
 * rendering), poll `router.refresh()` on an interval so the page
 * updates live without the user manually reloading. Stops
 * automatically once the state becomes terminal (awaiting_selection
 * / done / failed) or the user picks clips.
 */
const POLL_STATES = new Set(["pending", "analyzing", "rendering"]);
const INTERVAL_MS = 4_000;

export function AutoPoller({ status }: { status: string }) {
  const router = useRouter();

  useEffect(() => {
    if (!POLL_STATES.has(status)) return;
    const id = setInterval(() => {
      router.refresh();
    }, INTERVAL_MS);
    return () => clearInterval(id);
  }, [status, router]);

  return null;
}
