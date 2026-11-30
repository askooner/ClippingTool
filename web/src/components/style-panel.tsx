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
    <div className="flex flex-col gap-3">
      <Row label="Ratio">
        <Chips
          value={style.aspect_ratio}
          options={ASPECT_OPTIONS}
          onChange={(v) => onChange({ ...style, aspect_ratio: v })}
          disabled={disabled}
        />
      </Row>

      <Row label="Font">
        <select
          value={cs.font}
          onChange={(e) => setCaption({ font: e.target.value as CaptionStyle["font"] })}
          disabled={disabled}
          className="w-full rounded border border-ce-rule-strong bg-ce-surface-2 px-2.5 py-1.5 text-xs text-ce-ink focus:border-ce-ink focus:outline-none disabled:opacity-50"
        >
          {FONT_OPTIONS.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>
      </Row>

      <Row label="Size">
        <div className="flex flex-wrap items-center gap-1">
          {SIZE_PRESETS.map((p) => (
            <button
              key={p.value}
              type="button"
              onClick={() => setCaption({ size_px: p.value })}
              disabled={disabled}
              className={`rounded px-2 py-1 text-[11px] font-medium transition disabled:opacity-50 ${
                cs.size_px === p.value
                  ? "bg-ce-ink text-ce-bg"
                  : "border border-ce-rule-strong text-ce-ink-2 hover:bg-ce-surface-2 hover:text-ce-ink"
              }`}
            >
              {p.label}
            </button>
          ))}
          <div className="ml-1 flex items-center gap-1 rounded border border-ce-rule-strong bg-ce-surface-2 pl-2 pr-1">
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
              className="w-12 bg-transparent py-1 text-[11px] text-white focus:outline-none disabled:opacity-50"
              title="Custom pixel size (40–320)"
            />
            <span className="pr-1 text-[10px] text-ce-ink-2">px</span>
          </div>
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

      <Row label="Colors">
        <div className="flex flex-wrap items-center gap-4">
          <ColorGroup
            label="Fill"
            value={cs.color_text}
            options={TEXT_SWATCHES}
            onChange={(v) => setCaption({ color_text: v })}
            disabled={disabled}
          />
          <ColorGroup
            label="Outline"
            value={cs.color_outline}
            options={OUTLINE_SWATCHES}
            onChange={(v) => setCaption({ color_outline: v })}
            disabled={disabled}
          />
        </div>
      </Row>

      <Row label="Words">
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
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-[72px_1fr] items-center gap-3">
      <div className="ce-meta text-ce-ink-2">
        {label}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function ColorGroup({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="ce-meta text-ce-ink-2">
        {label}
      </span>
      {options.map((c) => (
        <button
          key={c}
          type="button"
          onClick={() => onChange(c)}
          disabled={disabled}
          className={`h-5 w-5 rounded-full border transition disabled:opacity-50 ${
            c.toLowerCase() === value.toLowerCase()
              ? "border-ce-ink outline outline-2 outline-offset-2 outline-ce-ink"
              : "border-ce-rule-strong hover:border-ce-ink-2"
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
        className="h-5 w-5 cursor-pointer rounded border border-ce-rule-strong bg-transparent disabled:opacity-50"
        title="Custom color"
      />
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
    <div className="flex flex-wrap gap-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          disabled={disabled}
          title={o.hint}
          className={`rounded px-2 py-1 text-[11px] font-medium transition disabled:opacity-50 ${
            o.value === value
              ? "bg-ce-ink text-ce-bg"
              : "border border-ce-rule-strong text-ce-ink-2 hover:bg-ce-surface-2 hover:text-ce-ink"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

