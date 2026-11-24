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
    <nav aria-label="Feeds" className="mb-8 flex gap-6 border-b border-zinc-800">
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={active === t.key ? "page" : undefined}
          className={`-mb-px border-b-2 pb-2.5 text-sm font-medium transition ${
            active === t.key
              ? "border-indigo-400 text-white"
              : "border-transparent text-zinc-500 hover:text-zinc-200"
          }`}
        >
          {t.label}
          <span className="ml-1.5 text-zinc-500">{t.count}</span>
        </Link>
      ))}
    </nav>
  );
}
