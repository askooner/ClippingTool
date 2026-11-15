"use server";

import { revalidatePath } from "next/cache";

import { callModal, retryAnalyze } from "@/app/actions/projects";
import { env } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type IncomingEpisode = {
  id: string;
  feed_id: string;
  source_video_id: string;
  source_url: string;
  title: string | null;
  description: string | null;
  thumbnail_url: string | null;
  duration_secs: number | null;
  published_at: string | null;
  status: "new" | "analyzing" | "analyzed" | "skipped";
  project_id: string | null;
  discovered_at: string;
  acted_at: string | null;
};

export type IncomingWithFeed = IncomingEpisode & {
  feed_title: string | null;
};

export async function listIncomingEpisodes(opts?: {
  status?: ("new" | "analyzing" | "analyzed" | "skipped")[];
  limit?: number;
}): Promise<IncomingWithFeed[]> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return [];

  const statuses = opts?.status ?? ["new", "analyzing"];
  const limit = opts?.limit ?? 50;

  const { data, error } = await supabase
    .from("incoming_episodes")
    .select(
      `id, feed_id, source_video_id, source_url, title, description,
       thumbnail_url, duration_secs, published_at, status, project_id,
       discovered_at, acted_at,
       watched_feeds!inner(title)`,
    )
    .eq("user_id", user.id)
    .in("status", statuses)
    .order("discovered_at", { ascending: false })
    .limit(limit);
  if (error) {
    console.error("[incoming] list failed:", error);
    return [];
  }
  type Row = Omit<IncomingEpisode, never> & {
    watched_feeds?: { title?: string | null } | null;
  };
  return ((data ?? []) as Row[]).map((row) => ({
    ...row,
    feed_title: row.watched_feeds?.title ?? null,
  }));
}

/**
 * User clicked Analyze on an incoming episode. Creates a project
 * seeded with the episode's metadata (title / thumbnail) so the
 * project page looks real from the first second, then kicks the
 * normal Modal analyze pipeline.
 */
export async function analyzeIncoming(
  episodeId: string,
): Promise<{ ok: boolean; projectId?: string; error?: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated." };

  const admin = createAdminClient();
  const { data: episode } = await admin
    .from("incoming_episodes")
    .select("*")
    .eq("id", episodeId)
    .eq("user_id", user.id)
    .single();
  if (!episode) return { ok: false, error: "Episode not found." };
  if (episode.status === "analyzing" || episode.status === "analyzed") {
    return {
      ok: true,
      projectId: episode.project_id ?? undefined,
    };
  }

  const { data: project, error: projectErr } = await admin
    .from("projects")
    .insert({
      user_id: user.id,
      title: episode.title ?? "Untitled episode",
      source_kind: "youtube_url",
      source_ref: episode.source_url,
      thumbnail_url: episode.thumbnail_url,
      status: "pending",
    })
    .select("id")
    .single();
  if (projectErr || !project) {
    return {
      ok: false,
      error: projectErr?.message ?? "Failed to create project.",
    };
  }

  await admin
    .from("incoming_episodes")
    .update({
      status: "analyzing",
      project_id: project.id,
      acted_at: new Date().toISOString(),
    })
    .eq("id", episode.id);

  // Kick the Modal analyze pipeline. Mirror the same retryAnalyze
  // used elsewhere so behavior is consistent.
  const res = await retryAnalyze(project.id, { force: true });
  if (!res.ok) {
    return { ok: false, projectId: project.id, error: res.error };
  }

  revalidatePath("/incoming");
  revalidatePath("/dashboard");
  return { ok: true, projectId: project.id };
}

export async function skipIncoming(
  episodeId: string,
): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated." };

  const admin = createAdminClient();
  const { error } = await admin
    .from("incoming_episodes")
    .update({ status: "skipped", acted_at: new Date().toISOString() })
    .eq("id", episodeId)
    .eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/incoming");
  return { ok: true };
}

export async function pollNow(): Promise<{
  ok: boolean;
  error?: string;
  callId?: string;
}> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated." };

  const result = await callModal(env.modal.pollUrl, {}, "poll");
  return {
    ok: result.ok,
    callId: result.callId,
    error: result.error,
  };
}

export async function countNewIncoming(): Promise<number> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return 0;
  const { count } = await supabase
    .from("incoming_episodes")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .eq("status", "new");
  return count ?? 0;
}
