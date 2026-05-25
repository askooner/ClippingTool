import Link from "next/link";

import { signup } from "@/app/actions/auth";
import { AuthForm } from "@/components/auth-form";

export default function SignupPage() {
  return (
    <div className="flex min-h-screen flex-1 items-center justify-center bg-black px-4 py-12 text-white">
      <div className="w-full max-w-sm">
        <Link
          href="/"
          className="mb-8 inline-flex items-center gap-2 text-sm text-zinc-400 hover:text-white"
        >
          ← Clip Engine
        </Link>
        <h1 className="text-2xl font-semibold">Start free</h1>
        <p className="mt-1 text-sm text-zinc-400">
          Already have an account?{" "}
          <Link href="/login" className="text-indigo-400 hover:text-indigo-300">
            Log in
          </Link>
        </p>
        <div className="mt-8">
          <AuthForm action={signup} submitLabel="Create account" />
        </div>
        <p className="mt-6 text-xs text-zinc-500">
          By signing up you agree to receive product emails. No spam, easy to
          unsubscribe.
        </p>
      </div>
    </div>
  );
}
