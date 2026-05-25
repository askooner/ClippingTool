import Link from "next/link";

import { login } from "@/app/actions/auth";
import { AuthForm } from "@/components/auth-form";

export default function LoginPage() {
  return (
    <div className="flex min-h-screen flex-1 items-center justify-center bg-black px-4 py-12 text-white">
      <div className="w-full max-w-sm">
        <Link
          href="/"
          className="mb-8 inline-flex items-center gap-2 text-sm text-zinc-400 hover:text-white"
        >
          ← Clip Engine
        </Link>
        <h1 className="text-2xl font-semibold">Log in</h1>
        <p className="mt-1 text-sm text-zinc-400">
          New here?{" "}
          <Link href="/signup" className="text-indigo-400 hover:text-indigo-300">
            Create an account
          </Link>
        </p>
        <div className="mt-8">
          <AuthForm action={login} submitLabel="Log in" />
        </div>
      </div>
    </div>
  );
}
