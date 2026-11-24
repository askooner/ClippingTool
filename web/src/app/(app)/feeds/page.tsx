import { listIncomingEpisodes } from "@/app/actions/incoming";
import { listWatchedFeeds } from "@/app/actions/watchlist";
import { Page } from "@/components/app-shell";
import { FeedsTabs } from "@/components/feeds-tabs";
import { IncomingBoard } from "@/components/incoming-board";

/**
 * Inbox: new episodes from watched channels, grouped by channel, each
 * one click to Analyze or Skip. Skipping costs nothing.
 */
export default async function FeedsInboxPage() {
  const [episodes, feeds] = await Promise.all([
    listIncomingEpisodes({ status: ["new", "analyzing"], limit: 200 }),
    listWatchedFeeds(),
  ]);
  const newCount = episodes.filter((e) => e.status === "new").length;

  return (
    <Page
      title="Feeds"
      subtitle="New episodes from the channels you watch. Analyze the good ones, skip the rest. Skipping is free."
    >
      <FeedsTabs active="inbox" inboxCount={newCount} sourceCount={feeds.length} />
      <IncomingBoard initial={episodes} hasSources={feeds.length > 0} />
    </Page>
  );
}
