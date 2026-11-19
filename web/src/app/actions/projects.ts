"use server";

import { revalidatePath } from "next/cache";

import {
  CLIP_LENGTH_PREFS,
  MAX_CLIP_SECONDS,
  type ClipLengthPref,
} from "@/lib/clip-limits";
import { env } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type CreateProjectInput =
  | {
      kind: "youtube_url";
      url: string;
      title?: string;
      speakers?: string;
      clipLength?: ClipLengthPref;
    }
  | {
      kind: "upload";
      projectId: string;
      title?: string;
      sourceName?: string; // original filename before we normalized to source.ext
      sourceExt: string;
      speakers?: string;
      thumbnailDataUrl?: string; // client-extracted poster frame, data URL
      clipLength?: ClipLengthPref;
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
  const clipLengthPref = normalizeClipLengthPref(input.clipLength);

  let projectId: string;

  if (input.kind === "youtube_url") {
    const url = input.url.trim();
    if (!isLikelyUrl(url)) {
      return { ok: false, error: "That doesn't look like a valid URL." };
    }

    // Free YouTube-friendly title + thumbnail — no auth. If the URL
    // isn't YouTube (or oEmbed fails), we fall back to whatever the
    // user typed. Never blocks the create; a 500ms timeout keeps the
    // form snappy if oEmbed is slow.
    const meta = await fetchOembedMeta(url);

    const { data, error } = await supabase
      .from("projects")
      .insert({
        user_id: user.id,
        title: input.title || meta.title || null,
        source_kind: "youtube_url",
        source_ref: url,
        thumbnail_url: meta.thumbnail || null,
        speakers: speakersJsonb,
        clip_length_pref: clipLengthPref,
        status: "pending",
      })
      .select("id")
      .single();
    if (error) return { ok: false, error: error.message };
    projectId = data.id;
  } else {
    const sourcePath = `${user.id}/${input.projectId}/source.${input.sourceExt}`;
    // Prefer the user-typed title, then the uploaded file's original
    // name (stripped of extension). Nobody wants "source.mp4" in
    // their dashboard.
    const fallbackTitle = input.sourceName
      ? input.sourceName.replace(/\.[^.]+$/, "")
      : null;
    const { error } = await supabase.from("projects").insert({
      id: input.projectId,
      user_id: user.id,
      title: input.title || fallbackTitle || null,
      source_kind: "upload",
      source_ref: sourcePath,
      thumbnail_url: input.thumbnailDataUrl || null,
      speakers: speakersJsonb,
      clip_length_pref: clipLengthPref,
      status: "pending",
    });
    if (error) return { ok: false, error: error.message };
    projectId = input.projectId;
  }

  revalidatePath("/dashboard");
  return { ok: true, projectId };
}

function normalizeClipLengthPref(v: unknown): ClipLengthPref {
  return CLIP_LENGTH_PREFS.some((p) => p.value === v)
    ? (v as ClipLengthPref)
    : "any";
}

/**
 * Set a project's clip length preference. Soft preference for the
 * clip-selection prompt; takes effect on the next (re-)analyze.
 */
export async function updateClipLengthPref(
  projectId: string,
  pref: ClipLengthPref,
): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated." };
  if (!CLIP_LENGTH_PREFS.some((p) => p.value === pref)) {
    return { ok: false, error: "Unknown length preference." };
  }
  const { error } = await supabase
    .from("projects")
    .update({ clip_length_pref: pref })
    .eq("id", projectId)
    .eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };
  revalidatePath(`/project/${projectId}`);
  return { ok: true };
}

/**
 * Fire the Modal analyze trigger for a project. Idempotent — if the
 * project already has a modal_job_id, this is a no-op unless `force`
 * is true.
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
  if (!project) return { ok: false, error: "Project not found." };

  if (project.modal_job_id && !options.force) {
    return { ok: true };
  }

  const result = await callModal(
    env.modal.analyzeUrl,
    { project_id: projectId },
    "analyze",
  );
  if (result.callId) {
    const admin = createAdminClient();
    await admin
      .from("projects")
      .update({
        modal_job_id: result.callId,
        updated_at: new Date().toISOString(),
      })
      .eq("id", projectId);
  }
  revalidatePath(`/project/${projectId}`);
  return { ok: result.ok, error: result.error };
}

/**
 * Re-analyze a project that already has clips. Deletes every clip
 * that hasn't been rendered yet (keeps rendered + currently-rendering
 * clips so the user doesn't lose work), clears the modal_job_id so
 * retryAnalyze actually fires a new run, and kicks the worker.
 *
 * This is the "I didn't like the first batch of ideas / captions"
 * escape hatch — the user clicks it once and gets a fresh set of
 * candidates from the current prompt + metadata pipeline. Keeps
 * them from having to re-upload or paste the URL again.
 */
export async function reanalyzeProject(
  projectId: string,
): Promise<{ ok: boolean; error?: string; deletedCount?: number }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated." };

  const admin = createAdminClient();

  const { data: project } = await admin
    .from("projects")
    .select("id, user_id, status")
    .eq("id", projectId)
    .single();
  if (!project || project.user_id !== user.id) {
    return { ok: false, error: "Project not found." };
  }
  if (project.status === "analyzing") {
    return { ok: false, error: "Already analyzing." };
  }

  // Delete every clip that is NOT rendered and NOT currently
  // rendering. "pending" / "failed" / null are all safe to drop —
  // they're just AI candidates that haven't produced an MP4.
  const { data: toDelete } = await admin
    .from("clips")
    .select("id")
    .eq("project_id", projectId)
    .not("render_status", "in", "(done,rendering)");
  const deletedCount = toDelete?.length ?? 0;
  if (deletedCount > 0) {
    const ids = toDelete!.map((c) => c.id);
    const { error: delErr } = await admin
      .from("clips")
      .delete()
      .in("id", ids);
    if (delErr) {
      return { ok: false, error: `Failed to clear old clips: ${delErr.message}` };
    }
  }

  // Clear the modal_job_id + reset analyze stage so retryAnalyze
  // actually kicks a fresh run.
  await admin
    .from("projects")
    .update({
      status: "pending",
      modal_job_id: null,
      analyze_stage: null,
      analyze_stage_pct: null,
      analyze_started_at: null,
      error_message: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", projectId);

  const res = await retryAnalyze(projectId, { force: true });
  if (!res.ok) {
    return { ok: false, error: res.error, deletedCount };
  }
  revalidatePath(`/project/${projectId}`);
  return { ok: true, deletedCount };
}

export type RenderStyleInput = {
  aspect_ratio: string;
  caption_style: Record<string, unknown>;
};

/**
 * Kick off render for all selected clips in a project.
 * Sets project.status='rendering', applies the chosen style (aspect
 * ratio + caption_style jsonb) to every selected clip, then spawns
 * render_clip on Modal.
 */
export async function startRender(
  projectId: string,
  style?: RenderStyleInput,
): Promise<{ ok: boolean; count?: number; error?: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated." };

  // Only pick up clips that are selected AND not already rendered.
  // A user coming back to a done project can tick more candidates
  // and hit render — we must not clobber the already-shipped ones.
  const { data: toRender } = await supabase
    .from("clips")
    .select("id, style_locked")
    .eq("project_id", projectId)
    .eq("selected", true)
    .is("boundary_flag", null)
    .in("render_status", ["pending", "failed"]);

  if (!toRender || toRender.length === 0) {
    return {
      ok: false,
      error: "Nothing new to render — everything selected is already done.",
    };
  }

  const admin = createAdminClient();

  await admin
    .from("projects")
    .update({ status: "rendering", updated_at: new Date().toISOString() })
    .eq("id", projectId);

  // Reset status + error_message on ALL clips we're about to fire.
  const allIds = toRender.map((c) => c.id);
  await admin
    .from("clips")
    .update({ render_status: "pending", error_message: null })
    .in("id", allIds);

  // Apply the batch style ONLY to clips that aren't style-locked.
  // Locked clips keep their per-clip override (set earlier via
  // updateClipStyle).
  if (style?.aspect_ratio || style?.caption_style) {
    const unlockedIds = toRender
      .filter((c) => !c.style_locked)
      .map((c) => c.id);
    if (unlockedIds.length > 0) {
      const styleUpdate: Record<string, unknown> = {};
      if (style.aspect_ratio) styleUpdate.aspect_ratio = style.aspect_ratio;
      if (style.caption_style) styleUpdate.caption_style = style.caption_style;
      await admin.from("clips").update(styleUpdate).in("id", unlockedIds);
    }
  }

  const result = await callModal(
    env.modal.renderUrl,
    { project_id: projectId },
    "render",
  );

  if (!result.ok) {
    return { ok: false, error: result.error };
  }

  revalidatePath(`/project/${projectId}`);
  return { ok: true, count: toRender.length };
}

/**
 * Persist a per-clip style override. Sets style_locked=true so the
 * next batch render doesn't clobber it. Passing `unlock: true`
 * clears the lock and lets the batch style take over again.
 */
export async function updateClipStyle(
  clipId: string,
  style: {
    aspect_ratio: string;
    caption_style: Record<string, unknown>;
  },
  options: { unlock?: boolean } = {},
): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated." };

  const admin = createAdminClient();
  const payload: Record<string, unknown> = {
    aspect_ratio: style.aspect_ratio,
    caption_style: style.caption_style,
    style_locked: !options.unlock,
  };
  const { error } = await admin
    .from("clips")
    .update(payload)
    .eq("id", clipId)
    .eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

/**
 * Adjust the start/end seconds of a clip that hasn't been rendered
 * yet. Enforces 5s–MAX_CLIP_SECONDS duration and start < end.
 */
/**
 * Bail out of an in-flight render pass. Sets project.status back to
 * awaiting_selection and rewrites any currently-rendering clips to
 * pending so they don't show as in-flight in the UI.
 *
 * IMPORTANT: renders already picked up by the Modal worker will
 * still finish in the background — we can't stop a Modal function
 * mid-call. The finishing clips will land in the project as "done";
 * the user can delete them or use them if useful. Copy on the
 * confirm dialog is honest about this.
 */
export async function cancelRender(
  projectId: string,
): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated." };

  const { data: project } = await supabase
    .from("projects")
    .select("user_id, status")
    .eq("id", projectId)
    .single();
  if (!project) return { ok: false, error: "Project not found." };
  if (project.user_id !== user.id) return { ok: false, error: "Not yours." };
  if (project.status !== "rendering") {
    return { ok: false, error: "Nothing to cancel." };
  }

  const admin = createAdminClient();
  await admin
    .from("projects")
    .update({ status: "awaiting_selection", updated_at: new Date().toISOString() })
    .eq("id", projectId);
  await admin
    .from("clips")
    .update({ render_status: "pending" })
    .eq("project_id", projectId)
    .eq("render_status", "rendering");

  revalidatePath(`/project/${projectId}`);
  return { ok: true };
}

export async function updateClipRange(
  clipId: string,
  startSeconds: number,
  endSeconds: number,
): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated." };

  if (!Number.isFinite(startSeconds) || !Number.isFinite(endSeconds)) {
    return { ok: false, error: "Invalid range." };
  }
  const s = Math.max(0, Math.round(startSeconds * 10) / 10);
  const e = Math.max(0, Math.round(endSeconds * 10) / 10);
  if (e - s < 5) return { ok: false, error: "Clip must be at least 5s." };
  if (e - s > MAX_CLIP_SECONDS) {
    return { ok: false, error: `Clip cannot exceed ${MAX_CLIP_SECONDS}s.` };
  }

  const { data: clip } = await supabase
    .from("clips")
    .select("id, user_id, render_status")
    .eq("id", clipId)
    .single();
  if (!clip) return { ok: false, error: "Clip not found." };
  if (clip.user_id !== user.id) return { ok: false, error: "Not yours." };
  // Block retrim only while a render is in flight (concurrency
  // hazard). "done" clips can be retrimmed freely — the stored MP4
  // goes stale until the user hits Re-render, which is the whole
  // point of the Preview-edits tab.
  if (clip.render_status === "rendering") {
    return {
      ok: false,
      error: "Clip is rendering — wait for it to finish, then retrim.",
    };
  }

  const admin = createAdminClient();
  const { error } = await admin
    .from("clips")
    // A human retrim is the resolution for a boundary flag.
    .update({ start_seconds: s, end_seconds: e, boundary_flag: null })
    .eq("id", clipId);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function toggleClipSelected(
  clipId: string,
  selected: boolean,
): Promise<void> {
  const supabase = await createClient();
  let q = supabase.from("clips").update({ selected }).eq("id", clipId);
  // Flagged clips (hit the max duration) can't be queued for render
  // until a retrim clears the flag. Deselecting is always allowed.
  if (selected) q = q.is("boundary_flag", null);
  const { error } = await q;
  if (error) throw new Error(error.message);
}

export async function deleteProject(
  projectId: string,
): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated." };

  // Confirm ownership before we touch anything.
  const { data: project } = await supabase
    .from("projects")
    .select("id, user_id")
    .eq("id", projectId)
    .single();
  if (!project) return { ok: false, error: "Project not found." };
  if (project.user_id !== user.id) return { ok: false, error: "Not yours." };

  const admin = createAdminClient();
  const prefix = `${user.id}/${projectId}`;

  // Wipe storage: uploads/ and clips/ folders under this project id.
  // list() returns an array of objects; remove() takes an array of
  // full paths. Best-effort — never fail the DB delete because a
  // storage cleanup failed.
  for (const bucket of ["uploads", "clips"] as const) {
    try {
      const { data: files } = await admin.storage.from(bucket).list(prefix);
      if (files && files.length) {
        const paths = files.map((f) => `${prefix}/${f.name}`);
        await admin.storage.from(bucket).remove(paths);
      }
    } catch {
      /* swallow — storage cleanup is opportunistic */
    }
  }

  // Cascade delete: FK on clips references projects on delete cascade
  // in the schema, so this single row delete wipes the whole graph.
  const { error } = await admin
    .from("projects")
    .delete()
    .eq("id", projectId);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/dashboard");
  return { ok: true };
}

/**
 * Update just the title of a project. Trims + caps at 200 chars.
 */
export async function renameProject(
  projectId: string,
  title: string,
): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated." };

  const clean = title.trim().slice(0, 200);
  if (!clean) return { ok: false, error: "Title can't be empty." };

  const admin = createAdminClient();
  const { error } = await admin
    .from("projects")
    .update({ title: clean, updated_at: new Date().toISOString() })
    .eq("id", projectId)
    .eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/dashboard");
  revalidatePath(`/project/${projectId}`);
  return { ok: true };
}

/**
 * Reset a single clip back to render_status='pending' and kick the
 * worker. Used to retry a failed render without going back through
 * the candidate selection flow.
 */
export async function retryRenderClip(
  clipId: string,
): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated." };

  const { data: clip } = await supabase
    .from("clips")
    .select("id, project_id, user_id, boundary_flag")
    .eq("id", clipId)
    .single();
  if (!clip) return { ok: false, error: "Clip not found." };
  if (clip.user_id !== user.id) return { ok: false, error: "Not yours." };
  if (clip.boundary_flag) {
    return {
      ok: false,
      error: "Clip is flagged (hit the max length). Trim it first.",
    };
  }

  const admin = createAdminClient();
  await admin
    .from("clips")
    .update({
      render_status: "pending",
      error_message: null,
      selected: true,
    })
    .eq("id", clipId);

  await admin
    .from("projects")
    .update({ status: "rendering", updated_at: new Date().toISOString() })
    .eq("id", clip.project_id);

  const result = await callModal(
    env.modal.renderUrl,
    { project_id: clip.project_id },
    "render",
  );
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath(`/project/${clip.project_id}`);
  return { ok: true };
}

/**
 * Mint a signed download URL for a rendered clip.
 * Expires in 1h. Returns null on error / missing path.
 */
export async function getClipDownloadUrl(clipId: string): Promise<string | null> {
  const supabase = await createClient();
  const { data: clip } = await supabase
    .from("clips")
    .select("clip_storage_path")
    .eq("id", clipId)
    .single();
  if (!clip?.clip_storage_path) return null;

  const { data } = await supabase.storage
    .from("clips")
    .createSignedUrl(clip.clip_storage_path, 60 * 60);
  return data?.signedUrl ?? null;
}

/**
 * Sign the source video for scrubbing in the candidate editor.
 * Only for upload projects — YouTube URLs use the iframe embed
 * directly, no signing needed. Returns null if not applicable.
 */
export async function getSourcePreviewUrl(
  projectId: string,
): Promise<{ ok: boolean; url?: string; kind?: string; source_ref?: string; error?: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated." };

  const { data: project } = await supabase
    .from("projects")
    .select("source_kind, source_ref, user_id")
    .eq("id", projectId)
    .single();
  if (!project) return { ok: false, error: "Project not found." };
  if (project.user_id !== user.id) return { ok: false, error: "Not yours." };

  if (project.source_kind === "youtube_url") {
    return {
      ok: true,
      kind: "youtube_url",
      source_ref: project.source_ref,
    };
  }

  const { data: signed } = await supabase.storage
    .from("uploads")
    .createSignedUrl(project.source_ref, 60 * 60);
  if (!signed?.signedUrl) return { ok: false, error: "Could not sign URL." };
  return {
    ok: true,
    kind: "upload",
    source_ref: project.source_ref,
    url: signed.signedUrl,
  };
}

/**
 * Public-share fetch: returns just enough data to render a preview
 * page anyone with the clip UUID can hit. Only served for
 * render_status='done' — nobody wants a broken clip to have a
 * shareable link. Uses admin client on purpose so the public
 * route works without a session.
 */
export async function getPublicClipShare(
  clipId: string,
): Promise<{
  ok: boolean;
  error?: string;
  clip?: {
    id: string;
    title: string;
    start_seconds: number;
    end_seconds: number;
    speaker_label: string | null;
    aspect_ratio: string | null;
    caption_x: string | null;
    videoUrl: string;
    projectTitle: string | null;
  };
}> {
  const admin = createAdminClient();
  const { data: clip } = await admin
    .from("clips")
    .select(
      "id, project_id, title, start_seconds, end_seconds, speaker_label, aspect_ratio, caption_x, render_status, clip_storage_path",
    )
    .eq("id", clipId)
    .single();
  if (!clip || clip.render_status !== "done" || !clip.clip_storage_path) {
    return { ok: false, error: "Clip not ready or not found." };
  }

  const { data: project } = await admin
    .from("projects")
    .select("title")
    .eq("id", clip.project_id)
    .single();

  const { data: signed } = await admin.storage
    .from("clips")
    .createSignedUrl(clip.clip_storage_path, 60 * 60);
  if (!signed?.signedUrl) return { ok: false, error: "Could not sign URL." };

  return {
    ok: true,
    clip: {
      id: clip.id,
      title: clip.title,
      start_seconds: clip.start_seconds,
      end_seconds: clip.end_seconds,
      speaker_label: clip.speaker_label,
      aspect_ratio: clip.aspect_ratio,
      caption_x: clip.caption_x,
      videoUrl: signed.signedUrl,
      projectTitle: project?.title ?? null,
    },
  };
}

/**
 * Batch-mint signed URLs for every rendered clip in a project so the
 * page can embed inline <video> players without a click-per-clip
 * round-trip. Filters silently on missing paths / auth.
 */
export async function getSignedUrlsForProject(
  projectId: string,
): Promise<Record<string, string>> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return {};

  const { data: rows } = await supabase
    .from("clips")
    .select("id, clip_storage_path")
    .eq("project_id", projectId)
    .eq("render_status", "done");

  const out: Record<string, string> = {};
  if (!rows) return out;

  await Promise.all(
    rows.map(async (r) => {
      if (!r.clip_storage_path) return;
      const { data } = await supabase.storage
        .from("clips")
        .createSignedUrl(r.clip_storage_path, 60 * 60);
      if (data?.signedUrl) out[r.id] = data.signedUrl;
    }),
  );
  return out;
}

/**
 * Ask Claude for a fresh caption for a single clip using the raw
 * whisper transcript we already stored. Doesn't re-analyze the whole
 * project — direct Anthropic API call from the server, one clip's
 * worth of context, ~$0.01 per shot.
 */
export async function regenerateClipCaption(
  clipId: string,
): Promise<{ ok: boolean; caption?: string; error?: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated." };

  const apiKey = env.anthropic.apiKey;
  if (!apiKey) {
    return {
      ok: false,
      error: "Server missing ANTHROPIC_API_KEY.",
    };
  }

  // Pull clip + parent project (for speakers hint).
  const { data: clip } = await supabase
    .from("clips")
    .select(
      "id, project_id, user_id, title, speaker_label, pull_quote, transcript_raw, transcript_excerpt",
    )
    .eq("id", clipId)
    .single();
  if (!clip) return { ok: false, error: "Clip not found." };
  if (clip.user_id !== user.id) return { ok: false, error: "Not yours." };

  const raw = (clip.transcript_raw || clip.transcript_excerpt || "").trim();
  if (!raw) {
    return {
      ok: false,
      error:
        "No transcript stored for this clip — re-analyze the project to enable regenerating captions.",
    };
  }

  const { data: project } = await supabase
    .from("projects")
    .select("speakers")
    .eq("id", clip.project_id)
    .single();
  const speakersRaw = (project?.speakers as { raw?: string } | null)?.raw ?? "";

  const system = CAPTION_ONLY_SYSTEM;
  const userMsg = buildCaptionUserMessage({
    title: clip.title ?? "",
    speaker: clip.speaker_label ?? "",
    speakersNote: speakersRaw,
    pullQuote: clip.pull_quote ?? "",
    transcript: raw,
  });

  let captionText = "";
  try {
    const resp = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: "claude-sonnet-4-5",
        max_tokens: 2000,
        system,
        messages: [{ role: "user", content: userMsg }],
      }),
    });
    if (!resp.ok) {
      const txt = (await resp.text()).slice(0, 400);
      return { ok: false, error: `Anthropic ${resp.status}: ${txt}` };
    }
    const body = (await resp.json()) as {
      content?: Array<{ type: string; text?: string }>;
    };
    captionText = (body.content ?? [])
      .filter((b) => b.type === "text")
      .map((b) => b.text ?? "")
      .join("")
      .trim();
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "Regenerate failed.",
    };
  }

  if (!captionText) return { ok: false, error: "Claude returned nothing." };

  const admin = createAdminClient();
  await admin
    .from("clips")
    .update({ caption_x: captionText })
    .eq("id", clipId);

  revalidatePath(`/project/${clip.project_id}`);
  return { ok: true, caption: captionText };
}

const CAPTION_ONLY_SYSTEM = `You are drafting a long-form X (Twitter) post about a single moment from a longer conversation. Your job: write ONE caption in the "BigBrainBizness" voice — crisp, quote-driven, no fluff, no emojis, no hashtags.

Structure:
1. Opening hook: "Speaker name on [angle]:" (ends with a colon)
2. 1-3 sentences of setup, paraphrased from the transcript
3. Quote-and-narrative alternation. Every "double-quoted" phrase must be verbatim from the transcript. Attribute quotes ("He explains:", "She recalls:")
4. Closing takeaway in your own voice (no quotes), 1-2 sentences

Rules:
- Sentence case throughout
- No emojis, no hashtags, no "thread" formatting
- 350-500 words
- Every direct quote is verbatim from the transcript. Never paraphrase inside quotation marks.
- If the transcript is thin, keep the caption shorter — do not invent context.
- Output ONLY the caption text. No preamble, no explanation, no JSON.`;

function buildCaptionUserMessage(input: {
  title: string;
  speaker: string;
  speakersNote: string;
  pullQuote: string;
  transcript: string;
}): string {
  const parts: string[] = [];
  if (input.title) parts.push(`Clip topic hint: ${input.title}`);
  if (input.speaker) parts.push(`Main speaker in this clip: ${input.speaker}`);
  if (input.speakersNote) parts.push(`Speakers context: ${input.speakersNote}`);
  if (input.pullQuote)
    parts.push(`Previous pull-quote candidate: "${input.pullQuote}"`);
  parts.push("");
  parts.push("Transcript of this clip (verbatim, from Whisper):");
  parts.push(input.transcript);
  return parts.join("\n");
}

/**
 * Save a hand-edited caption back to the clip. Only the X caption is
 * user-editable today — the other platforms are wired but not exposed
 * in the UI yet.
 */
export async function updateClipCaption(
  clipId: string,
  captionX: string,
): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated." };

  const { error } = await supabase
    .from("clips")
    .update({ caption_x: captionX })
    .eq("id", clipId);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

/**
 * DEV-ONLY: fake analyze — writes 5 hardcoded candidates so the picker
 * UI can be tested without running the Modal worker.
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

  const admin = createAdminClient();

  await admin
    .from("projects")
    .update({ status: "analyzing", updated_at: new Date().toISOString() })
    .eq("id", projectId);

  const fakeClips = makeFakeClips(projectId, project.user_id);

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

// ─────────────────────────────────────────────────────────────────────
// helpers
// ─────────────────────────────────────────────────────────────────────

export async function callModal(
  url: string | undefined,
  payload: Record<string, unknown>,
  label: string,
): Promise<{ ok: boolean; callId?: string; error?: string }> {
  const token = env.modal.workerToken;
  if (!url || !token) {
    const msg = `Modal ${label} URL or worker token not configured.`;
    console.warn(`[callModal:${label}] ${msg}`);
    return { ok: false, error: msg };
  }
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, token }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) {
      const body = await res.text();
      const msg = `Modal ${label} returned ${res.status}: ${body.slice(0, 300)}`;
      console.error(`[callModal:${label}] ${msg}`);
      return { ok: false, error: msg };
    }
    const data = (await res.json()) as { call_id?: string };
    console.log(`[callModal:${label}] spawned ${data.call_id}`);
    return { ok: true, callId: data.call_id };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`[callModal:${label}] fetch failed: ${msg}`);
    return { ok: false, error: msg };
  }
}

function isLikelyUrl(s: string): boolean {
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Backfill title + thumbnail for old URL projects that predate our
 * create-time oEmbed fetch. Idempotent: skips projects that already
 * have both fields. Bounded per project so a slow endpoint can't
 * hang the dashboard.
 */
export async function backfillUrlProjectMeta(
  projects: Array<{
    id: string;
    title: string | null;
    thumbnail_url: string | null;
    source_kind: string;
    source_ref: string;
  }>,
): Promise<Record<string, { title: string | null; thumbnail: string | null }>> {
  const need = projects.filter(
    (p) =>
      p.source_kind === "youtube_url" &&
      (!p.title || !p.title.trim() || !p.thumbnail_url),
  );
  if (need.length === 0) return {};

  const results = await Promise.all(
    need.map(async (p) => {
      const meta = await fetchOembedMeta(p.source_ref);
      return { id: p, meta };
    }),
  );

  // Persist. Use admin client so we don't fight RLS during a
  // best-effort background write.
  const admin = createAdminClient();
  const updates: Record<
    string,
    { title: string | null; thumbnail: string | null }
  > = {};
  await Promise.all(
    results.map(async ({ id, meta }) => {
      const patch: Record<string, string> = {};
      if (!id.title && meta.title) patch.title = meta.title;
      if (!id.thumbnail_url && meta.thumbnail) patch.thumbnail_url = meta.thumbnail;
      if (Object.keys(patch).length === 0) return;
      await admin.from("projects").update(patch).eq("id", id.id);
      updates[id.id] = {
        title: patch.title ?? id.title,
        thumbnail: patch.thumbnail_url ?? id.thumbnail_url,
      };
    }),
  );
  return updates;
}

/**
 * Fetch title + thumbnail from YouTube (and Vimeo) via oEmbed. No
 * auth, no API key, no proxy needed — this is a public endpoint.
 * Bounded to 800ms so a slow oEmbed never blocks the form.
 */
async function fetchOembedMeta(
  url: string,
): Promise<{ title: string | null; thumbnail: string | null }> {
  const empty = { title: null, thumbnail: null };
  let endpoint: string | null = null;
  if (/(?:youtube\.com|youtu\.be)/i.test(url)) {
    endpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`;
  } else if (/vimeo\.com/i.test(url)) {
    endpoint = `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(url)}`;
  }
  if (!endpoint) return empty;

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 800);
    const res = await fetch(endpoint, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return empty;
    const data = (await res.json()) as {
      title?: string;
      thumbnail_url?: string;
    };
    return {
      title: data.title?.trim() || null,
      thumbnail: data.thumbnail_url || null,
    };
  } catch {
    return empty;
  }
}

function makeFakeClips(projectId: string, userId: string) {
  const samples = [
    {
      title: "Why less is more requires more work",
      speaker: "Rick Rubin",
      start: 20,
      end: 101,
      pull: "When one person plays it and you can hear their fingers on the strings, it's got more personality.",
      excerpt:
        "Rick explains why stripping things back takes more work than piling them on.",
    },
    {
      title: "The $6B buyback nobody saw coming",
      speaker: "Adam Foroughi",
      start: 312,
      end: 580,
      pull: "We had the cash, the stock was cheap, the math was obvious. So we did it.",
      excerpt:
        "Adam walks through the decision to authorise the largest buyback in the company's history.",
    },
    {
      title: "Cutting 40% of the team in one quarter",
      speaker: "Adam Foroughi",
      start: 921,
      end: 1180,
      pull: "If you can do it with half the people, you have to do it with half the people.",
      excerpt: "Why a 40% reduction wasn't a crisis move — it was a clarity move.",
    },
    {
      title: "The China deal that changed everything",
      speaker: "Adam Foroughi",
      start: 1450,
      end: 1900,
      pull: "We weren't trying to win in China. We were trying to learn what winning looks like.",
      excerpt:
        "Adam on the partnership most people misread as an exit.",
    },
    {
      title: "How to know you're hiring the wrong person",
      speaker: "Rick Rubin",
      start: 2200,
      end: 2380,
      pull: "If they're trying to impress you in the room, they'll try to impress everyone else for the rest of their time here.",
      excerpt:
        "Rick's framework for distinguishing performers from contributors.",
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
    aspect_ratio: "9:16",
  }));
}
