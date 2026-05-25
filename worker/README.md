# Worker (Modal)

Python workers that run on Modal. Two main functions:

- **`analyze_project(project_id)`** — download source, transcribe with Whisper (GPU), call Claude to find clip candidates, generate per-platform captions, write to Postgres.
- **`render_clip(clip_id)`** — refine timestamps, cut + reframe + caption with ffmpeg, upload final MP4 to `clips/` bucket.

The video logic (cut, vertical reframe, caption burn-in) is being ported from the Mac-tethered tool in the repo root (`clip-it.py`, `verticalize.py`, `make_captions.py`).

## Setup

1. Create a Modal account at https://modal.com.
2. Install the Modal CLI:
   ```bash
   pip install modal
   modal token new
   ```
3. Set the required secrets in the Modal dashboard (or via CLI):
   ```bash
   modal secret create clip-engine \
     SUPABASE_URL=... \
     SUPABASE_SERVICE_ROLE_KEY=... \
     ANTHROPIC_API_KEY=...
   ```
4. Deploy:
   ```bash
   cd worker
   modal deploy app.py
   ```

## Files

- `app.py` — Modal entrypoint, function definitions, image config. Currently a stub; will be filled in during M1.
- `requirements.txt` — Python deps (faster-whisper, ffmpeg-python, anthropic, supabase, yt-dlp).
