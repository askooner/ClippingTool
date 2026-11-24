"use client";

import { useState, useTransition } from "react";

import { savePreferences } from "@/app/actions/preferences";
import { ClipLengthPicker } from "@/components/clip-length-picker";
import { DEFAULT_STYLE, StylePanel, type RenderStyle } from "@/components/style-panel";
import type { ClipLengthPref } from "@/lib/clip-limits";
import { btn } from "@/lib/ui";

export function DefaultsForm({
  initialClipLength,
  initialStyle,
}: {
  initialClipLength: ClipLengthPref;
  initialStyle: RenderStyle | null;
}) {
  const [clipLength, setClipLength] = useState(initialClipLength);
  const [style, setStyle] = useState<RenderStyle>(initialStyle ?? DEFAULT_STYLE);
  const [dirty, setDirty] = useState(false);
  const [saving, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);

  function save() {
    setMsg(null);
    start(async () => {
      const res = await savePreferences({ default_clip_length: clipLength, default_style: style });
      if (res.ok) {
        setDirty(false);
        setMsg("Saved");
      } else {
        setMsg(res.error ?? "Couldn't save. Try again.");
      }
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium text-zinc-200">Clip length</span>
        <ClipLengthPicker
          value={clipLength}
          onChange={(v) => {
            setClipLength(v);
            setDirty(true);
          }}
        />
      </div>
      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium text-zinc-200">Render style</span>
        <StylePanel
          style={style}
          onChange={(s) => {
            setStyle(s);
            setDirty(true);
          }}
        />
      </div>
      <div className="flex items-center gap-3 border-t border-zinc-900 pt-5">
        <button type="button" onClick={save} disabled={saving || !dirty} className={btn.primaryM}>
          {saving ? "Saving…" : "Save defaults"}
        </button>
        {msg ? <span className="text-[13px] text-zinc-400">{msg}</span> : null}
      </div>
    </div>
  );
}
