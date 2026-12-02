"use server";

import { revalidatePath } from "next/cache";

import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

/**
 * Per-user integration credentials. One row per (user_id, provider).
 * We start with "typefully"; the shape lets us add "instagram",
 * "tiktok", "buffer" etc. without another migration.
 */

export type TypefullyConfig = {
  apiKey: string;
  connectedAt: string;
  /**
   * v2 Typefully nests draft endpoints under `/v2/social-sets/{id}/drafts`,
   * so we need to know which social set to push to. Resolved lazily
   * on first push and cached here; cleared on disconnect.
   */
  socialSetId?: number;
  socialSetName?: string;
};

export async function saveTypefullyKey(
  apiKey: string,
): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated." };

  const clean = apiKey.trim();
  if (!clean) return { ok: false, error: "Key can't be empty." };

  // No probe here — Typefully's endpoints vary by plan tier and
  // some return 401/403 for valid keys that don't have access to
  // that specific endpoint. Trust the user to paste it correctly;
  // the actual push will surface real errors from the API.

  const admin = createAdminClient();
  const config: TypefullyConfig = {
    apiKey: clean,
    connectedAt: new Date().toISOString(),
  };
  const { error } = await admin.from("user_integrations").upsert(
    {
      user_id: user.id,
      provider: "typefully",
      config,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id,provider" },
  );
  if (error) return { ok: false, error: error.message };

  revalidatePath("/settings");
  return { ok: true };
}

export async function disconnectTypefully(): Promise<{
  ok: boolean;
  error?: string;
}> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated." };

  const admin = createAdminClient();
  const { error } = await admin
    .from("user_integrations")
    .delete()
    .eq("user_id", user.id)
    .eq("provider", "typefully");
  if (error) return { ok: false, error: error.message };
  revalidatePath("/settings");
  return { ok: true };
}

/**
 * Public snapshot of the user's Typefully connection state. Never
 * returns the raw key; just whether one is stored + when it was
 * connected.
 */
export async function getTypefullyStatus(): Promise<{
  connected: boolean;
  connectedAt?: string;
}> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { connected: false };
  const { data } = await supabase
    .from("user_integrations")
    .select("config")
    .eq("user_id", user.id)
    .eq("provider", "typefully")
    .maybeSingle();
  const config = data?.config as TypefullyConfig | undefined;
  if (!config?.apiKey) return { connected: false };
  return { connected: true, connectedAt: config.connectedAt };
}

/**
 * Push a clip's caption to Typefully as a draft. Optionally
 * schedule and/or threadify. Returns the share URL Typefully mints
 * so the user can open the draft to attach the MP4.
 */
export async function pushClipToTypefully(
  clipId: string,
  options: {
    schedule?: string; // ISO timestamp OR "next-free-slot"
    threadify?: boolean;
    extraTail?: string; // appended after the caption (link, hashtags)
  } = {},
): Promise<{ ok: boolean; error?: string; shareUrl?: string; draftId?: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated." };

  // Read the user's Typefully key.
  const { data: integ } = await supabase
    .from("user_integrations")
    .select("config")
    .eq("user_id", user.id)
    .eq("provider", "typefully")
    .maybeSingle();
  const apiKey = (integ?.config as TypefullyConfig | undefined)?.apiKey;
  if (!apiKey) {
    return {
      ok: false,
      error: "Connect Typefully first in your account settings.",
    };
  }

  // Read the clip's caption + confirm ownership.
  const { data: clip } = await supabase
    .from("clips")
    .select("id, user_id, caption_x, title")
    .eq("id", clipId)
    .single();
  if (!clip) return { ok: false, error: "Clip not found." };
  if (clip.user_id !== user.id) return { ok: false, error: "Not yours." };

  const base = (clip.caption_x || "").trim();
  if (!base) return { ok: false, error: "This clip has no caption yet." };
  const content = options.extraTail
    ? `${base}\n\n${options.extraTail}`
    : base;

  // v2 migration (Nov 2026): Typefully's v2 API differs from v1 in
  // three ways: Bearer auth, endpoints nested under social sets, and
  // the create-draft body is {platforms:{x:{enabled,posts:[{text}]}}}.
  // Scheduling isn't a POST field — you POST a draft, then PATCH it
  // with publish_at (ISO date or "next-free-slot") or publish_at="now".
  //
  // Full flow:
  //   1. Resolve a social_set_id (cached in TypefullyConfig).
  //   2. POST /v2/social-sets/{id}/drafts with the caption as one post.
  //   3. If a schedule was requested, PATCH the new draft with publish_at.
  //   4. Return the draft's share URL.

  const config = integ?.config as TypefullyConfig | undefined;
  const socialSetId = await _resolveSocialSetId(user.id, apiKey, config);
  if (!socialSetId.ok) return socialSetId;

  const createBody = {
    platforms: {
      x: {
        enabled: true,
        posts: [{ text: content }],
      },
    },
  };

  let createRes: Response;
  try {
    createRes = await fetch(
      `https://api.typefully.com/v2/social-sets/${socialSetId.id}/drafts`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(createBody),
      },
    );
  } catch (e) {
    return {
      ok: false,
      error:
        e instanceof Error ? `Network: ${e.message}` : "Couldn't reach Typefully.",
    };
  }

  if (!createRes.ok) {
    const txt = await createRes.text();
    if (createRes.status === 401 || createRes.status === 403) {
      return {
        ok: false,
        error:
          "Typefully rejected the request (auth). Double-check your API key in Settings. " +
          `Server said: ${txt.slice(0, 200)}`,
      };
    }
    return {
      ok: false,
      error: `Typefully create ${createRes.status}: ${txt.slice(0, 400)}`,
    };
  }
  const created = (await createRes.json()) as {
    id?: number | string;
    share_url?: string;
  };
  const draftId = created.id != null ? String(created.id) : undefined;

  // Scheduling: v2 does this via PATCH. "next-free-slot" and ISO
  // datetimes both go into publish_at. "now" publishes immediately.
  // If no schedule requested, the draft is saved as "draft" status.
  if (options.schedule && draftId) {
    const patchBody: Record<string, unknown> = {
      publish_at: options.schedule,
    };
    const patchRes = await fetch(
      `https://api.typefully.com/v2/social-sets/${socialSetId.id}/drafts/${draftId}`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(patchBody),
      },
    );
    if (!patchRes.ok) {
      const txt = await patchRes.text();
      // Draft was created but scheduling failed; surface it so the
      // user knows to schedule manually in Typefully.
      return {
        ok: false,
        shareUrl: created.share_url,
        draftId,
        error:
          `Draft saved, but scheduling failed: Typefully PATCH ${patchRes.status}: ` +
          txt.slice(0, 300),
      };
    }
  }

  // Clips list shows "In Typefully". Best-effort (needs migration 0020).
  await supabase
    .from("clips")
    .update({ posted_at: new Date().toISOString() })
    .eq("id", clipId);
  revalidatePath("/clips");

  return {
    ok: true,
    shareUrl: created.share_url,
    draftId,
  };
}

/**
 * Lazy-resolve the user's social_set_id via GET /v2/social-sets.
 * Cached in TypefullyConfig after first lookup so subsequent pushes
 * skip the extra round-trip. If the user has multiple social sets,
 * prefer one that has X/Twitter enabled; otherwise use the first one
 * returned.
 */
async function _resolveSocialSetId(
  userId: string,
  apiKey: string,
  config: TypefullyConfig | undefined,
): Promise<
  | { ok: true; id: number }
  | { ok: false; error: string }
> {
  if (config?.socialSetId && Number.isFinite(config.socialSetId)) {
    return { ok: true, id: config.socialSetId };
  }

  let res: Response;
  try {
    res = await fetch("https://api.typefully.com/v2/social-sets?limit=50", {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
  } catch (e) {
    return {
      ok: false,
      error:
        e instanceof Error
          ? `Network resolving social sets: ${e.message}`
          : "Couldn't reach Typefully to resolve social sets.",
    };
  }
  if (!res.ok) {
    const txt = await res.text();
    return {
      ok: false,
      error: `Typefully social-sets ${res.status}: ${txt.slice(0, 300)}`,
    };
  }
  const data = (await res.json()) as {
    results?: Array<{
      id?: number;
      name?: string;
      platforms?: Record<string, unknown>;
    }>;
  };
  const sets = data.results ?? [];
  if (sets.length === 0) {
    return {
      ok: false,
      error:
        "No social sets found on this Typefully account. Add an X account in Typefully → Social Sets first.",
    };
  }
  // Prefer a set whose platforms object mentions `x`.
  const preferred =
    sets.find((s) => s.platforms && "x" in (s.platforms ?? {})) ?? sets[0];
  const id = preferred.id;
  if (typeof id !== "number") {
    return {
      ok: false,
      error: "Typefully returned a social set without a numeric id.",
    };
  }

  // Cache on the user_integrations row so the next push skips this call.
  const admin = createAdminClient();
  const nextConfig: TypefullyConfig = {
    apiKey,
    connectedAt: config?.connectedAt ?? new Date().toISOString(),
    socialSetId: id,
    socialSetName: preferred.name,
  };
  await admin
    .from("user_integrations")
    .update({ config: nextConfig, updated_at: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("provider", "typefully");

  return { ok: true, id };
}
