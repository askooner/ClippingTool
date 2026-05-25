"""Clip Engine — Modal worker.

Two functions invoked from the Next.js API routes:

* analyze_project(project_id) — pulls source, transcribes, finds candidate
  clips with Claude, generates per-platform captions, writes to Postgres.

* render_clip(clip_id) — refines timestamps, cuts + reframes + captions
  with ffmpeg, uploads the final MP4 to the `clips/` bucket.

Both functions are stubs in M1 scaffold; real logic is ported from
`clip-it.py`, `verticalize.py`, and `make_captions.py` next.
"""

from __future__ import annotations

import modal

app = modal.App("clip-engine")

image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("ffmpeg")
    .pip_install_from_requirements("requirements.txt")
)

secrets = [modal.Secret.from_name("clip-engine")]


@app.function(image=image, secrets=secrets, timeout=60 * 60, gpu="T4")
def analyze_project(project_id: str) -> dict:
    """Transcribe, find clips, generate captions. Writes to Postgres."""
    # TODO: implement during M1
    #   1. Read project row (source_kind, source_ref) from Supabase.
    #   2. Pull source: download from `uploads/` OR yt-dlp the URL.
    #   3. faster-whisper medium.en on GPU → word-level transcript.
    #   4. Claude call → 15-25 clip candidates as JSON.
    #   5. Per-candidate Claude call → captions for X/IG/YT/LinkedIn.
    #   6. Insert clips rows. Update projects.status='awaiting_selection'.
    return {"project_id": project_id, "status": "stub"}


@app.function(image=image, secrets=secrets, timeout=30 * 60)
def render_clip(clip_id: str) -> dict:
    """Cut, reframe, caption. Uploads MP4 to `clips/` bucket."""
    # TODO: implement during M1
    #   1. Read clip + project rows from Supabase.
    #   2. Pull source from `uploads/` bucket.
    #   3. silencedetect refine in/out.
    #   4. ffmpeg cut + ratio (vertical face-track for 9:16).
    #   5. stable-ts re-transcribe just the cut.
    #   6. Burn captions with chosen style.
    #   7. Upload to `clips/{user_id}/{project_id}/{clip_id}.mp4`.
    #   8. Update clips.clip_storage_path + clip_expires_at.
    #   9. If last pending render in project → delete source from `uploads/`.
    return {"clip_id": clip_id, "status": "stub"}


@app.local_entrypoint()
def main() -> None:
    """Sanity check: `modal run app.py` exercises both function stubs."""
    print(analyze_project.remote("00000000-0000-0000-0000-000000000000"))
    print(render_clip.remote("00000000-0000-0000-0000-000000000000"))
