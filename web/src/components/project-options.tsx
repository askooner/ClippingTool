"use client";

import { useEffect, useRef, useState } from "react";

import { ProjectClipLengthPicker } from "@/components/clip-length-picker";
import { ReanalyzeButton } from "@/components/reanalyze-button";
import type { ClipLengthPref } from "@/lib/clip-limits";
import { btn } from "@/lib/ui";

/**
 * Rarely-used project controls live behind one "Options" button so
 * the header carries only the title and status.
 */
export function ProjectOptions({
  projectId,
  clipLength,
  canReanalyze,
  disabled,
}: {
  projectId: string;
  clipLength: ClipLengthPref;
  canReanalyze: boolean;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className={btn.secondaryS}
      >
        Options
        <svg aria-hidden viewBox="0 0 12 12" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="m3 4.5 3 3 3-3" />
        </svg>
      </button>
      {open ? (
        <div className="absolute right-0 top-10 z-30 flex w-[340px] max-w-[calc(100vw-2rem)] flex-col gap-4 rounded-xl border border-zinc-800 bg-zinc-950 p-4 shadow-2xl">
          <div className="flex flex-col gap-2">
            <div className="text-[13px] font-medium text-zinc-300">Clip length for the next analyze</div>
            <ProjectClipLengthPicker projectId={projectId} initial={clipLength} disabled={disabled} />
          </div>
          {canReanalyze ? (
            <div className="flex flex-col gap-2 border-t border-zinc-900 pt-4">
              <div className="text-[13px] font-medium text-zinc-300">Find clips again</div>
              <p className="text-xs text-zinc-500">
                Replaces clips you haven&rsquo;t rendered. Rendered clips stay. The transcript is reused, so this only costs the AI step.
              </p>
              <ReanalyzeButton projectId={projectId} />
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
