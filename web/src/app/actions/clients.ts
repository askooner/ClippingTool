"use server";

import { revalidatePath } from "next/cache";

import { createClient } from "@/lib/supabase/server";

export type ClientRow = {
  id: string;
  name: string;
  contact_note: string | null;
  default_aspect_ratio: string | null;
  watermark_text: string | null;
  archived: boolean;
  created_at: string;
};

export type CreateClientInput = {
  name: string;
  contact_note?: string;
  default_aspect_ratio?: string;
  watermark_text?: string;
};

export async function createClientRow(
  input: CreateClientInput,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  if (!input.name.trim()) return { ok: false, error: "Name required." };

  const sb = await createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated." };

  const { data, error } = await sb
    .from("clients")
    .insert({
      name: input.name.trim(),
      contact_note: input.contact_note?.trim() || null,
      default_aspect_ratio: input.default_aspect_ratio || "9:16",
      watermark_text: input.watermark_text?.trim() || null,
      created_by: user.id,
    })
    .select("id")
    .single();
  if (error) return { ok: false, error: error.message };

  revalidatePath("/clients");
  revalidatePath("/dashboard");
  return { ok: true, id: data.id };
}

export async function archiveClient(clientId: string): Promise<void> {
  const sb = await createClient();
  await sb
    .from("clients")
    .update({ archived: true, updated_at: new Date().toISOString() })
    .eq("id", clientId);
  revalidatePath("/clients");
}

export async function unarchiveClient(clientId: string): Promise<void> {
  const sb = await createClient();
  await sb
    .from("clients")
    .update({ archived: false, updated_at: new Date().toISOString() })
    .eq("id", clientId);
  revalidatePath("/clients");
}
