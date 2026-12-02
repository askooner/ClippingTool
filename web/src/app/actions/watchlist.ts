"use server";

import { revalidatePath } from "next/cache";

import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type WatchedFeed = {
  id: string;
  kind: string;
  source_ref: string;
  title: string | null;
  thumbnail_url: string | null;
  active: boolean;
  added_at: string;
  last_polled_at: string | null;
};

export type AddFeedResult =
  | { ok: true; feed: WatchedFeed }
  | { ok: false; error: string };

export type MutateResult = { ok: boolean; error?: string };

/**
 * Add a YouTube channel to this user's watchlist. Accepts the three
 * URL shapes a human would plausibly paste:
 *   - https://www.youtube.com/@AcquiredFM
 *   - https://www.youtube.com/channel/UCxxxxxxxxxxxxxxxxxxxxxx
 *   - https://www.youtube.com/@AcquiredFM/videos  (extra path tails OK)
 *
 * Server-side resolution of @handle → channel ID requires either the
 * YouTube Data API (needs a key) or scraping the channel page. For
 * the MVP we store whichever identifier the user pasted — a channel
 * ID goes straight in, a handle is kept as-is and the poller (slice
 * 2) resolves it at first poll time. Title is best-effort: we prefer
 * the one the user typed, else leave it null and let the poller
 * backfill from the first episode's metadata.
 */
export async function addWatchedFeed(input: {
  url: string;
  title?: string;
}): Promise<AddFeedResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated." };

  const parsed = parseYouTubeChannel(input.url);
  if (!parsed) {
    return {
      ok: false,
      error:
        "That doesn't look like a YouTube channel URL. Paste a URL like " +
        "https://www.youtube.com/@AcquiredFM or " +
        "https://www.youtube.com/channel/UCxxxxxxxxxxxxxxxxxxxxxx.",
    };
  }

  const title = (input.title ?? "").trim().slice(0, 200) || null;

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("watched_feeds")
    .insert({
      user_id: user.id,
      kind: parsed.kind,
      source_ref: parsed.ref,
      title,
      thumbnail_url: null,
      active: true,
    })
    .select("id, kind, source_ref, title, thumbnail_url, active, added_at, last_polled_at")
    .single();
  if (error) {
    // Unique-violation on (user_id, kind, source_ref) is friendly:
    // the user is adding a feed they already have.
    if (error.code === "23505") {
      return { ok: false, error: "That feed is already in your watchlist." };
    }
    return { ok: false, error: error.message };
  }

  revalidatePath("/feeds/sources");
  return { ok: true, feed: data as WatchedFeed };
}

export async function removeWatchedFeed(
  feedId: string,
): Promise<MutateResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated." };

  const admin = createAdminClient();
  const { error } = await admin
    .from("watched_feeds")
    .delete()
    .eq("id", feedId)
    .eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/feeds/sources");
  return { ok: true };
}

export async function setWatchedFeedActive(
  feedId: string,
  active: boolean,
): Promise<MutateResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated." };

  const admin = createAdminClient();
  const { error } = await admin
    .from("watched_feeds")
    .update({ active })
    .eq("id", feedId)
    .eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/feeds/sources");
  return { ok: true };
}

export async function listWatchedFeeds(): Promise<WatchedFeed[]> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return [];

  const { data, error } = await supabase
    .from("watched_feeds")
    .select(
      "id, kind, source_ref, title, thumbnail_url, active, added_at, last_polled_at",
    )
    .eq("user_id", user.id)
    .order("added_at", { ascending: false });
  if (error) return [];
  return (data ?? []) as WatchedFeed[];
}

type ParsedFeed =
  | { kind: "youtube_channel"; ref: string }
  | { kind: "youtube_handle"; ref: string };

function parseYouTubeChannel(input: string): ParsedFeed | null {
  const raw = input.trim();
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    // Bare handle like @AcquiredFM also works.
    if (/^@[A-Za-z0-9._-]{3,50}$/.test(raw)) {
      return { kind: "youtube_handle", ref: raw };
    }
    return null;
  }
  if (!/youtube\.com$|^youtu\.be$/.test(url.hostname.replace(/^www\./, ""))) {
    return null;
  }
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length === 0) return null;
  // /channel/UCxxxxxxxxxxxxxxxxxxxxxx
  if (parts[0] === "channel" && parts[1]) {
    const id = parts[1];
    if (/^UC[A-Za-z0-9_-]{22}$/.test(id)) {
      return { kind: "youtube_channel", ref: id };
    }
    return null;
  }
  // /@handle(/videos|/about|/streams|…)
  if (parts[0].startsWith("@")) {
    const handle = parts[0];
    if (/^@[A-Za-z0-9._-]{3,50}$/.test(handle)) {
      return { kind: "youtube_handle", ref: handle };
    }
    return null;
  }
  // /user/legacyName — treat as handle so the poller resolves it later.
  if (parts[0] === "user" && parts[1]) {
    return { kind: "youtube_handle", ref: "@" + parts[1] };
  }
  return null;
}
