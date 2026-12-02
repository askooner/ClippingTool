import { PencilMark } from "./pencil-mark";

/**
 * Footage at its true aspect ratio. Colour lives here and nowhere
 * else. `state` only changes how the frame looks; selection logic
 * stays with the caller.
 */
export function Frame({
  ratio,
  state = "default",
  duration,
  className = "",
  children,
}: {
  ratio: string;
  state?: "default" | "kept" | "skipped" | "failed";
  duration?: string;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={`relative ${className}`}>
      <div
        style={{ aspectRatio: ratio }}
        className={`relative overflow-hidden rounded-[3px] bg-ce-surface-2 transition-[filter,opacity] duration-[160ms] ease-out ${
          state === "kept" ? "outline outline-2 outline-offset-[3px] outline-ce-ink" : ""
        } ${state === "skipped" ? "opacity-40 grayscale hover:opacity-80 hover:grayscale-0" : ""}`}
      >
        {children}
        <span aria-hidden className="pointer-events-none absolute inset-0 rounded-[3px] ring-1 ring-inset ring-ce-rule" />
        {state === "failed" ? <span aria-hidden className="ce-hatch absolute inset-0" /> : null}
        {state === "skipped" ? (
          <PencilMark kind="strike" className="absolute inset-0 h-full w-full text-ce-ink" />
        ) : null}
        {duration ? (
          <span className="absolute bottom-1.5 left-1.5 rounded-[2px] bg-black/70 px-1.5 py-0.5 font-mono text-[11px] text-ce-ink">
            {duration}
          </span>
        ) : null}
      </div>
      {state === "kept" ? (
        <PencilMark className="absolute -inset-3 h-[calc(100%+24px)] w-[calc(100%+24px)] text-ce-ink" />
      ) : null}
    </div>
  );
}
