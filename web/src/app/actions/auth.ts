"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type AuthState = { error: string } | undefined;

export async function signup(
  _prev: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  if (!email || !password) {
    return { error: "Email and password are required." };
  }
  if (password.length < 8) {
    return { error: "Password must be at least 8 characters." };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: `${process.env.NEXT_PUBLIC_SITE_URL ?? ""}/auth/callback`,
    },
  });

  if (error) {
    return { error: error.message };
  }

  revalidatePath("/", "layout");
  redirect("/auth/check-email");
}

export async function login(
  _prev: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  if (!email || !password) {
    return { error: "Email and password are required." };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    return { error: error.message };
  }

  revalidatePath("/", "layout");
  redirect("/dashboard");
}

export async function logout(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  redirect("/");
}

/**
 * Permanently wipe the user's account:
 * - Every project row (cascades to clips + jobs).
 * - Every file under uploads/{user_id}/ and clips/{user_id}/.
 * - The auth.users row itself.
 * Redirects to /.
 */
export async function deleteAccount(): Promise<{
  ok: boolean;
  error?: string;
}> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated." };

  const admin = createAdminClient();
  const userId = user.id;

  // Storage cleanup — best-effort. Doesn't block auth deletion.
  for (const bucket of ["uploads", "clips"] as const) {
    try {
      const { data: projFolders } = await admin.storage
        .from(bucket)
        .list(userId);
      if (!projFolders) continue;
      for (const folder of projFolders) {
        if (!folder.name) continue;
        const prefix = `${userId}/${folder.name}`;
        try {
          const { data: files } = await admin.storage.from(bucket).list(prefix);
          if (files && files.length) {
            await admin.storage
              .from(bucket)
              .remove(files.map((f) => `${prefix}/${f.name}`));
          }
        } catch {
          /* swallow */
        }
      }
    } catch {
      /* swallow */
    }
  }

  // Delete projects (FK cascade to clips). Any residual clips too.
  await admin.from("projects").delete().eq("user_id", userId);
  await admin.from("clips").delete().eq("user_id", userId);

  const { error: authErr } = await admin.auth.admin.deleteUser(userId);
  if (authErr) return { ok: false, error: authErr.message };

  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  return { ok: true };
}
