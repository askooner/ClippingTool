"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { env } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type CreateProjectInput =
  | {
      kind: "youtube_url";
      url: string;
      title?: string;
      speakers?: string;
    }
  | {
      kind: "upload";
      projectId: string; // generated client-side, used in storage path
      title?: string;
      sourceExt: string; // e.g. 'mp4', 'mov', 'mp3'
      speakers?: string;
    };

export type CreateProjectResult =
  | { ok: true; projectId: string }
  | { ok: false; error: string };

export async function createProject(
  input: CreateProjectInput,
): Promise<CreateProjectResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated." };

  const speakersJsonb = input.speakers
    ? { raw: input.speakers.trim() }
    : null;

  let projectId: string;

  if (input.kind === "youtube_url") {
    const url = input.url.trim();
    if (!isLikelyUrl(url)) {
      return { ok: false, error: "That doesn't look like a valid URL." };
    }
    const { data, error } = await supabase
      .from("projects")
      .insert({
        user_id: user.id,
        title: input.title || null,
        source_kind: "youtube_url",
        source_ref: url,
        speakers: speakersJsonb,
        status: "pending",
      })
      .select("id")
      .single();
    if (error) return { ok: false, error: error.message };
    projectId = data.id;
  } else {
    // upload kind: the file is already uploaded client-side to
    //   uploads/{user_id}/{projectId}/source.{ext}
    const sourcePath = `${user.id}/${input.projectId}/source.${input.sourceExt}`;
    const { error } = await supabase.from("projects").insert({
      id: input.projectId,
      user_id: user.id,
      title: input.title || null,
      source_kind: "upload",
      source_ref: sourcePath,
      speakers: speakersJsonb,
      status: "pending",
    });
    if (error) return { ok: false, error: error.message };
    projectId = input.projectId;
  }

  // Project row is created. The /project/[id] page renders an
  // <AutoTrigger> client component that fires the Modal trigger on
  // mount via the retryAnalyze server action. This is more reliable
  // than `after()` in Next.js 16 dev mode and gives the user a clear
  // visual on what's happening.

  revalidatePath("/dashboard");
  return { ok: true, projectId };
}

/**
 * Fire the Modal trigger for a project. Idempotent — if the project
 * already has a modal_job_id, this is a no-op unless `force` is true.
 *
 * Called automatically on first render of /project/[id] (via the
 * AutoTrigger client component) and manually via the "Retry / kick
 * the worker" button.
 */
export async function retryAnalyze(
  projectId: string,
  options: { force?: boolean } = {},
): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated." };

  const { data: project } = await supabase
    .from("projects")
    .select("user_id, status, modal_job_id")
    .eq("id", projectId)
    .single();
  if (!project || project.user_id !== user.id) {
    return { ok: false, error: "Not your project." };
  }

  // Skip if a Modal job is already in flight, unless retry is forced.
  if (project.modal_job_id && !options.force) {
    return { ok: true };
  }

  const result = await triggerAnalyze(projectId);
  if (result.callId) {
    const admin = createAdminClient();
    await admin
      .from("projects")
      .update({ modal_job_id: result.callId, updated_at: new Date().toISOString() })
      .eq("id", projectId);
  }
  revalidatePath(`/project/${projectId}`);
  return { ok: result.ok, error: result.error };
}

async function triggerAnalyze(
  projectId: string,
): Promise<{ ok: boolean; callId?: string; error?: string }> {
  const url = env.modal.analyzeUrl;
  const token = env.modal.workerToken;
  if (!url || !token) {
    const msg =
      "MODAL_ANALYZE_URL or CLIP_ENGINE_WORKER_TOKEN not set in web/.env.local.";
    console.warn(`[triggerAnalyze] ${msg}`);
    return { ok: false, error: msg };
  }
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ project_id: projectId, token }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) {
      const body = await res.text();
      const msg = `Modal returned ${res.status}: ${body.slice(0, 300)}`;
      console.error(`[triggerAnalyze] ${msg}`);
      return { ok: false, error: msg };
    }
    const data = (await res.json()) as { call_id?: string };
    console.log(`[triggerAnalyze] spawned Modal call ${data.call_id} for ${projectId}`);
    return { ok: true, callId: data.call_id };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`[triggerAnalyze] fetch failed: ${msg}`);
    return { ok: false, error: msg };
  }
}

/**
 * DEV-ONLY: simulate what the Modal `analyze_project` worker will do.
 * Writes a handful of fake clip candidates and flips status to
 * 'awaiting_selection' so we can build/test the picker UI without
 * the real worker.
 */
export async function devSimulateAnalyze(projectId: string): Promise<void> {
  if (process.env.NODE_ENV === "production") {
    throw new Error("devSimulateAnalyze is disabled in production.");
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Not authenticated.");

  const { data: project, error: projErr } = await supabase
    .from("projects")
    .select("id, user_id, status")
    .eq("id", projectId)
    .single();
  if (projErr || !project) throw new Error(projErr?.message ?? "Project not found.");
  if (project.user_id !== user.id) throw new Error("Not your project.");

  const admin = createAdminClient();

  // Update status -> analyzing (briefly) then write clips
  await admin
    .from("projects")
    .update({ status: "analyzing", updated_at: new Date().toISOString() })
    .eq("id", projectId);

  const fakeClips = makeFakeClips(projectId, user.id);

  const { error: insertErr } = await admin.from("clips").insert(fakeClips);
  if (insertErr) throw new Error(insertErr.message);

  await admin
    .from("projects")
    .update({
      status: "awaiting_selection",
      duration_secs: 3600,
      updated_at: new Date().toISOString(),
    })
    .eq("id", projectId);

  revalidatePath(`/project/${projectId}`);
}

function makeFakeClips(projectId: string, userId: string) {
  const samples: Array<{
    title: string;
    speaker: string;
    start: number;
    end: number;
    pull: string;
    excerpt: string;
  }> = [
    {
      title: "Why less is more is harder than it sounds",
      speaker: "Rick Rubin",
      start: 20,
      end: 101,
      pull: "When one person plays it and you can hear their fingers on the strings, it's got more personality.",
      excerpt:
        "Rick explains why stripping things back takes more work than piling them on, and why the singular essence is what creates personality.",
    },
    {
      title: "The $6B buyback nobody saw coming",
      speaker: "Adam Foroughi",
      start: 312,
      end: 580,
      pull: "We had the cash, the stock was cheap, the math was obvious. So we did it.",
      excerpt:
        "Adam walks through the decision to authorise the largest buyback in the company's history and why timing the market wasn't the point.",
    },
    {
      title: "Cutting 40% of the team in one quarter",
      speaker: "Adam Foroughi",
      start: 921,
      end: 1180,
      pull: "If you can do it with half the people, you have to do it with half the people. Anything else is theft.",
      excerpt:
        "Why a 40% reduction wasn't a crisis move — it was a clarity move. The framework Adam uses to decide who stays.",
    },
    {
      title: "The China deal that changed everything",
      speaker: "Adam Foroughi",
      start: 1450,
      end: 1900,
      pull: "We weren't trying to win in China. We were trying to learn what winning looks like.",
      excerpt:
        "Adam on the partnership most people misread as an exit, and why the lessons mattered more than the revenue.",
    },
    {
      title: "How to know you're hiring the wrong person",
      speaker: "Rick Rubin",
      start: 2200,
      end: 2380,
      pull: "If they're trying to impress you in the room, they'll try to impress everyone else for the rest of their time here.",
      excerpt:
        "Rick's framework for distinguishing performers from contributors in the first ten minutes of a conversation.",
    },
  ];

  return samples.map((s, i) => ({
    project_id: projectId,
    user_id: userId,
    candidate_index: i + 1,
    title: s.title,
    start_seconds: s.start,
    end_seconds: s.end,
    speaker_label: s.speaker,
    transcript_excerpt: s.excerpt,
    pull_quote: s.pull,
    caption_x: `${s.pull}\n\nNew episode out now.`,
    caption_instagram: `${s.pull}\n\n.\n.\n.\n#podcast #founders`,
    caption_youtube: `${s.title} — full episode linked in description.`,
    caption_linkedin: `${s.excerpt}\n\nFull conversation in the comments.`,
    aspect_ratio: "9:16",
  }));
}

export async function toggleClipSelected(
  clipId: string,
  selected: boolean,
): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("clips")
    .update({ selected })
    .eq("id", clipId);
  if (error) throw new Error(error.message);
}

export async function deleteProject(projectId: string): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase.from("projects").delete().eq("id", projectId);
  if (error) throw new Error(error.message);
  revalidatePath("/dashboard");
  redirect("/dashboard");
}

function isLikelyUrl(s: string): boolean {
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}
