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

  // Cheap probe: hit Typefully /profiles/me/ or a well-formed
  // draft endpoint to confirm the key is real before we save it.
  try {
    const probe = await fetch("https://api.typefully.com/v1/notifications/", {
      method: "GET",
      headers: { "X-API-KEY": clean },
    });
    if (probe.status === 401 || probe.status === 403) {
      return { ok: false, error: "Typefully rejected that key." };
    }
    // Any other 4xx/5xx we tolerate — could be a Typefully outage.
  } catch (e) {
    return {
      ok: false,
      error:
        e instanceof Error ? `Network: ${e.message}` : "Couldn't reach Typefully.",
    };
  }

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

  revalidatePath("/account");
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
  revalidatePath("/account");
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

  const body: Record<string, unknown> = {
    content,
    threadify: options.threadify ?? false,
    auto_retweet_enabled: false,
    auto_plug_enabled: false,
  };
  if (options.schedule) body["schedule-date"] = options.schedule;

  let res: Response;
  try {
    res = await fetch("https://api.typefully.com/v1/drafts/", {
      method: "POST",
      headers: {
        "X-API-KEY": apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
  } catch (e) {
    return {
      ok: false,
      error:
        e instanceof Error ? `Network: ${e.message}` : "Couldn't reach Typefully.",
    };
  }

  if (!res.ok) {
    const txt = await res.text();
    return {
      ok: false,
      error: `Typefully ${res.status}: ${txt.slice(0, 400)}`,
    };
  }
  const data = (await res.json()) as {
    id?: string | number;
    share_url?: string;
  };
  return {
    ok: true,
    shareUrl: data.share_url,
    draftId: data.id != null ? String(data.id) : undefined,
  };
}
