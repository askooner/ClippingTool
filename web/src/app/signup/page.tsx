import Link from "next/link";
import { notFound } from "next/navigation";

import { signup } from "@/app/actions/auth";
import { AuthForm } from "@/components/auth-form";
import { env } from "@/lib/env";

export default function SignupPage() {
  // Internal agency tool — sign-up is closed unless an operator has
  // temporarily flipped SIGNUP_ENABLED=true in env to add a teammate.
  if (!env.signupEnabled) notFound();

  return (
    <div className="flex min-h-screen flex-1 items-center justify-center bg-black px-4 py-12 text-white">
      <div className="w-full max-w-sm">
        <Link
          href="/"
          className="mb-8 inline-flex items-center gap-2 text-sm text-zinc-400 hover:text-white"
        >
          ← Clip Engine
        </Link>
        <h1 className="text-2xl font-semibold">Create operator account</h1>
        <p className="mt-1 text-sm text-zinc-400">
          Already have one?{" "}
          <Link href="/login" className="text-indigo-400 hover:text-indigo-300">
            Log in
          </Link>
        </p>
        <div className="mt-8">
          <AuthForm action={signup} submitLabel="Create account" />
        </div>
      </div>
    </div>
  );
}
