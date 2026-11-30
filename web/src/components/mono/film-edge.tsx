/** Sprocket strip for the top of a contact sheet. Decorative; once per screen. */
export function FilmEdge({ start = 1 }: { start?: number }) {
  return (
    <div aria-hidden="true" className="flex h-6 items-center gap-[10px] overflow-hidden whitespace-nowrap">
      {Array.from({ length: 48 }, (_, i) => (
        <span key={i} className="flex items-center gap-[10px]">
          <span className="h-1 w-1.5 flex-shrink-0 rounded-[1px] bg-ce-rule-strong" />
          {i % 6 === 0 ? (
            <span className="font-mono text-[10px] text-ce-ink-4">{String(start + i / 6).padStart(2, "0")}</span>
          ) : null}
        </span>
      ))}
    </div>
  );
}
