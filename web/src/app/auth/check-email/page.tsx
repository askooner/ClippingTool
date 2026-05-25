import Link from "next/link";

export default function CheckEmailPage() {
  return (
    <div className="flex min-h-screen flex-1 items-center justify-center bg-black px-4 py-12 text-white">
      <div className="w-full max-w-md text-center">
        <h1 className="text-2xl font-semibold">Check your email</h1>
        <p className="mt-3 text-zinc-400">
          We sent you a confirmation link. Click it to finish creating your
          account.
        </p>
        <Link
          href="/login"
          className="mt-8 inline-block text-sm text-indigo-400 hover:text-indigo-300"
        >
          Back to log in
        </Link>
      </div>
    </div>
  );
}
