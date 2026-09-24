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
// Faster poll while analyzing so the stage bar feels live; slower
// while rendering (each clip takes minutes and there's less to say).
const POLL_INTERVALS: Record<string, number> = {
  pending: 3_000,
  analyzing: 2_000,
  rendering: 4_000,
};

export function AutoPoller({ status }: { status: string }) {
  const router = useRouter();

  useEffect(() => {
    const interval = POLL_INTERVALS[status];
    if (!interval) return;
    const id = setInterval(() => {
      router.refresh();
    }, interval);
    return () => clearInterval(id);
  }, [status, router]);

  return null;
}
