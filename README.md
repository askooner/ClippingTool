# Clip Engine

Turn long-form video into a high volume of branded, ready-to-post clips — without paying editors.

## What this repo is

The single home for Clip Engine — both the existing Mac-tethered VA tool and the SaaS rebuild. Planning docs at the root, code organised by surface:

```
ClippingTool/
├── README.md, PRODUCT_SPEC.md, ARCHITECTURE.md, ROADMAP.md
├── clip-it.py, verticalize.py, make_captions.py   ← VA tool (unchanged)
├── scripts/, setup.sh, requirements-vertical.txt  ← VA tool support
├── web/        ← NEW: Next.js SaaS frontend (M1)
├── worker/     ← NEW: Modal Python workers (M1)
└── supabase/   ← NEW: DB migrations, RLS policies (M1)
```

The VA tool keeps working untouched while the SaaS is built alongside it. Once the SaaS is stable, the Python engine can be deduped into a shared package.

## Docs

- **[PRODUCT_SPEC.md](./PRODUCT_SPEC.md)** — what we're building. User journey, features, pricing tiers.
- **[ARCHITECTURE.md](./ARCHITECTURE.md)** — how we're building it. Stack, data model, worker design.
- **[ROADMAP.md](./ROADMAP.md)** — in what order. Milestones M1 → M3.

## Decisions log

| Decision | Choice | Date |
|---|---|---|
| Audience | Creators-first (SaaS); VAs keep current Mac tool | 2026-05-24 |
| Stack | Next.js + Supabase + Modal | 2026-05-24 |
| Billing | Skip for v1 beta; ship in M2 | 2026-05-24 |
| Repo | Single repo for both; SaaS code lives alongside VA tool | 2026-05-24 |
| Source video storage | Ephemeral only — deleted after render or 24h timeout | 2026-05-24 |
| Clip retention | 7 days free / forever paid (hybrid) | 2026-05-24 |
| Caption voice | System prompt + curated example bank in v1; fine-tune in M3 | 2026-05-24 |

## Current state (the existing tool)

The code in this repo today is a Mac-tethered tool. A Vercel UI builds a Terminal command, the user runs it on a Mac, `clip-it.py` does the work, and it pushes to a shared Typefully account. Used by 1-2 VAs.

The SaaS version replaces all of that:
- Cloud worker (Modal) instead of Mac.
- Per-user accounts instead of shared password.
- Direct download / library instead of shared Typefully push.

The existing tool will not be modified — it stays as-is for VA use.

## What's next

See [ROADMAP.md](./ROADMAP.md). Next concrete step: scaffold `web/`, `worker/`, and `supabase/` in this repo and start Milestone 1.
