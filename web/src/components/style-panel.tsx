"use client";

import { useState } from "react";

export type CaptionStyle = {
  font: "anton" | "inter" | "sans" | "sans-bold";
  size_px: number; // pixels at a 1080-tall (portrait) or 1080-wide (landscape) reference frame
  color_text: string;
  color_outline: string;
  position: "top" | "middle" | "bottom";
  words_per_chunk: number;
};

export const SIZE_PRESETS = [
  { value: 90, label: "S" },
  { value: 120, label: "M" },
  { value: 160, label: "L" },
  { value: 200, label: "XL" },
];

export type RenderStyle = {
  aspect_ratio: "9:16" | "16:9" | "1:1" | "4:5";
  caption_style: CaptionStyle;
};

const DEFAULT_STYLE: RenderStyle = {
  aspect_ratio: "9:16",
  caption_style: {
    font: "anton",
    size_px: 120,
    color_text: "#FFFFFF",
    color_outline: "#000000",
    position: "bottom",
    words_per_chunk: 3,
  },
};

const ASPECT_OPTIONS: Array<{
  value: RenderStyle["aspect_ratio"];
  label: string;
  hint: string;
}> = [
  { value: "9:16", label: "9:16", hint: "Shorts / Reels / TikTok" },
  { value: "16:9", label: "16:9", hint: "YouTube landscape" },
  { value: "1:1", label: "1:1", hint: "Square (IG feed)" },
  { value: "4:5", label: "4:5", hint: "IG portrait" },
];

const FONT_OPTIONS: Array<{ value: CaptionStyle["font"]; label: string }> = [
  { value: "anton", label: "Anton (Impact-style, reels)" },
  { value: "inter", label: "Liberation Bold (modern)" },
  { value: "sans-bold", label: "Sans Bold (clean)" },
  { value: "sans", label: "Sans (light)" },
];


const POSITION_OPTIONS: Array<{ value: CaptionStyle["position"]; label: string }> = [
  { value: "top", label: "Top" },
  { value: "middle", label: "Middle" },
  { value: "bottom", label: "Bottom" },
];

const TEXT_SWATCHES = ["#FFFFFF", "#FFEB3B", "#FF4081", "#00E5FF", "#00E676"];
const OUTLINE_SWATCHES = ["#000000", "#FFFFFF", "#1E1E1E"];

export { DEFAULT_STYLE };

export function StylePanel({
  style,
  onChange,
  disabled,
}: {
  style: RenderStyle;
  onChange: (next: RenderStyle) => void;
  disabled?: boolean;
}) {
  const cs = style.caption_style;
  const setCaption = (patch: Partial<CaptionStyle>) =>
    onChange({ ...style, caption_style: { ...cs, ...patch } });

  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-5">
      <div className="mb-4 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-zinc-300">Render style</h3>
        <span className="text-xs text-zinc-500">Applies to all selected clips</span>
      </div>

      <Row label="Aspect ratio">
        <Chips
          value={style.aspect_ratio}
          options={ASPECT_OPTIONS}
          onChange={(v) => onChange({ ...style, aspect_ratio: v })}
          disabled={disabled}
        />
      </Row>

      <Row label="Caption font">
        <select
          value={cs.font}
          onChange={(e) => setCaption({ font: e.target.value as CaptionStyle["font"] })}
          disabled={disabled}
          className="w-full rounded border border-zinc-700 bg-black px-3 py-2 text-sm text-white focus:border-indigo-400 focus:outline-none disabled:opacity-50"
        >
          {FONT_OPTIONS.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>
      </Row>

      <Row label="Size" hint="Pixels at 1080p reference — scales to any aspect">
        <div className="flex flex-wrap items-center gap-1.5">
          {SIZE_PRESETS.map((p) => (
            <button
              key={p.value}
              type="button"
              onClick={() => setCaption({ size_px: p.value })}
              disabled={disabled}
              className={`rounded px-3 py-1.5 text-xs font-medium transition disabled:opacity-50 ${
                cs.size_px === p.value
                  ? "bg-indigo-500 text-white"
                  : "border border-zinc-700 text-zinc-300 hover:border-zinc-500"
              }`}
            >
              {p.label} · {p.value}
            </button>
          ))}
          <input
            type="number"
            min={40}
            max={320}
            step={2}
            value={cs.size_px}
            onChange={(e) => {
              const n = parseInt(e.target.value || "0", 10);
              if (!Number.isFinite(n)) return;
              setCaption({ size_px: Math.max(40, Math.min(320, n)) });
            }}
            disabled={disabled}
            className="w-20 rounded border border-zinc-700 bg-black px-2 py-1.5 text-xs text-white focus:border-indigo-400 focus:outline-none disabled:opacity-50"
            title="Custom pixel size (40–320)"
          />
          <span className="text-[10px] text-zinc-500">px</span>
        </div>
      </Row>

      <Row label="Position">
        <Chips
          value={cs.position}
          options={POSITION_OPTIONS}
          onChange={(v) => setCaption({ position: v })}
          disabled={disabled}
        />
      </Row>

      <Row label="Text color">
        <Swatches
          value={cs.color_text}
          options={TEXT_SWATCHES}
          onChange={(v) => setCaption({ color_text: v })}
          disabled={disabled}
        />
      </Row>

      <Row label="Outline">
        <Swatches
          value={cs.color_outline}
          options={OUTLINE_SWATCHES}
          onChange={(v) => setCaption({ color_outline: v })}
          disabled={disabled}
        />
      </Row>

      <Row label="Words at a time" hint="Fewer = punchier, less overlap">
        <Chips
          value={String(cs.words_per_chunk)}
          options={[
            { value: "1", label: "1" },
            { value: "2", label: "2" },
            { value: "3", label: "3" },
            { value: "4", label: "4" },
            { value: "5", label: "5" },
          ]}
          onChange={(v) => setCaption({ words_per_chunk: parseInt(v, 10) })}
          disabled={disabled}
        />
      </Row>
    </div>
  );
}

function Row({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-[140px_1fr] sm:items-center">
      <div>
        <div className="text-xs font-medium text-zinc-400">{label}</div>
        {hint ? <div className="text-[10px] text-zinc-600">{hint}</div> : null}
      </div>
      <div>{children}</div>
    </div>
  );
}

function Chips<T extends string>({
  value,
  options,
  onChange,
  disabled,
}: {
  value: T;
  options: Array<{ value: T; label: string; hint?: string }>;
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          disabled={disabled}
          title={o.hint}
          className={`rounded px-3 py-1.5 text-xs font-medium transition disabled:opacity-50 ${
            o.value === value
              ? "bg-indigo-500 text-white"
              : "border border-zinc-700 text-zinc-300 hover:border-zinc-500"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Swatches({
  value,
  options,
  onChange,
  disabled,
}: {
  value: string;
  options: string[];
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {options.map((c) => (
        <button
          key={c}
          type="button"
          onClick={() => onChange(c)}
          disabled={disabled}
          className={`h-8 w-8 rounded-full border-2 transition disabled:opacity-50 ${
            c.toLowerCase() === value.toLowerCase()
              ? "border-indigo-400 ring-2 ring-indigo-400/40"
              : "border-zinc-700 hover:border-zinc-400"
          }`}
          style={{ backgroundColor: c }}
          title={c}
        />
      ))}
      <input
        type="color"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        className="h-8 w-8 cursor-pointer rounded border border-zinc-700 bg-transparent disabled:opacity-50"
        title="Custom color"
      />
    </div>
  );
}
