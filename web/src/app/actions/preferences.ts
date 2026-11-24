"use server";

import { revalidatePath } from "next/cache";

import type { RenderStyle } from "@/components/style-panel";
import type { ClipLengthPref } from "@/lib/clip-limits";
import { createClient } from "@/lib/supabase/server";

/**
 * Per-account defaults, kept in the auth user's metadata so they need
 * no table: the clip length Home starts with, and the style preset
 * new render batches start with.
 */
export type Preferences = {
  default_clip_length: ClipLengthPref;
  default_style: RenderStyle | null;
};

export async function getPreferences(): Promise<Preferences> {
  const sb = await createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  const meta = (user?.user_metadata ?? {}) as Partial<Preferences>;
  const len = meta.default_clip_length;
  return {
    default_clip_length: len === "short" || len === "medium" || len === "any" ? len : "any",
    default_style: meta.default_style ?? null,
  };
}

export async function savePreferences(
  patch: Partial<Preferences>,
): Promise<{ ok: boolean; error?: string }> {
  const sb = await createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) return { ok: false, error: "You've been signed out." };
  const { error } = await sb.auth.updateUser({ data: patch });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/settings");
  revalidatePath("/home");
  return { ok: true };
}
