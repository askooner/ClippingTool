"use client";

import Link from "next/link";

import { PencilMark } from "@/components/mono/pencil-mark";
import { usePathname } from "next/navigation";

type NavItem = {
  href: string;
  label: string;
  icon: React.ReactNode;
  count?: number;
  match?: (path: string) => boolean;
};

const I = {
  home: (
    <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />
  ),
  library: (
    <>
      <rect x="3" y="4" width="7" height="7" rx="1.5" />
      <rect x="14" y="4" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </>
  ),
  clips: (
    <>
      <rect x="6" y="2.5" width="12" height="19" rx="2.5" />
      <path d="m10.5 9.5 4 2.5-4 2.5z" />
    </>
  ),
  feeds: (
    <>
      <path d="M4 11a9 9 0 0 1 9 9" />
      <path d="M4 4a16 16 0 0 1 16 16" />
      <circle cx="5" cy="19" r="1.5" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </>
  ),
};

function Icon({ children }: { children: React.ReactNode }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      className="h-[18px] w-[18px] flex-shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

export function AppShell({
  email,
  newFeedCount,
  activeJobs,
  children,
}: {
  email: string;
  newFeedCount: number;
  activeJobs: number;
  children: React.ReactNode;
}) {
  const pathname = usePathname() ?? "";
  const items: NavItem[] = [
    { href: "/home", label: "Home", icon: <Icon>{I.home}</Icon> },
    {
      href: "/library",
      label: "Library",
      icon: <Icon>{I.library}</Icon>,
      match: (p) => p.startsWith("/library") || p.startsWith("/project"),
    },
    { href: "/clips", label: "Clips", icon: <Icon>{I.clips}</Icon> },
    {
      href: "/feeds",
      label: "Feeds",
      icon: <Icon>{I.feeds}</Icon>,
      count: newFeedCount,
    },
  ];
  const settings: NavItem = {
    href: "/settings",
    label: "Settings",
    icon: <Icon>{I.settings}</Icon>,
  };
  const isActive = (it: NavItem) =>
    it.match ? it.match(pathname) : pathname === it.href || pathname.startsWith(`${it.href}/`);

  return (
    <div className="flex min-h-screen flex-col bg-ce-bg text-ce-ink lg:flex-row">
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-screen w-[232px] flex-shrink-0 flex-col border-r border-ce-rule bg-ce-surface px-3 py-5 lg:flex">
        <Link href="/home" className="px-2.5 pb-6">
          <Wordmark />
        </Link>
        <Link
          href="/home#new"
          className="mb-5 inline-flex h-9 items-center justify-center gap-2 rounded-md border border-ce-rule-strong text-sm font-medium text-ce-ink transition-colors duration-[120ms] hover:bg-ce-surface-2"
        >
          <span aria-hidden className="text-base leading-none">+</span> New clips
        </Link>
        <nav aria-label="Main" className="flex flex-col gap-0.5">
          {items.map((it) => (
            <SideLink key={it.href} item={it} active={isActive(it)} />
          ))}
        </nav>
        <div className="flex-1" />
        {activeJobs > 0 ? (
          <Link
            href="/home"
            className="mb-3 flex items-center gap-2 rounded-md border border-ce-rule px-3 py-2 text-xs text-ce-ink transition-colors duration-[120ms] hover:border-ce-rule-strong"
          >
            <span className="relative flex h-3 w-3 items-center justify-center">
              <span aria-hidden className="ce-spin relative -top-px inline-block text-[11px] leading-none">◐</span>
            </span>
            {activeJobs} job{activeJobs === 1 ? "" : "s"} running
          </Link>
        ) : null}
        <SideLink item={settings} active={isActive(settings)} />
        <div className="mt-2 truncate px-3 text-[11px] text-ce-ink-3" title={email}>
          {email}
        </div>
      </aside>

      {/* Mobile / tablet top bar */}
      <header className="sticky top-0 z-30 border-b border-ce-rule bg-ce-surface lg:hidden">
        <div className="flex items-center justify-between px-4 py-3">
          <Link href="/home">
            <Wordmark />
          </Link>
          <Link
            href="/home#new"
            className="inline-flex h-9 items-center rounded-md border border-ce-rule-strong px-3 text-sm font-medium text-ce-ink"
          >
            + New
          </Link>
        </div>
        <nav aria-label="Main" className="flex gap-1 overflow-x-auto px-3 pb-2">
          {[...items, settings].map((it) => {
            const active = isActive(it);
            return (
              <Link
                key={it.href}
                href={it.href}
                aria-current={active ? "page" : undefined}
                className={`flex flex-shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-sm ${
                  active ? "bg-ce-surface-2 text-ce-ink" : "text-ce-ink-2"
                }`}
              >
                {it.label}
                {it.count ? (
                  <span className="font-mono text-[11px] tabular-nums text-ce-ink-2">
                    {it.count}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </nav>
      </header>

      <main className="min-w-0 flex-1">{children}</main>
    </div>
  );
}

function SideLink({ item, active }: { item: NavItem; active: boolean }) {
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={`relative flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors duration-[120ms] ease-out ${
        active
          ? "bg-ce-surface-2 font-medium text-ce-ink before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:bg-ce-ink"
          : "text-ce-ink-2 hover:bg-ce-surface-2 hover:text-ce-ink"
      }`}
    >
      <span className={active ? "text-ce-ink" : ""}>{item.icon}</span>
      <span className="flex-1">{item.label}</span>
      {item.count ? (
        <span className="font-mono text-[11px] tabular-nums text-ce-ink-2">
          {item.count > 99 ? "99+" : item.count}
        </span>
      ) : null}
    </Link>
  );
}

/** "Clip Engine" with a pencil circle around the C. */
function Wordmark() {
  return (
    <span className="ce-display flex items-center text-[18px] font-semibold text-ce-ink">
      <span className="relative mr-1 inline-block">
        C
        <PencilMark className="absolute -left-1.5 -top-1.5 h-[calc(100%+12px)] w-[calc(100%+12px)]" />
      </span>
      lip Engine
    </span>
  );
}

/** Standard page frame inside the shell: one width, one rhythm. */
export function Page({
  title,
  subtitle,
  actions,
  eyebrow,
  width = "wide",
  register = "quiet",
  children,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  eyebrow?: React.ReactNode;
  width?: "wide" | "narrow";
  /** DESIGN.md register for this route: density and title scale. */
  register?: "quiet" | "working" | "loud";
  children: React.ReactNode;
}) {
  return (
    // One container for every page, so titles start at the same x on
    // every route. "narrow" only limits the content width below the header.
    <div data-register={register} className="ce-container pb-24 pt-8 sm:pt-10">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4 border-b border-ce-rule pb-6">
        <div className="min-w-0">
          {eyebrow ? <div className="ce-meta mb-2 text-ce-ink-3">{eyebrow}</div> : null}
          <h1 className="ce-title text-balance">
            {title}
          </h1>
          {subtitle ? <p className="mt-2 text-[14px] text-ce-ink-2">{subtitle}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {width === "narrow" ? <div className="max-w-3xl">{children}</div> : children}
    </div>
  );
}
