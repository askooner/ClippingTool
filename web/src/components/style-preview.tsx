"use client";

import type { CaptionStyle, RenderStyle } from "@/components/style-panel";

/**
 * A CSS-only mock of what the burned caption will look like on the
 * final clip. Not pixel-perfect vs libass (kerning, sub-pixel outline,
 * ffmpeg scaling all differ), but close enough to pick a font/size/
 * color/position without kicking a real render.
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

// Worker uses size_px @ 1080-tall reference. The preview frame is a
// container-query context, so cqh (% of frame height) maps 1:1 to
// what libass will burn: (size_px / 1920) * 100 for portrait,
// (size_px / 1080) * 100 for landscape.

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
  // Preview only shows one chunk at a time — pick a punchy mid-chunk.
  const previewChunk = chunks[Math.min(1, chunks.length - 1)] ?? SAMPLE;

  const fontWeight =
    cs.font === "anton" || cs.font === "sans-bold" ? 700 : 500;
  const isAnton = cs.font === "anton";
  const letterSpacing = isAnton ? "0.03em" : "0";
  const textTransform = isAnton ? "uppercase" : "none";

  // Outline via layered text-shadow (approximates libass BorderStyle=1).
  const o = cs.color_outline;
  const outline = [
    `-2px -2px 0 ${o}`,
    `2px -2px 0 ${o}`,
    `-2px 2px 0 ${o}`,
    `2px 2px 0 ${o}`,
    `0 -2px 0 ${o}`,
    `0 2px 0 ${o}`,
    `-2px 0 0 ${o}`,
    `2px 0 0 ${o}`,
    `0 3px 6px rgba(0,0,0,0.55)`,
  ].join(", ");

  const positionClass =
    cs.position === "top"
      ? "items-start pt-[8%]"
      : cs.position === "middle"
        ? "items-center"
        : "items-end pb-[10%]";

  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-5">
      <div className="mb-4 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-zinc-300">Live preview</h3>
        <span className="text-xs text-zinc-500">
          Updates as you tweak — no render needed
        </span>
      </div>

      <div className="flex justify-center">
        <div
          className="relative overflow-hidden rounded-md shadow-lg"
          style={{
            aspectRatio: `${ratio}`,
            width: "100%",
            // Cap BOTH axes; maxWidth is derived from the ratio
            // (max height × ratio) so the browser can never satisfy
            // the caps by squishing the box out of ratio.
            maxHeight: "min(480px, 65vh)",
            maxWidth: `min(100%, calc(min(480px, 65vh) * ${ratio}))`,
            containerType: "size",
            background:
              "linear-gradient(135deg, #1f2937 0%, #0f172a 50%, #111827 100%)",
          }}
        >
          {/* Fake speaker silhouette so the frame doesn't feel empty. */}
          <div
            aria-hidden
            className="absolute left-1/2 top-[42%] h-[45%] w-[38%] -translate-x-1/2 rounded-t-full bg-zinc-800/70"
          />
          <div
            aria-hidden
            className="absolute left-1/2 top-[22%] h-[24%] w-[22%] -translate-x-1/2 rounded-full bg-zinc-700/70"
          />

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
                WebkitTextStroke: `0.5px ${cs.color_outline}`,
                maxWidth: "92%",
                wordBreak: "break-word",
              }}
            >
              {previewChunk}
            </div>
          </div>

          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/40 to-transparent" />
          <div className="pointer-events-none absolute inset-x-0 top-0 h-1/4 bg-gradient-to-b from-black/25 to-transparent" />
        </div>
      </div>

      <p className="mt-3 text-center text-[11px] text-zinc-500">
        {style.aspect_ratio} · {cs.font} · {cs.size_px}px · {cs.words_per_chunk}{" "}
        word{cs.words_per_chunk === 1 ? "" : "s"} at a time
      </p>
    </div>
  );
}
