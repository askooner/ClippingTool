import Link from "next/link";

/** Inbox / Sources switcher shared by both Feeds pages. */
export function FeedsTabs({
  active,
  inboxCount,
  sourceCount,
}: {
  active: "inbox" | "sources";
  inboxCount: number;
  sourceCount: number;
}) {
  const tabs = [
    { key: "inbox", href: "/feeds", label: "Inbox", count: inboxCount },
    { key: "sources", href: "/feeds/sources", label: "Sources", count: sourceCount },
  ] as const;
  return (
    <nav aria-label="Feeds" className="mb-8 flex gap-6 border-b border-ce-rule">
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={active === t.key ? "page" : undefined}
          className={`-mb-px border-b-2 pb-2.5 text-sm font-medium transition ${
            active === t.key
              ? "border-ce-ink text-ce-ink"
              : "border-transparent text-ce-ink-2 hover:text-ce-ink"
          }`}
        >
          {t.label}
          <span className="ml-1.5 font-mono text-[12px] tabular-nums text-ce-ink-3">{t.count}</span>
        </Link>
      ))}
    </nav>
  );
}
