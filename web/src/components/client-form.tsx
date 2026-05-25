"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { createClientRow } from "@/app/actions/clients";

export function ClientForm({ onCreated }: { onCreated?: (id: string) => void }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [contactNote, setContactNote] = useState("");
  const [ratio, setRatio] = useState("9:16");
  const [watermark, setWatermark] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const result = await createClientRow({
      name,
      contact_note: contactNote || undefined,
      default_aspect_ratio: ratio,
      watermark_text: watermark || undefined,
    });
    if (!result.ok) {
      setError(result.error);
      setBusy(false);
      return;
    }
    if (onCreated) {
      onCreated(result.id);
    } else {
      router.push(`/clients/${result.id}`);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-5">
      <div>
        <label className="mb-1.5 block text-sm font-medium text-zinc-300">
          Client name
        </label>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. AppLovin, Founders Podcast, Acme Inc."
          required
          autoFocus
          className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-white placeholder:text-zinc-500 focus:border-indigo-400 focus:outline-none"
          disabled={busy}
        />
      </div>

      <div>
        <label className="mb-1.5 block text-sm font-medium text-zinc-300">
          Contact note <span className="text-zinc-500">(optional)</span>
        </label>
        <textarea
          value={contactNote}
          onChange={(e) => setContactNote(e.target.value)}
          rows={2}
          placeholder="e.g. Adam @ adam@applovin.com — sends episodes on Mondays"
          className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-white placeholder:text-zinc-500 focus:border-indigo-400 focus:outline-none"
          disabled={busy}
        />
      </div>

      <div>
        <label className="mb-1.5 block text-sm font-medium text-zinc-300">
          Default aspect ratio
        </label>
        <select
          value={ratio}
          onChange={(e) => setRatio(e.target.value)}
          className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-white focus:border-indigo-400 focus:outline-none"
          disabled={busy}
        >
          <option value="9:16">9:16 (Shorts / Reels / TikTok)</option>
          <option value="1:1">1:1 (Square)</option>
          <option value="4:5">4:5 (IG feed)</option>
          <option value="16:9">16:9 (YouTube)</option>
        </select>
      </div>

      <div>
        <label className="mb-1.5 block text-sm font-medium text-zinc-300">
          Watermark <span className="text-zinc-500">(optional)</span>
        </label>
        <input
          type="text"
          value={watermark}
          onChange={(e) => setWatermark(e.target.value)}
          placeholder="e.g. @applovin"
          className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-white placeholder:text-zinc-500 focus:border-indigo-400 focus:outline-none"
          disabled={busy}
        />
      </div>

      {error ? (
        <p className="rounded-md border border-red-900 bg-red-950/40 px-3 py-2 text-sm text-red-300">
          {error}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={busy}
        className="rounded-md bg-indigo-500 px-4 py-2.5 font-medium text-white transition hover:bg-indigo-400 disabled:opacity-60"
      >
        {busy ? "Creating…" : "Create client"}
      </button>
    </form>
  );
}
