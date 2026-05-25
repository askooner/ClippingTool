import { createClient } from "@supabase/supabase-js";

import { env } from "@/lib/env";

/**
 * Service-role Supabase client. BYPASSES Row-Level Security.
 *
 * Use only in trusted server contexts (server actions, route handlers
 * running on the server). NEVER import this into a client component.
 *
 * Used for worker-equivalent operations: inserting clip candidates,
 * updating job status, writing usage events.
 */
export function createAdminClient() {
  const serviceKey = env.supabase.serviceRoleKey;
  if (!serviceKey) {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY is required for admin client. " +
        "Add it to .env.local.",
    );
  }
  return createClient(env.supabase.url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
