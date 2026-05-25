# Worker (Modal)

Python workers that run on Modal. Two functions exposed:

- **`start_analyze` (HTTPS endpoint)** — POSTed by the Next.js app on project create. Validates a bearer token, spawns the heavy job, returns immediately.
- **`analyze_project` (background job, GPU)** — downloads source, transcribes with faster-whisper, calls Claude with the BigBrainBizness prompt to find clip candidates, writes them to Supabase.

Render is stubbed for now (next slice).

## One-time setup

1. **Create a Modal account** at https://modal.com.
2. **Install + auth the CLI:**
   ```bash
   brew install pipx
   pipx install modal
   modal setup
   ```
3. **Create the secret** (one command, 4 keys):
   ```bash
   modal secret create clip-engine \
     ANTHROPIC_API_KEY=sk-ant-... \
     SUPABASE_URL=https://your-project.supabase.co \
     SUPABASE_SERVICE_ROLE_KEY=eyJhbG... \
     CLIP_ENGINE_WORKER_TOKEN=$(openssl rand -hex 32)
   ```
   Copy the generated `CLIP_ENGINE_WORKER_TOKEN` value — you'll need it in `web/.env.local`.

## Deploy

```bash
cd worker
modal deploy app.py
```

Modal will print URLs for each function. Grab the one for `start_analyze`:

```
✓ Created web function start_analyze => https://<workspace>--clip-engine-start-analyze.modal.run
```

Paste that URL into `web/.env.local` as `MODAL_ANALYZE_URL`, and paste the same `CLIP_ENGINE_WORKER_TOKEN` from above. Restart `pnpm dev`.

## How it's wired

```
Browser              Next.js (Vercel)         Modal                    Supabase
   │                       │                    │                         │
   │ POST /project/new     │                    │                         │
   │──────────────────────►│                    │                         │
   │                       │ INSERT projects    │                         │
   │                       │───────────────────────────────────────────► │
   │                       │ POST /start_analyze (project_id, token)     │
   │                       │───────────────────►│                         │
   │                       │  ◄── {call_id}     │                         │
   │  ◄── redirect /project/[id]                │                         │
   │                       │                    │ yt-dlp / download      │
   │                       │                    │ faster-whisper (GPU)    │
   │                       │                    │ Claude API              │
   │                       │                    │ INSERT clips            │
   │                       │                    │───────────────────────► │
   │                       │                    │ UPDATE projects.status  │
   │                       │                    │───────────────────────► │
   │ GET /project/[id]     │                    │                         │
   │ (polls + sees clips)  │                    │                         │
```

Frontend never talks to Modal directly. Supabase is the source of truth; Modal writes there, the UI reads from there.

## Files

- `app.py` — Modal entrypoint, function definitions, image config.
- `prompt.py` — the Claude system prompt for clip-finding (ported from `PHASE_1_PROMPT.md`).
- `requirements.txt` — local-dev/IDE hint only; the actual install happens inside the Modal image.

## Iterating

After editing `app.py` or `prompt.py`:

```bash
modal deploy app.py
```

Re-deploy is cheap (~5-15s). The endpoint URL stays stable as long as the function names don't change.

For a one-off smoke test against a specific project (skip the HTTPS endpoint):

```bash
TEST_PROJECT_ID=<some-uuid> modal run app.py
```
