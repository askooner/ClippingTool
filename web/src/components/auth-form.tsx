"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";

import type { AuthState } from "@/app/actions/auth";

type Props = {
  action: (state: AuthState, formData: FormData) => Promise<AuthState>;
  submitLabel: string;
};

function SubmitButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="w-full rounded-md bg-ce-ink px-4 py-2.5 font-medium text-ce-bg transition hover:bg-ce-ink-hover disabled:opacity-60"
    >
      {pending ? "…" : label}
    </button>
  );
}

export function AuthForm({ action, submitLabel }: Props) {
  const [state, formAction] = useActionState<AuthState, FormData>(
    action,
    undefined,
  );

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <div>
        <label
          htmlFor="email"
          className="mb-1.5 block text-sm font-medium text-ce-ink-2"
        >
          Email
        </label>
        <input
          id="email"
          name="email"
          type="email"
          required
          autoComplete="email"
          className="w-full rounded-md border border-ce-rule-strong bg-ce-surface-2 px-3 py-2.5 text-white placeholder:text-ce-ink-2 focus:border-ce-ink focus:outline-none"
          placeholder="you@example.com"
        />
      </div>
      <div>
        <label
          htmlFor="password"
          className="mb-1.5 block text-sm font-medium text-ce-ink-2"
        >
          Password
        </label>
        <input
          id="password"
          name="password"
          type="password"
          required
          minLength={8}
          className="w-full rounded-md border border-ce-rule-strong bg-ce-surface-2 px-3 py-2.5 text-white placeholder:text-ce-ink-2 focus:border-ce-ink focus:outline-none"
          placeholder="at least 8 characters"
        />
      </div>
      {state?.error ? (
        <p className="rounded-md border border-ce-rule-strong bg-ce-surface-2 px-3 py-2 text-sm text-ce-ink">
          {state.error}
        </p>
      ) : null}
      <SubmitButton label={submitLabel} />
    </form>
  );
}
