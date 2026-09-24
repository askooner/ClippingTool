"use client";

import type { CaptionStyle, RenderStyle } from "@/components/style-panel";

/**
 * Compact CSS mock of the burned caption. Not pixel-perfect vs
 * libass but close enough to pick font/size/color/position without
 * kicking a real render. Kept small on purpose — this is a
 * glance-check, not a canvas.
 */

const ASPECT_TO_RATIO: Record<RenderStyle["aspect_ratio"], number> = {
  "9:16": 9 / 16,
  "16:9": 16 / 9,
  "1:1": 1,
  "4:5": 4 / 5,
};

const FONT_TO_CSS: Record<CaptionStyle["font"], string> = {
  anton: "var(--font-anton), Impact, 'Arial Narrow Bold', sans-serif",
  inter: "var(--font-geist-sans), system-ui, sans-serif",
  "sans-bold": "system-ui, -apple-system, sans-serif",
  sans: "system-ui, -apple-system, sans-serif",
};

const SAMPLE = "This is what your captions will look like on the clip.";

export function StylePreview({ style }: { style: RenderStyle }) {
  const cs = style.caption_style;
  const ratio = ASPECT_TO_RATIO[style.aspect_ratio];

  const chunkSize = Math.max(1, cs.words_per_chunk);
  const words = SAMPLE.split(/\s+/);
  const chunks: string[] = [];
  for (let i = 0; i < words.length; i += chunkSize) {
    chunks.push(words.slice(i, i + chunkSize).join(" "));
  }
  const previewChunk = chunks[Math.min(1, chunks.length - 1)] ?? SAMPLE;

  const fontWeight =
    cs.font === "anton" || cs.font === "sans-bold" ? 700 : 500;
  const isAnton = cs.font === "anton";
  const letterSpacing = isAnton ? "0.03em" : "0";
  const textTransform = isAnton ? "uppercase" : "none";

  const o = cs.color_outline;
  const outline = [
    `-1.5px -1.5px 0 ${o}`,
    `1.5px -1.5px 0 ${o}`,
    `-1.5px 1.5px 0 ${o}`,
    `1.5px 1.5px 0 ${o}`,
    `0 -1.5px 0 ${o}`,
    `0 1.5px 0 ${o}`,
    `-1.5px 0 0 ${o}`,
    `1.5px 0 0 ${o}`,
    `0 2px 4px rgba(0,0,0,0.5)`,
  ].join(", ");

  const positionClass =
    cs.position === "top"
      ? "items-start pt-[8%]"
      : cs.position === "middle"
        ? "items-center"
        : "items-end pb-[10%]";

  return (
    <div className="flex flex-col items-center gap-2">
      <div className="text-[10px] font-medium uppercase tracking-wide text-zinc-500">
        Preview
      </div>
      <div
        className="relative overflow-hidden rounded-md ring-1 ring-zinc-800"
        style={{
          aspectRatio: `${ratio}`,
          maxHeight: "260px",
          maxWidth: `min(100%, calc(260px * ${ratio}))`,
          width: "100%",
          containerType: "size",
          background:
            "linear-gradient(160deg, #1e293b 0%, #0f172a 60%, #020617 100%)",
        }}
      >
        <div
          className={`absolute inset-0 flex justify-center px-[4%] ${positionClass}`}
        >
          <div
            className="text-center leading-[1.05]"
            style={{
              fontFamily: FONT_TO_CSS[cs.font],
              fontSize: `${
                (cs.size_px / (ratio < 1 ? 1920 : 1080)) * 100
              }cqh`,
              color: cs.color_text,
              fontWeight,
              letterSpacing,
              textTransform: textTransform as "uppercase" | "none",
              textShadow: outline,
              WebkitTextStroke: `0.4px ${cs.color_outline}`,
              maxWidth: "92%",
              wordBreak: "break-word",
            }}
          >
            {previewChunk}
          </div>
        </div>
      </div>
    </div>
  );
}
