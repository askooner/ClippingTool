"use client";

import { useEffect, useState } from "react";

const SHORTCUTS: Array<{
  keys: string[];
  label: string;
  group: string;
}> = [
  { keys: ["j", "↓"], label: "Next clip", group: "Navigation" },
  { keys: ["k", "↑"], label: "Previous clip", group: "Navigation" },
  { keys: ["?"], label: "Show shortcuts", group: "Navigation" },
  { keys: ["Esc"], label: "Close overlay", group: "Navigation" },
  { keys: ["Space", "K"], label: "Play / pause", group: "Video (when focused)" },
  { keys: ["M"], label: "Mute / unmute", group: "Video (when focused)" },
  { keys: ["F"], label: "Fullscreen", group: "Video (when focused)" },
  { keys: ["←"], label: "Back 5s", group: "Video (when focused)" },
  { keys: ["→"], label: "Forward 5s", group: "Video (when focused)" },
];

export function ShortcutsHelp() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null;
      const tag = t?.tagName;
      const typing =
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        t?.isContentEditable;
      if (e.key === "Escape") {
        setOpen(false);
        return;
      }
      if (typing) return;
      if (e.key === "?") {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!open) return;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Keyboard shortcuts"
        title="Keyboard shortcuts (?)"
        className="hidden h-8 items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-950 px-2.5 text-xs text-zinc-400 hover:border-zinc-600 hover:text-zinc-200 sm:inline-flex"
      >
        <span className="rounded border border-zinc-700 bg-black px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
          ?
        </span>
        <span>Shortcuts</span>
      </button>

      {open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            role="button"
            tabIndex={-1}
            aria-label="Close"
            onClick={() => setOpen(false)}
            className="absolute inset-0 bg-black/70 backdrop-blur-sm"
          />
          <div
            role="dialog"
            aria-modal="true"
            className="relative w-full max-w-md overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-zinc-900 px-5 py-3">
              <h2 className="text-sm font-semibold text-white">
                Keyboard shortcuts
              </h2>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="text-xs text-zinc-500 hover:text-zinc-300"
              >
                Esc
              </button>
            </div>
            <div className="p-5">
              {groupOrder(SHORTCUTS).map((group) => (
                <div key={group} className="mb-4 last:mb-0">
                  <div className="mb-2 text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                    {group}
                  </div>
                  <ul className="space-y-1.5">
                    {SHORTCUTS.filter((s) => s.group === group).map((s) => (
                      <li
                        key={s.label}
                        className="flex items-center justify-between gap-4 text-sm text-zinc-300"
                      >
                        <span>{s.label}</span>
                        <span className="flex items-center gap-1">
                          {s.keys.map((k, i) => (
                            <span key={i} className="flex items-center gap-1">
                              {i > 0 ? (
                                <span className="text-[10px] text-zinc-600">
                                  or
                                </span>
                              ) : null}
                              <kbd className="rounded border border-zinc-700 bg-black px-1.5 py-0.5 font-mono text-[11px] text-zinc-200">
                                {k}
                              </kbd>
                            </span>
                          ))}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

function groupOrder(shortcuts: typeof SHORTCUTS): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of shortcuts) {
    if (!seen.has(s.group)) {
      seen.add(s.group);
      out.push(s.group);
    }
  }
  return out;
}
