"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import { deleteAccount } from "@/app/actions/auth";

/**
 * Delete-account UX with a real confirmation dialog. Requires the
 * user to type their email to enable the destructive button.
 */
export function AccountDangerZone({ email }: { email: string }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <section className="mt-8 rounded-xl border border-red-900/50 bg-red-950/10">
        <div className="border-b border-red-900/40 px-5 py-3 text-xs font-medium uppercase tracking-wide text-red-400">
          Danger zone
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 p-5">
          <div>
            <div className="text-sm font-semibold text-white">
              Delete account
            </div>
            <p className="mt-1 text-xs text-zinc-500">
              Permanently removes every project, clip, and file. Cannot be
              undone.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="rounded-md border border-red-800 bg-red-950/40 px-3 py-1.5 text-sm text-red-200 hover:border-red-600"
          >
            Delete account…
          </button>
        </div>
      </section>

      {open ? (
        <DeleteAccountDialog
          email={email}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

function DeleteAccountDialog({
  email,
  onClose,
}: {
  email: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const [confirmValue, setConfirmValue] = useState("");
  const [busy, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const canDelete = confirmValue.trim().toLowerCase() === email.toLowerCase();

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  function onConfirm() {
    setError(null);
    startTransition(async () => {
      const res = await deleteAccount();
      if (!res.ok) {
        setError(res.error ?? "Delete failed.");
        return;
      }
      router.push("/");
      router.refresh();
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        role="button"
        tabIndex={-1}
        aria-label="Close"
        onClick={() => (busy ? null : onClose())}
        className="absolute inset-0 bg-black/70 backdrop-blur-sm"
      />
      <div
        role="dialog"
        aria-modal="true"
        className="relative w-full max-w-md overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950 shadow-2xl"
      >
        <div className="p-5">
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-red-500/15">
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5 text-red-400"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 9v4m0 4h.01M4.93 19.07 12 5l7.07 14.07H4.93Z"
              />
            </svg>
          </div>
          <h2 className="mt-4 text-lg font-semibold text-white">
            Delete your account?
          </h2>
          <p className="mt-1.5 text-sm text-zinc-400">
            This permanently deletes every project, clip candidate, rendered
            MP4, and source file in storage. Your auth record goes too. There
            is no undo.
          </p>
          <label className="mt-4 block text-xs text-zinc-500">
            Type <span className="font-mono text-zinc-300">{email}</span> to
            confirm
          </label>
          <input
            type="text"
            value={confirmValue}
            onChange={(e) => setConfirmValue(e.target.value)}
            autoFocus
            className="mt-1 w-full rounded-md border border-zinc-800 bg-black px-3 py-2 text-sm text-white focus:border-red-500 focus:outline-none"
            placeholder={email}
          />
          {error ? (
            <div className="mt-3 rounded border border-red-900/60 bg-red-950/30 px-3 py-2 text-xs text-red-300">
              {error}
            </div>
          ) : null}
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-zinc-900 bg-zinc-950/60 p-3">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-md border border-zinc-700 px-3 py-1.5 text-sm text-zinc-200 hover:border-zinc-500 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy || !canDelete}
            className="rounded-md bg-red-500 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? "Deleting…" : "Delete account"}
          </button>
        </div>
      </div>
    </div>
  );
}
