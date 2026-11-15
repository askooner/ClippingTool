/**
 * Centralized environment variable access.
 *
 * IMPORTANT: NEXT_PUBLIC_* variables must be accessed as **literal**
 * property references (e.g. `process.env.NEXT_PUBLIC_SUPABASE_URL`)
 * so Next.js can statically detect and inline them into the browser
 * bundle at build time. A dynamic lookup like `process.env[name]`
 * works server-side (Node reads `process.env` at runtime) but is
 * empty in the browser bundle.
 *
 * Validation is lazy (per-property) so `next build` doesn't fail
 * when env vars are unset at build time.
 */

function require_(name: string, value: string | undefined): string {
  if (!value) {
    throw new Error(`Missing required env var: ${name}`);
  }
  return value;
}

export const env = {
  supabase: {
    get url() {
      return require_(
        "NEXT_PUBLIC_SUPABASE_URL",
        process.env.NEXT_PUBLIC_SUPABASE_URL,
      );
    },
    get anonKey() {
      return require_(
        "NEXT_PUBLIC_SUPABASE_ANON_KEY",
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      );
    },
    get serviceRoleKey() {
      return process.env.SUPABASE_SERVICE_ROLE_KEY || undefined;
    },
  },
  modal: {
    get analyzeUrl() {
      return process.env.MODAL_ANALYZE_URL || undefined;
    },
    get renderUrl() {
      return process.env.MODAL_RENDER_URL || undefined;
    },
    get pollUrl() {
      return process.env.MODAL_POLL_URL || undefined;
    },
    get workerToken() {
      return process.env.CLIP_ENGINE_WORKER_TOKEN || undefined;
    },
  },
  resend: {
    get apiKey() {
      return process.env.RESEND_API_KEY || undefined;
    },
    get fromEmail() {
      return process.env.RESEND_FROM_EMAIL || undefined;
    },
  },
  anthropic: {
    get apiKey() {
      return process.env.ANTHROPIC_API_KEY || undefined;
    },
  },
} as const;
