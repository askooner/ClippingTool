"""Clip Engine — Modal worker.

Two main functions exposed:

* `start_analyze` (HTTPS endpoint) — POSTed by the Next.js app on
  project create. Validates a bearer token, then spawns the heavy
  `analyze_project` function and returns immediately.

* `analyze_project` (background job) — downloads source, transcribes
  with faster-whisper on GPU, calls Claude with the Phase 1 prompt to
  find clip candidates, and writes them to Supabase.

Render is stubbed for now (next slice).
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import tempfile
from pathlib import Path
from typing import Any

import modal

from prompt import SYSTEM_PROMPT, user_message

app = modal.App("clip-engine")

# Lightweight image for the HTTPS dispatcher endpoint. Cold-starts in
# a couple seconds because there's no CUDA runtime or ML deps. Calling
# `.spawn()` on a function defined with a different image works fine —
# Modal enqueues the call without needing the target's deps locally.
lite_image = modal.Image.debian_slim(python_version="3.11").pip_install(
    "fastapi[standard]>=0.115.0",
)

# GPU-enabled image for the heavy worker: ffmpeg + faster-whisper +
# yt-dlp + Anthropic + Supabase. Larger and slower to cold-start, but
# only the long-running analyze job pays that cost.
heavy_image = (
    modal.Image.from_registry(
        "nvidia/cuda:12.4.0-runtime-ubuntu22.04",
        add_python="3.11",
    )
    .apt_install("ffmpeg", "wget")
    .pip_install(
        "faster-whisper>=1.0.3",
        "yt-dlp>=2024.10.7",
        "anthropic>=0.39.0",
        "supabase>=2.8.0",
        "pydantic>=2.9.0",
    )
    .run_commands(
        # Pre-download the Whisper model so each invocation doesn't pay for it
        "python -c 'from faster_whisper import WhisperModel; WhisperModel(\"medium.en\", device=\"cpu\")'"
    )
)

secrets = [modal.Secret.from_name("clip-engine")]


# ─────────────────────────────────────────────────────────────────────────────
# HTTPS endpoint that the Next.js app POSTs to
# ─────────────────────────────────────────────────────────────────────────────

@app.function(image=lite_image, secrets=secrets, timeout=60)
@modal.fastapi_endpoint(method="POST")
def start_analyze(payload: dict) -> dict:
    """Validate auth, then spawn the heavy worker. Returns immediately."""
    from fastapi import HTTPException

    expected = os.environ.get("CLIP_ENGINE_WORKER_TOKEN")
    if not expected:
        raise HTTPException(500, "Worker not configured: missing CLIP_ENGINE_WORKER_TOKEN")
    token = payload.get("token")
    if token != expected:
        raise HTTPException(401, "Invalid worker token")

    project_id = payload.get("project_id")
    if not project_id or not isinstance(project_id, str):
        raise HTTPException(400, "project_id required")

    call = analyze_project.spawn(project_id)
    return {"call_id": call.object_id, "project_id": project_id}


# ─────────────────────────────────────────────────────────────────────────────
# The heavy worker
# ─────────────────────────────────────────────────────────────────────────────

@app.function(image=heavy_image, secrets=secrets, timeout=60 * 60, gpu="T4")
def analyze_project(project_id: str) -> dict:
    """End-to-end: pull source -> Whisper -> Claude -> write clips."""
    sb = _supabase()

    project = _fetch_project(sb, project_id)
    user_id = project["user_id"]
    print(f"[{project_id}] starting analyze for user={user_id}")
    _set_status(sb, project_id, "analyzing")

    try:
        with tempfile.TemporaryDirectory() as tmp:
            tmpdir = Path(tmp)
            source_path = _pull_source(sb, project, tmpdir)
            print(f"[{project_id}] source ready: {source_path} ({source_path.stat().st_size // 1024 // 1024} MB)")

            duration_secs = _probe_duration(source_path)
            print(f"[{project_id}] duration: {duration_secs:.1f}s")

            transcript = _transcribe(source_path)
            print(f"[{project_id}] transcript: {len(transcript)} chars")

            speakers_note = _format_speakers(project.get("speakers"))
            clips = _call_claude(transcript, speakers_note)
            print(f"[{project_id}] Claude returned {len(clips)} clip candidates")

            _insert_clips(sb, project_id, user_id, clips)
            sb.table("projects").update({
                "status": "awaiting_selection",
                "duration_secs": int(duration_secs),
                "updated_at": "now()",
            }).eq("id", project_id).execute()
            print(f"[{project_id}] done")
            return {"project_id": project_id, "clips_count": len(clips)}

    except Exception as e:
        import traceback
        err = f"{type(e).__name__}: {e}"
        print(f"[{project_id}] FAILED: {err}\n{traceback.format_exc()}")
        _set_status(sb, project_id, "failed", error_message=err)
        return {"project_id": project_id, "error": err}


# ─────────────────────────────────────────────────────────────────────────────
# Helpers
# ─────────────────────────────────────────────────────────────────────────────

def _supabase():
    from supabase import create_client
    return create_client(
        os.environ["SUPABASE_URL"],
        os.environ["SUPABASE_SERVICE_ROLE_KEY"],
    )


def _fetch_project(sb, project_id: str) -> dict:
    res = sb.table("projects").select("*").eq("id", project_id).single().execute()
    if not res.data:
        raise RuntimeError(f"Project {project_id} not found")
    return res.data


def _set_status(sb, project_id: str, status: str, error_message: str | None = None):
    payload: dict[str, Any] = {"status": status, "updated_at": "now()"}
    if error_message:
        payload["error_message"] = error_message[:2000]
    sb.table("projects").update(payload).eq("id", project_id).execute()


def _pull_source(sb, project: dict, tmpdir: Path) -> Path:
    """Get the source video onto local disk. Returns the file path."""
    kind = project["source_kind"]
    ref = project["source_ref"]

    if kind == "youtube_url":
        out = tmpdir / "source.mp4"
        subprocess.run(
            [
                "yt-dlp",
                "-f", "bestvideo[ext=mp4][height<=720]+bestaudio[ext=m4a]/best[ext=mp4]/best",
                "--merge-output-format", "mp4",
                "-o", str(out),
                ref,
            ],
            check=True,
        )
        return out

    if kind == "upload":
        # source_ref is the storage path: {user_id}/{project_id}/source.{ext}
        ext = ref.rsplit(".", 1)[-1]
        out = tmpdir / f"source.{ext}"
        data = sb.storage.from_("uploads").download(ref)
        out.write_bytes(data)
        return out

    raise RuntimeError(f"Unknown source_kind: {kind}")


def _probe_duration(path: Path) -> float:
    result = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration",
         "-of", "default=noprint_wrappers=1:nokey=1", str(path)],
        capture_output=True, text=True, check=True,
    )
    return float(result.stdout.strip())


def _transcribe(source: Path) -> str:
    """Run faster-whisper on GPU. Returns a `[M:SS - M:SS] text` formatted transcript."""
    from faster_whisper import WhisperModel

    # Extract mono 16k WAV — faster-whisper prefers this.
    wav = source.with_suffix(".16k.wav")
    subprocess.run(
        ["ffmpeg", "-hide_banner", "-loglevel", "error",
         "-i", str(source), "-ar", "16000", "-ac", "1",
         "-c:a", "pcm_s16le", str(wav), "-y"],
        check=True,
    )

    model = WhisperModel("medium.en", device="cuda", compute_type="float16")
    segments, _info = model.transcribe(
        str(wav),
        beam_size=5,
        vad_filter=True,
        vad_parameters={"min_silence_duration_ms": 500},
    )

    lines = []
    for seg in segments:
        start = _fmt_mmss(seg.start)
        end = _fmt_mmss(seg.end)
        text = seg.text.strip()
        if text:
            lines.append(f"[{start} - {end}] {text}")
    return "\n".join(lines)


def _fmt_mmss(seconds: float) -> str:
    m = int(seconds // 60)
    s = int(seconds % 60)
    return f"{m}:{s:02d}"


def _format_speakers(speakers: Any) -> str | None:
    """Project.speakers is jsonb; normalise into a string for the prompt."""
    if not speakers:
        return None
    if isinstance(speakers, str):
        return speakers
    if isinstance(speakers, dict):
        if "raw" in speakers:
            return str(speakers["raw"])
        return "; ".join(f"{k} = {v}" for k, v in speakers.items())
    if isinstance(speakers, list):
        return "; ".join(str(s) for s in speakers)
    return str(speakers)


def _call_claude(transcript: str, speakers_note: str | None) -> list[dict]:
    """Send to Claude, parse JSON array of clips."""
    from anthropic import Anthropic

    client = Anthropic()
    msg = client.messages.create(
        model="claude-sonnet-4-5",
        max_tokens=16000,
        system=SYSTEM_PROMPT,
        messages=[{"role": "user", "content": user_message(transcript, speakers_note)}],
    )

    text = "".join(block.text for block in msg.content if block.type == "text").strip()
    return _parse_clip_json(text)


def _parse_clip_json(raw: str) -> list[dict]:
    """Be liberal about extracting the JSON array if Claude wraps it."""
    # Strip markdown fences if present
    raw = re.sub(r"^```(?:json)?\s*", "", raw)
    raw = re.sub(r"\s*```$", "", raw)
    # Find the array
    start = raw.find("[")
    end = raw.rfind("]")
    if start == -1 or end == -1 or end <= start:
        raise RuntimeError(f"Claude did not return a JSON array. Got: {raw[:400]}")
    json_str = raw[start : end + 1]
    clips = json.loads(json_str)
    if not isinstance(clips, list):
        raise RuntimeError("Parsed JSON is not an array")
    return clips


def _insert_clips(sb, project_id: str, user_id: str, clips: list[dict]) -> None:
    rows = []
    for i, c in enumerate(clips, start=1):
        rows.append({
            "project_id": project_id,
            "user_id": user_id,
            "candidate_index": i,
            "title": str(c.get("title", f"Clip {i}"))[:200],
            "start_seconds": float(c.get("start_seconds", 0)),
            "end_seconds": float(c.get("end_seconds", 0)),
            "speaker_label": (c.get("speaker") or None),
            "transcript_excerpt": c.get("transcript_excerpt") or None,
            "pull_quote": c.get("pull_quote") or None,
            "caption_x": c.get("caption_x") or None,
            "aspect_ratio": "9:16",
        })
    if not rows:
        return
    sb.table("clips").insert(rows).execute()


# ─────────────────────────────────────────────────────────────────────────────
# Render stub (next slice)
# ─────────────────────────────────────────────────────────────────────────────

@app.function(image=heavy_image, secrets=secrets, timeout=30 * 60)
def render_clip(clip_id: str) -> dict:
    # TODO next slice: cut + reframe + caption + upload
    return {"clip_id": clip_id, "status": "stub"}


@app.local_entrypoint()
def main() -> None:
    """Smoke test: `modal run app.py` — requires a project_id arg via env."""
    project_id = os.environ.get("TEST_PROJECT_ID")
    if not project_id:
        print("Set TEST_PROJECT_ID=<uuid> to smoke-test analyze_project.")
        return
    print(analyze_project.remote(project_id))
