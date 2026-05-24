# Roadmap — Clip Engine SaaS

Three milestones from zero to paying customers. Each milestone is independently shippable.

---

## Milestone 1 — Closed beta (~3 weeks)

**Goal:** 5-10 hand-picked creators using the cloud product end-to-end. No billing. Validate the engine works in the cloud, the UI doesn't trip them up, and the captions sound right.

**Build:**

1. **Supabase project** — DB schema (see ARCHITECTURE.md), RLS policies, auth providers (email + Google), storage buckets with lifecycle rules.
2. **Next.js app on Vercel** — landing → sign-up → dashboard → new project → processing → clips picker → style panel → render → library. Mobile-tolerable, not mobile-polished.
3. **Modal worker** — port `clip-it.py` + `verticalize.py` + `make_captions.py` into `analyze_project` and `render_clip` functions. Wire to Supabase Storage and Postgres.
4. **Caption voice v1** — build the example bank (5-10 best captions per platform) and the system prompt. Iterate by hand on real outputs.
5. **Email notifications** — Resend integration. Two emails: "clips ready to pick" and "all clips rendered."

**Skip:**

- Stripe, pricing pages, watermarks, tier enforcement.
- Marketing polish — landing page just needs to explain what it is.
- Mobile responsive design beyond "works on a phone."
- Analytics beyond Vercel Web Analytics.
- Help docs (Loom videos in private Slack with beta users instead).

**Effort:** ~60-80 hours of focused work. 2-3 weeks at half-time, 1 week full-time.

**Done when:** 5 real creators have each shipped ≥10 clips made entirely through the cloud product, and the captions feel "right" — like something you'd post yourself.

---

## Milestone 2 — Public beta + billing (~2 weeks after M1)

**Goal:** open sign-ups, charge real money, measure conversion.

**Build:**

1. Payment integration (Stripe or Lemon Squeezy — decide based on tax setup at the time).
2. Tier enforcement — minutes-per-month meter via `usage_events`, watermark on free, ratio/style locks.
3. Pricing page.
4. Marketing site polish — proper hero, demo video, social proof from M1 creators.
5. Help docs (10-15 pages: getting started, troubleshooting, FAQ).
6. Support channel (Intercom or just a shared email inbox).

**Effort:** ~40-60 hours.

**Done when:** anyone with a credit card can sign up and start clipping in under 2 minutes, and the first 10 paid conversions have happened.

---

## Milestone 3 — Caption quality + retention features (~3 weeks after M2)

**Goal:** caption quality visibly better than Opus Clip / Submagic. Retention features that pull users back.

**Build:**

1. **Caption fine-tuning** — train on the example bank + curated M1-M2 outputs the user marked as "good."
2. **Caption regeneration UI** — show 3 variations per clip, pick one.
3. **Per-clip thumbnail customization** — pick a frame, add overlay text.
4. **Typefully push integration** — optional connect for users who want one-click to drafts.
5. **Bulk download as ZIP.**

**Effort:** ~50-70 hours.

**Done when:** caption quality is visibly differentiated, and 30-day retention curve is > 40%.

---

## Later — no committed timeline

- Direct social posting (X, IG, YT, LinkedIn).
- Team seats.
- Public API.
- Custom voice training (user uploads their own caption bank).
- Mobile app.
- B-roll insertion / music bed.
- Multi-language transcription and captions.
