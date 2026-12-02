import { countNewIncoming } from "@/app/actions/incoming";
import { listWatchedFeeds } from "@/app/actions/watchlist";
import { Page } from "@/components/app-shell";
import { FeedsTabs } from "@/components/feeds-tabs";
import { PollNowButton } from "@/components/poll-now-button";
import { WatchlistManager } from "@/components/watchlist-manager";

/** Sources: the channels we check for new episodes every 4 hours. */
export default async function FeedsSourcesPage() {
  const [feeds, newCount] = await Promise.all([listWatchedFeeds(), countNewIncoming()]);
  const active = feeds.filter((f) => f.active).length;
  return (
    <Page
      title="Feeds"
      subtitle="New episodes from the channels you watch. Analyze the good ones, skip the rest. Skipping is free."
    >
      <FeedsTabs active="sources" inboxCount={newCount} sourceCount={feeds.length} />
      <div className="mx-auto max-w-3xl">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <p className="text-[13px] text-ce-ink-2">
            {active} channel{active === 1 ? "" : "s"} checked every 4 hours
            {feeds.length - active ? ` · ${feeds.length - active} paused` : ""}
          </p>
          <PollNowButton />
        </div>
        <WatchlistManager initialFeeds={feeds} />
      </div>
    </Page>
  );
}
