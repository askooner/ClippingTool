/**
 * Centralized environment variable access.
 *
 * Validation is lazy (per-property) so that `next build` doesn't fail when
 * env vars are unset at build time. Each accessed property throws if missing
 * at the point of first use.
 */

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required env var: ${name}`);
  }
  return value;
}

function optional(name: string): string | undefined {
  return process.env[name] || undefined;
}

export const env = {
  supabase: {
    get url() {
      return required("NEXT_PUBLIC_SUPABASE_URL");
    },
    get anonKey() {
      return required("NEXT_PUBLIC_SUPABASE_ANON_KEY");
    },
    get serviceRoleKey() {
      return optional("SUPABASE_SERVICE_ROLE_KEY");
    },
  },
  modal: {
    get analyzeUrl() {
      return optional("MODAL_ANALYZE_URL");
    },
    get renderUrl() {
      return optional("MODAL_RENDER_URL");
    },
    get workerToken() {
      return optional("CLIP_ENGINE_WORKER_TOKEN");
    },
  },
  resend: {
    get apiKey() {
      return optional("RESEND_API_KEY");
    },
    get fromEmail() {
      return optional("RESEND_FROM_EMAIL");
    },
  },
  /**
   * Internal agency tool — sign-up is gated behind this flag.
   * Flip to "true" temporarily when adding a new operator account,
   * then flip back. Default is closed.
   */
  get signupEnabled() {
    return process.env.SIGNUP_ENABLED === "true";
  },
} as const;
