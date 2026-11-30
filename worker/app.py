"""Clip Engine — Modal worker.

Two heavy jobs (analyze + render_clip) each fronted by a lightweight
HTTPS dispatcher (start_analyze, start_render) that the Next.js app
POSTs to.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

import modal

from prompt import SYSTEM_PROMPT, user_message
import clipping


# Persistent volume for caching source videos across function invocations.
# analyze downloads once, all render_clips read from cache — avoids the
# "each render re-downloads 200MB through the proxy" bandwidth spiral.
source_cache = modal.Volume.from_name(
    "clip-engine-source-cache", create_if_missing=True
)
CACHE_MOUNT = "/cache"


def _now_iso() -> str:
    """ISO-8601 timestamp for Supabase updated_at columns."""
    return datetime.now(timezone.utc).isoformat()

app = modal.App("clip-engine")

# Lightweight image for HTTPS dispatchers (~3s cold start).
lite_image = (
    modal.Image.debian_slim(python_version="3.11")
    .pip_install(
        "fastapi[standard]>=0.115.0",
        "supabase>=2.8.0",
        "anthropic>=0.75.0",
    )
    .add_local_python_source("prompt", "clipping", "caption_prompt")
)

# GPU image for the heavy work — ffmpeg + faster-whisper + Claude.
heavy_image = (
    modal.Image.from_registry(
        "nvidia/cuda:12.4.0-runtime-ubuntu22.04",
        add_python="3.11",
    )
    .apt_install(
        "ffmpeg", "wget", "curl", "unzip",
        "fonts-dejavu-core", "fonts-dejavu-extra",
        "fonts-liberation2",
    )
    .run_commands(
        # Deno gives yt-dlp a JS runtime — needed for newer YouTube extractors.
        "curl -fsSL https://deno.land/install.sh | sh",
        "ln -sf /root/.deno/bin/deno /usr/local/bin/deno",
        "deno --version",  # also busts the layer so a fresh deno installs
        # Install Anton (Impact-like reels/shorts caption font). The
        # other font options in the UI ("inter"/"sans-bold"/"sans")
        # resolve to fonts already provided by fonts-liberation2 +
        # fonts-dejavu-*.
        "mkdir -p /usr/share/fonts/truetype/custom",
        "wget -qO /usr/share/fonts/truetype/custom/Anton-Regular.ttf "
        "https://github.com/google/fonts/raw/main/ofl/anton/Anton-Regular.ttf",
        "fc-cache -fv",
    )
    .pip_install(
        "faster-whisper>=1.0.3",
        # YouTube's anti-scrape moves fast; keep yt-dlp on the very
        # latest release. Bump this whenever a broken URL suggests
        # yt-dlp needs a fresh cut. Modal's pip mirror only carries
        # stable releases — dev builds (dev0 suffix) aren't
        # available here, so this pin has to stay at the latest
        # stable that actually exists on the mirror.
        # [default] bundles yt-dlp-ejs, the YouTube challenge solver
        # matched to this yt-dlp version. The remote GitHub solver
        # drifted out of sync with deno and crashed, leaving downloads
        # throttled until they timed out.
        "yt-dlp[default]>=2026.8.19",
        "anthropic>=0.75.0",
        "supabase>=2.8.0",
        "pydantic>=2.9.0",
        # Rescues Claude's occasional unescaped-quote / missing-comma
        # JSON output instead of failing the whole analyze over one
        # bad character.
        "json-repair>=0.30.0",
    )
    .run_commands(
        "python -c 'from faster_whisper import WhisperModel; WhisperModel(\"medium.en\", device=\"cpu\")'"
    )
    .add_local_python_source("prompt", "clipping", "caption_prompt")
)

secrets = [modal.Secret.from_name("clip-engine")]


# ═════════════════════════════════════════════════════════════════════
# HTTPS DISPATCHERS
# ═════════════════════════════════════════════════════════════════════

@app.function(image=lite_image, secrets=secrets, timeout=60)
@modal.fastapi_endpoint(method="POST")
def start_analyze(payload: dict) -> dict:
    """Kick off analyze_project. Returns immediately with call_id."""
    from fastapi import HTTPException

    _check_token(payload)
    project_id = payload.get("project_id")
    if not project_id or not isinstance(project_id, str):
        raise HTTPException(400, "project_id required")

    call = analyze_project.spawn(project_id)
    return {"call_id": call.object_id, "project_id": project_id}


@app.function(image=lite_image, secrets=secrets, timeout=60)
@modal.fastapi_endpoint(method="POST")
def start_render(payload: dict) -> dict:
    """Spawn render_clip for every selected+pending clip in a project."""
    from fastapi import HTTPException

    _check_token(payload)
    project_id = payload.get("project_id")
    if not project_id or not isinstance(project_id, str):
        raise HTTPException(400, "project_id required")

    sb = _supabase()
    res = (
        sb.table("clips")
        .select("id")
        .eq("project_id", project_id)
        .eq("selected", True)
        .in_("render_status", ["pending", "failed"])
        .execute()
    )
    clips = res.data or []
    if not clips:
        return {"project_id": project_id, "spawned": 0}

    # Mark them rendering at dispatch, so "selected + pending" only ever
    # means "ticked, not sent yet" and never looks like queued work.
    sb.table("clips").update({"render_status": "rendering"}).in_(
        "id", [r["id"] for r in clips]
    ).execute()

    call_ids = []
    for row in clips:
        call = render_clip.spawn(row["id"])
        call_ids.append(call.object_id)
    return {
        "project_id": project_id,
        "spawned": len(call_ids),
        "call_id": call_ids[0] if call_ids else None,
    }


@app.function(image=lite_image, secrets=secrets, timeout=300)
@modal.fastapi_endpoint(method="POST")
def caption_clip(payload: dict) -> dict:
    """Synchronous: rewrite one clip's caption with the caption guide
    and return it. Called by the web app's Regenerate button (which has
    already checked the clip belongs to the signed-in user)."""
    _check_token(payload)
    clip_id = payload.get("clip_id")
    if not clip_id:
        return {"ok": False, "error": "clip_id required"}
    sb = _supabase()
    clip = _fetch_clip(sb, clip_id)
    raw = (clip.get("transcript_raw") or clip.get("transcript_excerpt") or "").strip()
    if not raw:
        return {"ok": False, "error": "No transcript stored for this clip; re-analyze the project."}
    project = _fetch_project(sb, clip["project_id"])
    source_url = None
    if project.get("source_kind") == "youtube_url":
        source_url = (project.get("source_ref") or "").strip() or None
    try:
        out = _write_caption(
            raw,
            speaker=clip.get("speaker_label"),
            clip_title=clip.get("title"),
            pull_quote=clip.get("pull_quote"),
            episode_title=(project.get("title") or "").strip() or None,
            speakers_note=_format_speakers(project.get("speakers")),
            source_url=source_url,
        )
    except Exception as e:
        return {"ok": False, "error": f"{type(e).__name__}: {e}"[:400]}
    try:
        sb.table("clips").update(out).eq("id", clip_id).execute()
    except Exception as e:
        # Migration 0019 missing -> save the caption alone. Never lose
        # a paid-for caption to a DB error: return it either way.
        print(f"[caption] full update failed ({e!r}); saving caption_x only", flush=True)
        try:
            sb.table("clips").update({"caption_x": out["caption_x"]}).eq("id", clip_id).execute()
        except Exception as e2:
            print(f"[caption] caption_x save failed too: {e2!r}", flush=True)
    return {"ok": True, **out}


def _check_token(payload: dict) -> None:
    from fastapi import HTTPException

    expected = os.environ.get("CLIP_ENGINE_WORKER_TOKEN")
    if not expected:
        raise HTTPException(500, "Worker misconfigured: no token.")
    if payload.get("token") != expected:
        raise HTTPException(401, "Invalid worker token")


# ═════════════════════════════════════════════════════════════════════
# ANALYZE: transcribe → Claude → write clip candidates
# ═════════════════════════════════════════════════════════════════════

@app.function(
    image=heavy_image,
    secrets=secrets,
    timeout=60 * 60,
    gpu="T4",
    volumes={CACHE_MOUNT: source_cache},
)
def analyze_project(project_id: str) -> dict:
    print(f"[{project_id}] analyze_project entered")
    try:
        sb = _supabase()
        print(f"[{project_id}] supabase client OK")
        project = _fetch_project(sb, project_id)
        user_id = project["user_id"]
        print(f"[{project_id}] fetched project · user={user_id} · kind={project['source_kind']} · ref={project['source_ref'][:80]}")
        _set_project_status(sb, project_id, "analyzing")
        sb.table("projects").update({
            "analyze_started_at": _now_iso(),
            "error_message": None,
        }).eq("id", project_id).execute()
        _set_stage(sb, project_id, "fetching")
        print(f"[{project_id}] status -> analyzing")
    except Exception as e:
        import traceback
        print(f"[{project_id}] PRE-WORK FAILED: {e}\n{traceback.format_exc()}")
        raise

    try:
        with tempfile.TemporaryDirectory() as tmp:
            tmpdir = Path(tmp)
            source_path = _get_analyze_source(sb, project, tmpdir)
            print(f"[{project_id}] source ready: {source_path.stat().st_size // 1024 // 1024} MB · {source_path.name}")

            duration_secs = _probe_duration(source_path)
            print(f"[{project_id}] duration: {duration_secs:.1f}s")
            # Save the length now so the progress card can estimate
            # time left from the start, not only once analyze is done.
            try:
                sb.table("projects").update({"duration_secs": int(duration_secs)}).eq("id", project_id).execute()
            except Exception as e:
                print(f"[{project_id}] early duration save failed: {e}", flush=True)

            # Extract a poster frame for upload projects (URL projects
            # already have YouTube's thumbnail from oEmbed at create
            # time; we also have only audio here for URLs). Skip if
            # the project already has a thumbnail.
            poster_data_url: str | None = None
            if (
                project.get("source_kind") == "upload"
                and not (project.get("thumbnail_url") or "").strip()
            ):
                poster_data_url = _extract_poster_data_url(
                    source_path, duration_secs, tmpdir
                )
                if poster_data_url:
                    print(f"[{project_id}] extracted poster · {len(poster_data_url) // 1024} KB")

            def _on_ts_progress(pct: float) -> None:
                sb.table("projects").update({
                    "analyze_stage": "transcribing",
                    "analyze_stage_pct": int(pct * 100),
                }).eq("id", project_id).execute()

            _set_stage(sb, project_id, "transcribing")
            segments, words = _transcribe_full_cached(
                project_id,
                source_path,
                tmpdir,
                duration_s=duration_secs,
                on_progress=_on_ts_progress,
            )
            sentences = clipping.build_sentences(words, segments)
            transcript = clipping.format_sentences(sentences)
            print(
                f"[{project_id}] transcript: {len(words)} words · "
                f"{len(segments)} segments · {len(sentences)} sentences"
            )

            _set_stage(sb, project_id, "reasoning")
            speakers_note = _format_speakers(project.get("speakers"))
            # Feed Claude everything we can know about the source
            # BEFORE calling it. For URL projects, pull full YouTube
            # metadata (title, description, uploader/channel, chapter
            # titles) via yt-dlp's info endpoint — zero media
            # bandwidth. Episode descriptions almost always name the
            # host + guests + their roles, which is exactly what
            # Claude needs to attribute speech correctly.
            episode_title = (project.get("title") or "").strip() or None
            source_url_ctx: str | None = None
            video_description: str | None = None
            video_uploader: str | None = None
            video_chapters: list[dict] | None = None
            if project.get("source_kind") == "youtube_url":
                source_url_ctx = (project.get("source_ref") or "").strip() or None
                if source_url_ctx:
                    yt_meta = _yt_dlp_metadata(source_url_ctx)
                    if yt_meta:
                        # Prefer yt-dlp's title over the oEmbed one
                        # (richer, no truncation).
                        if yt_meta.get("title") and not episode_title:
                            episode_title = yt_meta["title"]
                        elif yt_meta.get("title"):
                            # Keep whichever is longer — descriptions
                            # pack more context.
                            if len(yt_meta["title"]) > len(episode_title or ""):
                                episode_title = yt_meta["title"]
                        video_description = yt_meta.get("description")
                        video_uploader = (
                            yt_meta.get("uploader") or yt_meta.get("channel")
                        )
                        video_chapters = yt_meta.get("chapters")
            project_title, clips = _call_claude(
                transcript,
                speakers_note,
                episode_title=episode_title,
                source_url=source_url_ctx,
                video_description=video_description,
                video_uploader=video_uploader,
                video_chapters=video_chapters,
                length_pref=project.get("clip_length_pref"),
                taste=_user_taste(sb, user_id, project_id),
                stash_key=project_id,
            )
            print(
                f"[{project_id}] Claude returned {len(clips)} candidates · "
                f"project_title={project_title!r}"
            )

            clips = clipping.refine_clips(
                clips, sentences, words, _ask_claude_json,
                log=lambda m: print(f"[{project_id}] {m}", flush=True),
            )
            flagged = sum(1 for c in clips if c.get("boundary_flag"))
            print(f"[{project_id}] {len(clips)} clips after boundary passes · {flagged} flagged")

            # Scores are a ranking. Claude grades generously, so enforce
            # it here: top ~25% stay 5, up to 40% total are 4+, rest 3.
            # Hard shortlist: the strongest few, never a long list.
            cap = 10 if (duration_secs or 0) > 2 * 3600 else 7
            if len(clips) > cap:
                keep = set(sorted(range(len(clips)),
                                  key=lambda i: -(_clamp_score(clips[i].get("strength")) or 0))[:cap])
                print(f"[{project_id}] shortlist: kept {cap} of {len(clips)} clips", flush=True)
                clips = [c for i, c in enumerate(clips) if i in keep]

            # With a 5-7 clip shortlist, captions for every clip are cheap.
            top = clips
            if top:
                _set_stage(sb, project_id, "captions")

                def _on_caption_progress(done: int, total: int) -> None:
                    try:
                        sb.table("projects").update({
                            "analyze_stage_pct": int(done * 100 / max(1, total)),
                        }).eq("id", project_id).execute()
                    except Exception as e:  # progress is cosmetic
                        print(f"[{project_id}] caption progress update failed: {e}", flush=True)

                _write_captions_for_clips(
                    top, sentences,
                    on_progress=_on_caption_progress,
                    episode_title=episode_title,
                    channel=video_uploader,
                    speakers_note=speakers_note,
                    video_description=video_description,
                    source_url=source_url_ctx,
                    log=lambda m: print(f"[{project_id}] {m}", flush=True),
                )

            # Fresh client + retry: the clips insert is the one write
            # that throws away the whole (expensive) analyze run if it
            # fails, and it has failed with a gateway-level 400
            # ("Project not specified") that a plain retry clears.
            # Idempotent: if an earlier attempt committed but its
            # response was lost (transport error), don't insert twice.
            insert_started = _now_iso()

            def _insert_once(c) -> None:
                already = (
                    c.table("clips").select("id").eq("project_id", project_id)
                    .gte("created_at", insert_started).limit(1).execute().data
                )
                if already:
                    print(f"[{project_id}] clips already inserted by a previous attempt")
                    return
                _insert_clips(c, project_id, user_id, clips, sentences)

            _sb_retry(_insert_once)

            update_payload: dict = {
                "status": "awaiting_selection",
                "duration_secs": int(duration_secs),
                "updated_at": _now_iso(),
                "analyze_stage": None,
                "analyze_stage_pct": 0,
            }
            # Only fill title if the user didn't set one and oEmbed
            # didn't either — never clobber an existing title.
            if project_title and not (project.get("title") or "").strip():
                update_payload["title"] = project_title[:200]
            if poster_data_url:
                update_payload["thumbnail_url"] = poster_data_url
            _sb_retry(lambda c: c.table("projects").update(update_payload).eq(
                "id", project_id
            ).execute())
            print(f"[{project_id}] analyze done")
            return {"project_id": project_id, "clips_count": len(clips)}

    except Exception as e:
        import traceback
        err = f"{type(e).__name__}: {e}"
        print(f"[{project_id}] analyze FAILED: {err}\n{traceback.format_exc()}")
        _sb_retry(lambda c: _set_project_status(c, project_id, "failed", error_message=err))
        return {"project_id": project_id, "error": err}


# ═════════════════════════════════════════════════════════════════════
# RENDER: cut → reframe → burn captions → upload
# ═════════════════════════════════════════════════════════════════════

@app.function(
    image=heavy_image,
    secrets=secrets,
    timeout=30 * 60,
    gpu="T4",
    volumes={CACHE_MOUNT: source_cache},
)
def render_clip(clip_id: str) -> dict:
    sb = _supabase()
    clip = _fetch_clip(sb, clip_id)

    # Idempotency: if a peer invocation already finished this clip
    # successfully, don't repeat the work (and don't risk clobbering
    # the success with a failure).
    if (
        clip.get("render_status") == "done"
        and clip.get("clip_storage_path")
    ):
        print(f"[{clip_id}] already rendered, skipping duplicate spawn")
        return {"clip_id": clip_id, "status": "already_done"}

    project = _fetch_project(sb, clip["project_id"])
    print(f"[{clip_id}] render start · project={project['id']}")

    # boundary_flag (hit the max length) is a UI warning only: the user
    # has watched the clip and chose to render it, so render it.

    _set_clip_status(sb, clip_id, "rendering")

    try:
        with tempfile.TemporaryDirectory() as tmp:
            tmpdir = Path(tmp)
            aspect = clip.get("aspect_ratio") or "9:16"
            start_s = float(clip["start_seconds"])
            end_s = float(clip["end_seconds"])
            duration_s = end_s - start_s
            # Same ceiling analyze uses (worker/clipping.py).
            cap = clipping.MAX_CLIP_SECONDS
            if duration_s > cap + 1:
                raise RuntimeError(
                    f"Clip too long to render: {duration_s:.0f}s. "
                    f"Cap is {cap:.0f}s. Trim it in the editor to fit."
                )

            source, is_presliced = _get_render_source(
                sb, project, tmpdir, start_s, end_s
            )

            if is_presliced:
                # yt-dlp already trimmed [start, end] with keyframe forcing;
                # the file's timeline starts at 0.
                cut = source
                print(f"[{clip_id}] source presliced by yt-dlp, skipping cut")
            else:
                cut = tmpdir / "cut.mp4"
                _ffmpeg_cut(source, start_s, end_s, cut)
                print(f"[{clip_id}] cut done")

            # 2. Reframe to target aspect ratio
            reframed = tmpdir / "reframed.mp4"
            _ffmpeg_reframe(cut, reframed, aspect)
            if not _probe_has_video(reframed):
                raise RuntimeError(
                    "Reframe produced an audio-only file (source "
                    "lost its video stream). Re-render — the source "
                    "pull likely failed to grab video this time."
                )
            print(f"[{clip_id}] reframed to {aspect}")

            # 3. Transcribe the clip audio for word-level caption timings
            words = _transcribe_words(reframed, tmpdir)
            print(f"[{clip_id}] {len(words)} words for captions")

            # 4. Build ASS subtitles
            ass_path = tmpdir / "captions.ass"
            _build_ass(words, ass_path, aspect, clip.get("caption_style"))

            # 5. Burn captions onto video
            final = tmpdir / "final.mp4"
            _ffmpeg_burn_captions(reframed, ass_path, final)
            print(f"[{clip_id}] captions burned")

            # 6. Upload to clips bucket (TUS resumable for large files)
            # Fresh object name per render: re-rendering onto the same
            # path (e.g. 9:16 -> 16:9) hit TUS "409 resource already
            # exists" even with X-Upsert. The row points at the newest
            # file; the previous one is removed below.
            import time
            prev_path = clip.get("clip_storage_path")
            storage_path = (
                f"{project['user_id']}/{project['id']}/{clip_id}-{int(time.time())}.mp4"
            )
            _upload_supabase(sb, "clips", storage_path, final, "video/mp4")
            print(f"[{clip_id}] uploaded to {storage_path}")

            # 7. Update clip row
            sb.table("clips").update({
                "render_status": "done",
                "clip_storage_path": storage_path,
                "clip_expires_at": None,  # keep forever for now
            }).eq("id", clip_id).execute()
            if prev_path and prev_path != storage_path:
                try:
                    sb.storage.from_("clips").remove([prev_path])
                    print(f"[{clip_id}] removed previous render {prev_path}")
                except Exception as e:
                    print(f"[{clip_id}] old render cleanup failed (non-fatal): {e}")

            _maybe_finalize_project(sb, project["id"])
            print(f"[{clip_id}] render done")
            return {"clip_id": clip_id, "status": "done"}

    except Exception as e:
        import traceback
        err = f"{type(e).__name__}: {e}"
        print(f"[{clip_id}] render FAILED: {err}\n{traceback.format_exc()}")
        # Don't clobber a peer render that already succeeded.
        current = (
            sb.table("clips")
            .select("render_status")
            .eq("id", clip_id)
            .single()
            .execute()
            .data
        )
        if current and current.get("render_status") == "done":
            print(f"[{clip_id}] peer render already succeeded — not overwriting")
        else:
            sb.table("clips").update({
                "render_status": "failed",
                "error_message": err[:2000],
            }).eq("id", clip_id).execute()
        _maybe_finalize_project(sb, project["id"])
        return {"clip_id": clip_id, "error": err}


# ═════════════════════════════════════════════════════════════════════
# HELPERS
# ═════════════════════════════════════════════════════════════════════

def _supabase():
    from supabase import create_client

    url = os.environ["SUPABASE_URL"]
    key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]

    # Diagnostics: catch hidden non-ASCII chars from copy-paste-through-terminal.
    for name, val in [("SUPABASE_URL", url), ("SUPABASE_SERVICE_ROLE_KEY", key)]:
        bad = [(i, hex(ord(c))) for i, c in enumerate(val) if ord(c) > 127 or ord(c) < 32 and c != "\n"]
        if bad:
            preview = " ".join(f"pos={i}:{h}" for i, h in bad[:10])
            print(f"[env] !!! {name} has {len(bad)} bad chars: {preview}")
            raise RuntimeError(
                f"{name} contains non-ASCII / control characters at {bad[:5]}. "
                "Reset it via the Modal dashboard using clean text."
            )
        print(f"[env] {name} OK · len={len(val)} · first10={val[:10]!r} · last10={val[-10:]!r}")

    url = url.strip().rstrip("/")
    if not re.fullmatch(r"https://[a-z0-9]{20}\.supabase\.co", url):
        raise RuntimeError(
            "SUPABASE_URL must look like https://<20-char-ref>.supabase.co "
            f"(got {len(url)} chars starting {url[:12]!r}). Fix the "
            "'clip-engine' Modal secret."
        )
    return create_client(url, key.strip())


def _is_transient_supabase_error(e: Exception) -> bool:
    """True for errors a retry on a fresh connection can clear.

    PostgREST/Postgres rejections carry a real code (PGRST116, 23503,
    22P05…) and retrying won't help. Gateway-level failures come back
    with the bare HTTP status as the code — e.g. the intermittent
    {'message': 'Bad Request', 'code': '400', 'details': 'Project not
    specified.'} — or as transport errors."""
    import httpx
    from postgrest.exceptions import APIError

    if isinstance(e, (httpx.TransportError, httpx.TimeoutException)):
        return True
    if isinstance(e, APIError):
        code = str(getattr(e, "code", "") or "")
        return code.isdigit() and len(code) == 3 and (code.startswith("5") or code in ("400", "408", "429"))
    return False


def _sb_retry(fn: Callable[[Any], Any], attempts: int = 4) -> Any:
    """Run fn(client) with a NEW Supabase client per attempt, retrying
    transient gateway/transport failures with backoff."""
    import time

    for i in range(attempts):
        try:
            return fn(_supabase())
        except Exception as e:
            if i == attempts - 1 or not _is_transient_supabase_error(e):
                raise
            wait = 2 ** i
            print(f"[supabase] transient error ({e!r:.200}); retry {i + 1}/{attempts - 1} in {wait}s", flush=True)
            time.sleep(wait)


def _fetch_project(sb, project_id: str) -> dict:
    res = sb.table("projects").select("*").eq("id", project_id).single().execute()
    if not res.data:
        raise RuntimeError(f"Project {project_id} not found")
    return res.data


def _fetch_clip(sb, clip_id: str) -> dict:
    res = sb.table("clips").select("*").eq("id", clip_id).single().execute()
    if not res.data:
        raise RuntimeError(f"Clip {clip_id} not found")
    return res.data


def _set_stage(sb, project_id: str, stage: str) -> None:
    """Move analyze to a new stage and stamp when it began (server
    clock), so the UI's estimate survives leaving and reopening."""
    payload = {
        "analyze_stage": stage,
        "analyze_stage_pct": 0,
        "analyze_stage_started_at": _now_iso(),
    }
    try:
        sb.table("projects").update(payload).eq("id", project_id).execute()
    except Exception as e:
        if "analyze_stage_started_at" not in repr(e):
            raise
        payload.pop("analyze_stage_started_at")  # migration 0021 not applied
        sb.table("projects").update(payload).eq("id", project_id).execute()


def _set_project_status(sb, project_id: str, status: str, error_message: str | None = None):
    payload: dict[str, Any] = {"status": status, "updated_at": _now_iso()}
    if error_message:
        payload["error_message"] = error_message[:2000]
    sb.table("projects").update(payload).eq("id", project_id).execute()


def _set_clip_status(sb, clip_id: str, render_status: str):
    sb.table("clips").update({"render_status": render_status}).eq("id", clip_id).execute()


def _maybe_finalize_project(sb, project_id: str) -> None:
    """Flip project.status='done' when every selected clip has resolved."""
    res = (
        sb.table("clips")
        .select("render_status")
        .eq("project_id", project_id)
        .eq("selected", True)
        .execute()
    )
    rows = res.data or []
    if not rows:
        return
    # Only in-flight renders hold the project open. A clip ticked while
    # another rendered is "pending" and must not keep it "rendering".
    if any(r["render_status"] == "rendering" for r in rows):
        return
    sb.table("projects").update(
        {"status": "done", "updated_at": _now_iso()}
    ).eq("id", project_id).execute()


# ─────────────────────────────────────────────────────────────────────
# Source handling: pull once during analyze, cache in `uploads/` for
# reuse by render_clip.
# ─────────────────────────────────────────────────────────────────────

def _get_analyze_source(sb, project: dict, tmpdir: Path) -> Path:
    """Analyze entrypoint. URL projects pull audio-only (m4a) — whisper
    only needs the audio track, and this drops the analyze download
    from ~300MB to ~40MB. Upload projects still cache the full video
    since we already have it in Supabase Storage."""
    kind = project["source_kind"]
    if kind == "youtube_url":
        return _pull_audio_cached_url(project, tmpdir)
    if kind == "upload":
        return _pull_source_cached(sb, project, tmpdir)
    raise RuntimeError(f"Unknown source_kind: {kind}")


def _get_render_source(
    sb, project: dict, tmpdir: Path, start_s: float, end_s: float
) -> tuple[Path, bool]:
    """Render entrypoint. Returns (path, is_presliced).

    URL projects now cache the FULL 1080p video on the Modal Volume
    on first render, then slice locally with ffmpeg for every
    subsequent clip. Per-segment yt-dlp pulls were timing out through
    the residential proxy — a ranged download of a 2hr podcast means
    pulling a lot of data to reach the window, and 600s wasn't
    enough. Caching trades one slow first-render for N fast, reliable
    renders afterward.

    Upload projects: unchanged — use the cached full video and let
    ffmpeg slice it."""
    kind = project["source_kind"]
    if kind == "youtube_url":
        return _pull_video_cached_url(project, tmpdir), False
    if kind == "upload":
        return _pull_source_cached(sb, project, tmpdir), False
    raise RuntimeError(f"Unknown source_kind: {kind}")


def _pull_audio_cached_url(project: dict, tmpdir: Path) -> Path:
    """Volume-cached audio-only pull for URL analyze."""
    project_id = project["id"]
    ref = project["source_ref"]
    cache_path = Path(CACHE_MOUNT) / "sources" / f"{project_id}.audio.m4a"

    try:
        source_cache.reload()
    except Exception as e:
        print(f"[cache] reload failed (non-fatal): {e}")

    if cache_path.exists() and cache_path.stat().st_size > 0:
        size_mb = cache_path.stat().st_size / (1024 * 1024)
        print(f"[cache] AUDIO HIT · {size_mb:.1f} MB", flush=True)
        local = tmpdir / "source.m4a"
        shutil.copy(cache_path, local)
        return local

    print(f"[cache] AUDIO MISS · pulling audio-only for {project_id}", flush=True)
    local = tmpdir / "source.m4a"
    _yt_dlp_audio_only(ref, local)

    try:
        cache_path.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(local, cache_path)
        source_cache.commit()
        size_mb = cache_path.stat().st_size / (1024 * 1024)
        print(f"[cache] AUDIO SAVED · {size_mb:.1f} MB", flush=True)
    except Exception as e:
        print(f"[cache] save failed (non-fatal): {e}", flush=True)

    return local


def _pull_video_cached_url(project: dict, tmpdir: Path) -> Path:
    """Volume-cached FULL video pull for URL render. The first render
    for a project pays the full-video download cost (slow on a 2hr
    podcast through a residential proxy — can take 5-15 min). Every
    subsequent render for the same project is a cache hit + a local
    ffmpeg cut, which is seconds.

    This replaces the per-segment yt-dlp flow that was timing out at
    600s on long videos: `--download-sections` + `--force-keyframes-at-cuts`
    still has to pull most of the video to reach the segment window,
    and we were paying that cost on every render. Caching the full
    video amortises the download across all clips from a project."""
    project_id = project["id"]
    ref = project["source_ref"]
    cache_path = Path(CACHE_MOUNT) / "sources" / f"{project_id}.video.mp4"

    try:
        source_cache.reload()
    except Exception as e:
        print(f"[cache] reload failed (non-fatal): {e}")

    if cache_path.exists() and cache_path.stat().st_size > 0:
        size_mb = cache_path.stat().st_size / (1024 * 1024)
        print(f"[cache] VIDEO HIT · {size_mb:.1f} MB", flush=True)
        local = tmpdir / "source.mp4"
        shutil.copy(cache_path, local)
        return local

    print(
        f"[cache] VIDEO MISS · pulling full 1080p video for {project_id} "
        f"(first render is slow; later renders cache-hit)",
        flush=True,
    )
    local = tmpdir / "source.mp4"
    _yt_dlp_video_full(ref, local)

    # Sanity: the file we just pulled must have an actual video
    # stream, same guard the segment flow had.
    if not _probe_has_video(local):
        raise RuntimeError(
            "yt-dlp returned a file with no video stream. YouTube's "
            "extractor is likely blocking the video format right now. "
            "Hit Re-render in a minute — the residential proxy rotates "
            "IPs on retry."
        )

    try:
        cache_path.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(local, cache_path)
        source_cache.commit()
        size_mb = cache_path.stat().st_size / (1024 * 1024)
        print(f"[cache] VIDEO SAVED · {size_mb:.1f} MB", flush=True)
    except Exception as e:
        print(f"[cache] save failed (non-fatal): {e}", flush=True)

    return local


def _pull_source_cached(sb, project: dict, tmpdir: Path) -> Path:
    """Volume-cached full source pull. Only used by upload projects now —
    URL projects go through audio-only (analyze) and per-segment (render)
    yt-dlp helpers to save bandwidth and improve quality."""
    project_id = project["id"]
    ref = project["source_ref"]
    ext = ref.rsplit(".", 1)[-1] if "." in ref else "mp4"
    cache_path = Path(CACHE_MOUNT) / "sources" / f"{project_id}.{ext}"

    try:
        source_cache.reload()
    except Exception as e:
        print(f"[cache] reload failed (non-fatal): {e}")

    if cache_path.exists() and cache_path.stat().st_size > 0:
        size_mb = cache_path.stat().st_size / (1024 * 1024)
        print(f"[cache] HIT · {cache_path.name} · {size_mb:.1f} MB", flush=True)
        local = tmpdir / f"source.{ext}"
        shutil.copy(cache_path, local)
        return local

    print(f"[cache] MISS · downloading source for {project_id}", flush=True)
    local = _download_from_uploads(sb, ref, tmpdir)

    try:
        cache_path.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(local, cache_path)
        source_cache.commit()
        size_mb = cache_path.stat().st_size / (1024 * 1024)
        print(f"[cache] SAVED · {size_mb:.1f} MB written to volume", flush=True)
    except Exception as e:
        print(f"[cache] save failed (non-fatal): {e}", flush=True)

    return local


# ─────────────────────────────────────────────────────────────────────
# URL download strategy:
#   1. yt-dlp with an aggressive fan-out of player clients
#   2. Cobalt (open-source YouTube extractor) as fallback for when
#      YouTube blocks us at the yt-dlp layer
# ─────────────────────────────────────────────────────────────────────

def _download_url_to(url: str, out: Path) -> None:
    errors: list[str] = []
    for name, fn in (("yt-dlp", _yt_dlp_download), ("cobalt", _cobalt_download)):
        try:
            print(f"[dl] trying {name} for {url[:80]}")
            fn(url, out)
            if out.exists() and out.stat().st_size > 0:
                print(f"[dl] {name} succeeded · size={out.stat().st_size // 1024} KB")
                return
            errors.append(f"{name}: produced empty file")
        except Exception as e:
            msg = f"{name}: {type(e).__name__}: {e}"
            print(f"[dl] {msg}")
            errors.append(msg)
    raise RuntimeError("All download strategies failed:\n  " + "\n  ".join(errors))


def _yt_dlp_download(url: str, out: Path) -> None:
    args = [
        "yt-dlp",
        "--extractor-args",
        "youtube:player_client=default,mweb,web_creator,tv_embedded,ios,web_safari",
        "--user-agent",
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 "
        "(KHTML, like Gecko) Version/17.5 Safari/605.1.15",
        # Enable the EJS challenge solver — needed to bypass YouTube's newer
        # JS challenges. Uses the deno runtime we installed in the image.
        "--no-check-certificate",
        "--retries", "3",
        "-f",
        "bestvideo[ext=mp4][height<=720]+bestaudio[ext=m4a]/best[ext=mp4]/best",
        "--merge-output-format", "mp4",
        "-o", str(out),
    ]

    # Dump every relevant env var so we can see what Modal actually gave us.
    all_env_keys = sorted(k for k in os.environ if "PROXY" in k.upper() or "YT" in k.upper())
    print(f"[env-dbg] proxy-ish keys visible: {all_env_keys}", flush=True)
    raw = os.environ.get("YT_DLP_PROXY", "")
    print(f"[env-dbg] YT_DLP_PROXY raw len={len(raw)} repr={raw[:8]!r}...", flush=True)

    proxy = raw.strip()
    if proxy:
        args.extend(["--proxy", proxy])
        host = proxy.split("@")[-1] if "@" in proxy else proxy
        print(f"[dl] yt-dlp via proxy: {host}", flush=True)
    else:
        print("[dl] yt-dlp DIRECT (no YT_DLP_PROXY set — proxy env missing!)", flush=True)

    args.append(url)

    # Capture stderr so we see why yt-dlp actually failed (bot check vs proxy vs
    # something else)
    result = subprocess.run(
        args,
        capture_output=True,
        text=True,
        timeout=600,
    )
    if result.returncode != 0:
        # Print the last stderr lines so we can see what really happened
        stderr_tail = "\n".join(result.stderr.strip().splitlines()[-15:])
        print(f"[dl] yt-dlp stderr tail:\n{stderr_tail}", flush=True)
        raise subprocess.CalledProcessError(
            result.returncode, args, result.stdout, result.stderr
        )


_YTDLP_UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 "
    "(KHTML, like Gecko) Version/17.5 Safari/605.1.15"
)


def _yt_dlp_base_args() -> list[str]:
    return [
        "yt-dlp",
        # Player client fanout, updated per YouTube's latest PO
        # Token / SABR-only tightening:
        # - web_safari: often bypasses the PO Token check right now
        # - default: latest yt-dlp resolves PO Token internally for
        #   this client on modern builds
        # - tv (Roku): used to be reliable, still sometimes works
        # - ios / mweb / web_creator: last-ditch attempts
        # `formats=missing_pot` tells yt-dlp to accept formats even
        # when it can't fetch a PO Token — some clients serve
        # playable streams anyway; without this flag they'd get
        # filtered out and we'd 403.
        "--extractor-args",
        "youtube:player_client=web_safari,default,tv,ios,mweb,web_creator;formats=missing_pot",
        "--user-agent", _YTDLP_UA,
        "--no-check-certificate",
        # The residential proxy drops tunnels now and then (502s, read
        # timeouts). Ride those out instead of failing the render.
        "--retries", "10",
        "--fragment-retries", "10",
        "--socket-timeout", "30",
    ]


def _yt_dlp_run(args: list[str], url: str, timeout: int = 600) -> None:
    """Run yt-dlp with proxy attached (if set) and stderr captured.
    Raises RuntimeError whose message CONTAINS the actual yt-dlp stderr
    so the failure reason bubbles up to the UI instead of a wall of
    argv."""
    proxy = os.environ.get("YT_DLP_PROXY", "").strip()
    full = list(args)
    if proxy:
        full.extend(["--proxy", proxy])
    full.append(url)
    result = subprocess.run(full, capture_output=True, text=True, timeout=timeout)
    if result.returncode != 0:
        tail = "\n".join(result.stderr.strip().splitlines()[-20:])
        print(f"[dl] yt-dlp stderr tail:\n{tail}", flush=True)
        # Pick the last non-empty stderr line as the human-readable reason
        # so the error_message column shows the real problem.
        reason_lines = [
            ln for ln in result.stderr.strip().splitlines() if ln.strip()
        ]
        reason = reason_lines[-1] if reason_lines else "yt-dlp exited non-zero"
        raise RuntimeError(f"yt-dlp failed: {reason}")


def _yt_dlp_metadata(url: str) -> dict | None:
    """Fetch video metadata (title, description, uploader, channel,
    chapters) without downloading the media itself. One cheap request
    through the YouTube extractor — no video bandwidth, just the info
    endpoint. Returns a dict with the useful fields, or None if the
    pull fails for any reason (we don't want metadata to block
    analyze — the main audio pull is the critical path)."""
    args = _yt_dlp_base_args() + [
        "--skip-download",
        "--dump-single-json",
        "--no-warnings",
    ]
    try:
        result = _yt_dlp_run_capture(args, url, timeout=120)
    except Exception as e:
        print(f"[meta] yt-dlp metadata fetch failed (non-fatal): {e}", flush=True)
        return None
    try:
        info = json.loads(result)
    except Exception as e:
        print(f"[meta] JSON parse failed (non-fatal): {e}", flush=True)
        return None
    meta: dict = {}
    for key in ("title", "description", "uploader", "channel", "uploader_id"):
        v = info.get(key)
        if isinstance(v, str) and v.strip():
            meta[key] = v.strip()
    chapters = info.get("chapters")
    if isinstance(chapters, list) and chapters:
        meta["chapters"] = [
            {"title": c.get("title"), "start": c.get("start_time")}
            for c in chapters
            if isinstance(c, dict) and isinstance(c.get("title"), str)
        ]
    print(
        f"[meta] title={meta.get('title', '?')[:60]!r} · "
        f"channel={meta.get('channel', '?')[:40]!r} · "
        f"desc={len(meta.get('description', ''))} chars · "
        f"chapters={len(meta.get('chapters', []))}",
        flush=True,
    )
    return meta or None


def _yt_dlp_run_capture(
    args: list[str], url: str, timeout: int = 120,
) -> str:
    """Like _yt_dlp_run but returns stdout instead of just raising on
    failure. Used for metadata JSON dumps that we need to parse."""
    env = os.environ.copy()
    proxy = os.environ.get("YT_DLP_PROXY", "").strip()
    if proxy:
        env.setdefault("YT_DLP_PROXY", proxy)
        args = args + ["--proxy", proxy]
    result = subprocess.run(
        [*args, url],
        env=env,
        capture_output=True,
        text=True,
        timeout=timeout,
    )
    if result.returncode != 0:
        tail = "\n".join(result.stderr.strip().splitlines()[-5:])
        raise RuntimeError(f"yt-dlp exited {result.returncode}: {tail}")
    return result.stdout


def _yt_dlp_video_full(url: str, out: Path) -> None:
    """Pull the full video at up to 1080p (video + audio merged to mp4).
    Used once per project at first-render time; subsequent renders
    cache-hit on the Volume. Timeout is generous (30 min) because a
    2hr podcast through a residential proxy can take 10-15 min and
    we never want to bail just-before-done."""
    args = _yt_dlp_base_args() + [
        "-f",
        # Same hardened waterfall as _yt_dlp_segment — audio-only can
        # never win because every fallback carries [vcodec!=none].
        # Plain HTTPS DASH H.264 first. Without the protocol filter,
        # yt-dlp picks YouTube's "Premium" 1080p HLS stream (format 616):
        # ~3x the bytes, fetched in tiny fragments, so a 42-min episode
        # took 45+ min and ~1.6 GB of paid proxy bandwidth.
        "bestvideo[height<=1080][vcodec^=avc1][protocol=https]+bestaudio[ext=m4a][protocol=https]/"
        "bestvideo[height<=1080][protocol=https]+bestaudio[protocol=https]/"
        "bestvideo[ext=mp4][height<=1080]+bestaudio[ext=m4a]/"
        "bestvideo[height<=1080]+bestaudio/"
        "best[ext=mp4][vcodec!=none][acodec!=none]/"
        "best[vcodec!=none]",
        "--merge-output-format", "mp4",
        "-o", str(out),
    ]
    print(f"[dl] yt-dlp FULL VIDEO → {out.name} (may take 5-15 min)", flush=True)
    # Whole-run retries resume the .part files (same output path), so a
    # dropped proxy tunnel costs a reconnect, not the bytes so far. Each
    # retry also gets a fresh residential IP.
    attempts = 4
    for i in range(1, attempts + 1):
        try:
            _yt_dlp_run(args, url, timeout=30 * 60)
            return
        except (RuntimeError, subprocess.TimeoutExpired) as e:
            if i == attempts:
                raise
            print(f"[dl] full video attempt {i} failed ({e}); resuming", flush=True)
            time.sleep(5 * i)


def _yt_dlp_audio_only(url: str, out: Path) -> None:
    """Analyze-time pull: audio-only. Prefer m4a but accept any audio
    container yt-dlp finds — some YouTube videos only expose webm/opus
    audio, and a hard 'm4a only' filter fails on those. Whatever we
    get, ffmpeg re-encodes to 16k mono wav for whisper anyway, so the
    container doesn't matter downstream."""
    args = _yt_dlp_base_args() + [
        # m4a first (smallest for a long podcast), then anything with an
        # audio-only stream, then any format as a last resort so we
        # never die from format-selection alone.
        "-f", "bestaudio[ext=m4a]/bestaudio/best",
        "-o", str(out),
    ]
    print(f"[dl] yt-dlp AUDIO-ONLY → {out.name}", flush=True)
    # 20min timeout: a 2hr podcast's audio through a flaky residential
    # proxy has legitimately taken 10+ min. The old 10min default was
    # firing on real-world long podcasts (see analyze FAILED logs).
    _yt_dlp_run(args, url, timeout=20 * 60)


def _yt_dlp_segment(url: str, start_s: float, end_s: float, out: Path) -> None:
    """Render-time pull: just the [start_s, end_s] window at true 1080p.
    --force-keyframes-at-cuts re-encodes the boundaries so the resulting
    mp4 starts exactly at start_s (relative time 0). Downstream code can
    treat it as an already-cut segment.

    Format selector is hardened against the audio-only fallback bug: on
    some YouTube videos the top-tier `bestvideo+bestaudio` merge fails
    (PO Token / extractor regression), and the old `best[ext=mp4]/best`
    fallback would silently pick an audio-only m4a — the user then got
    a "video" file with no picture. Every tier below the preferred
    merge now carries a `[vcodec!=none]` guard so audio-only can NEVER
    be the winning format for a render. If every tier fails, yt-dlp
    errors out loudly instead."""
    section = f"*{start_s:.2f}-{end_s:.2f}"
    base = _yt_dlp_base_args() + [
        "--download-sections", section,
        "--force-keyframes-at-cuts",
        "-f",
        # Preferred: 1080p mp4 video + m4a audio, merged.
        "bestvideo[ext=mp4][height<=1080]+bestaudio[ext=m4a]/"
        # Second: any video + any audio (webm/opus if that's all YT serves).
        "bestvideo[height<=1080]+bestaudio/"
        # Third: a progressive mp4 that has BOTH streams in one file.
        "best[ext=mp4][vcodec!=none][acodec!=none]/"
        # Fourth: any single file with a video stream.
        "best[vcodec!=none]",
        "--merge-output-format", "mp4",
        "-o", str(out),
    ]
    expected_s = end_s - start_s
    # One retry pass. `--download-sections` on long YouTube videos
    # occasionally truncates on a fragment boundary (flaky proxy
    # connection, extractor hiccup) and hands us a clip that's seconds
    # instead of minutes. Retrying rotates the residential proxy IP
    # and almost always picks up a clean download. On second failure
    # we raise loud instead of shipping a broken clip.
    last_got: float | None = None
    for attempt in range(2):
        if out.exists():
            out.unlink()
        print(
            f"[dl] yt-dlp SEGMENT {section} → {out.name} "
            f"(attempt {attempt + 1}/2, expected {expected_s:.1f}s)",
            flush=True,
        )
        _yt_dlp_run(list(base), url)
        if not _probe_has_video(out):
            print("[dl] no video stream in downloaded segment", flush=True)
            continue
        try:
            got = _probe_duration(out)
        except Exception as e:
            print(f"[dl] duration probe failed: {e}", flush=True)
            continue
        last_got = got
        # Allow ±2s tolerance at the HIGH end (keyframe padding) and
        # require at least 90% of expected at the LOW end. A clip that
        # is 23s when it should be 132s is a truncation, not a
        # rounding error.
        if got >= max(5.0, expected_s * 0.9):
            if attempt > 0:
                print(f"[dl] segment OK on retry ({got:.1f}s)", flush=True)
            return
        print(
            f"[dl] segment TRUNCATED · got {got:.1f}s of expected "
            f"{expected_s:.1f}s — retrying with fresh proxy IP",
            flush=True,
        )
    # Both attempts failed. Surface the truncation so the user sees
    # it in the UI and can re-render instead of getting a broken MP4.
    got_str = f"{last_got:.1f}" if last_got is not None else "0.0"
    raise RuntimeError(
        f"Segment download kept truncating "
        f"(got {got_str}s of {expected_s:.1f}s expected). This is "
        f"usually a flaky YouTube fragment download — hit Re-render "
        f"in a minute, the residential proxy rotates IPs and the "
        f"next try usually succeeds."
    )


def _probe_has_video(path: Path) -> bool:
    """Return True iff ffprobe sees at least one video stream in path.
    Guards every render against the audio-only-mp4 failure mode."""
    try:
        result = subprocess.run(
            [
                "ffprobe", "-v", "error",
                "-select_streams", "v",
                "-show_entries", "stream=codec_type",
                "-of", "default=noprint_wrappers=1:nokey=1",
                str(path),
            ],
            capture_output=True, text=True, check=True, timeout=30,
        )
        return "video" in result.stdout
    except Exception as e:
        print(f"[probe] has_video check failed: {e}", flush=True)
        return False


def _cobalt_download(url: str, out: Path) -> None:
    """Cobalt (cobalt.tools) is an open-source YouTube extractor that
    handles the bot-detection dance server-side and hands us a signed
    download URL. Works from cloud IPs where yt-dlp is blocked."""
    import urllib.request
    import urllib.error

    payload = json.dumps({
        "url": url,
        "videoQuality": "720",
        "audioFormat": "mp3",
        "downloadMode": "auto",
        "filenameStyle": "basic",
    }).encode("utf-8")

    req = urllib.request.Request(
        "https://api.cobalt.tools/",
        data=payload,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "Accept": "application/json",
            "User-Agent": "clip-engine/1.0",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            body = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"Cobalt HTTP {e.code}: {e.read()[:300].decode('utf-8', errors='replace')}")

    status = body.get("status")
    if status not in ("tunnel", "redirect"):
        raise RuntimeError(f"Cobalt refused: status={status} error={body.get('error', body)}")

    dl_url = body.get("url")
    if not dl_url:
        raise RuntimeError(f"Cobalt returned no URL: {body}")

    # Cobalt returns a URL; stream it to disk
    with urllib.request.urlopen(dl_url, timeout=600) as resp:
        with open(out, "wb") as f:
            while True:
                chunk = resp.read(1024 * 1024)
                if not chunk:
                    break
                f.write(chunk)


def _download_from_uploads(sb, ref: str, tmpdir: Path) -> Path:
    ext = ref.rsplit(".", 1)[-1] if "." in ref else "mp4"
    out = tmpdir / f"source.{ext}"
    data = sb.storage.from_("uploads").download(ref)
    out.write_bytes(data)
    return out


# ─────────────────────────────────────────────────────────────────────
# Supabase Storage upload with automatic TUS fallback for large files.
#
# Supabase's single-shot POST /object endpoint caps at 50MB on the
# free tier. For anything bigger we use their TUS resumable endpoint,
# which chunks the transfer and has no practical size limit.
# ─────────────────────────────────────────────────────────────────────

_SINGLE_SHOT_MAX = 45 * 1024 * 1024  # 45MB — leave headroom under the 50MB cap
_TUS_CHUNK = 6 * 1024 * 1024         # 6MB per PATCH


def _upload_supabase(
    sb,
    bucket: str,
    storage_path: str,
    file_path: Path,
    content_type: str,
) -> None:
    size = file_path.stat().st_size
    size_mb = size / (1024 * 1024)

    if size <= _SINGLE_SHOT_MAX:
        print(f"[upload] direct · {size_mb:.1f} MB → {bucket}/{storage_path}", flush=True)
        with open(file_path, "rb") as f:
            sb.storage.from_(bucket).upload(
                storage_path,
                f.read(),
                file_options={"content-type": content_type, "upsert": "true"},
            )
        return

    print(f"[upload] TUS resumable · {size_mb:.1f} MB → {bucket}/{storage_path}", flush=True)
    _tus_upload(bucket, storage_path, file_path, content_type)


def _tus_upload(
    bucket: str,
    storage_path: str,
    file_path: Path,
    content_type: str,
) -> None:
    import base64
    import httpx

    supabase_url = os.environ["SUPABASE_URL"].strip().rstrip("/")
    key = os.environ["SUPABASE_SERVICE_ROLE_KEY"].strip()
    endpoint = f"{supabase_url}/storage/v1/upload/resumable"
    file_size = file_path.stat().st_size

    # TUS metadata is a comma-separated list of "key <base64(value)>"
    metadata_pairs = {
        "bucketName": bucket,
        "objectName": storage_path,
        "contentType": content_type,
        "cacheControl": "3600",
    }
    metadata = ",".join(
        f"{k} {base64.b64encode(v.encode()).decode()}"
        for k, v in metadata_pairs.items()
    )

    with httpx.Client(timeout=600.0) as client:
        # 1. Create the upload
        create_r = client.post(
            endpoint,
            headers={
                "Authorization": f"Bearer {key}",
                "apikey": key,
                "X-Upsert": "true",
                "Tus-Resumable": "1.0.0",
                "Upload-Length": str(file_size),
                "Upload-Metadata": metadata,
            },
        )
        if create_r.status_code not in (200, 201):
            raise RuntimeError(
                f"TUS create failed: {create_r.status_code} {create_r.text[:400]}"
            )
        upload_url = create_r.headers.get("Location")
        if not upload_url:
            raise RuntimeError("TUS create returned no Location header")

        # 2. PATCH the file in chunks
        offset = 0
        with open(file_path, "rb") as f:
            while offset < file_size:
                chunk = f.read(_TUS_CHUNK)
                if not chunk:
                    break
                r = client.patch(
                    upload_url,
                    headers={
                        "Authorization": f"Bearer {key}",
                        "apikey": key,
                        "Tus-Resumable": "1.0.0",
                        "Upload-Offset": str(offset),
                        "Content-Type": "application/offset+octet-stream",
                    },
                    content=chunk,
                )
                if r.status_code not in (200, 204):
                    raise RuntimeError(
                        f"TUS PATCH failed at offset {offset}: "
                        f"{r.status_code} {r.text[:400]}"
                    )
                offset += len(chunk)
        print(f"[tus] uploaded {offset // (1024 * 1024)} MB", flush=True)


def _probe_duration(path: Path) -> float:
    result = subprocess.run(
        [
            "ffprobe", "-v", "error", "-show_entries", "format=duration",
            "-of", "default=noprint_wrappers=1:nokey=1", str(path),
        ],
        capture_output=True, text=True, check=True,
    )
    return float(result.stdout.strip())


def _extract_poster_data_url(
    source: Path, duration_secs: float, tmpdir: Path
) -> str | None:
    """Grab a single frame ~10% into the video and return it as a
    JPEG data URL (~20-40KB). Used for upload projects so the
    dashboard tile shows real content instead of a gradient. Best-
    effort — returns None if ffmpeg fails or the file isn't
    actually a video (e.g. audio-only .m4a came through)."""
    try:
        target_s = max(1.0, min(duration_secs * 0.1, 30.0))
        out = tmpdir / "poster.jpg"
        subprocess.run(
            [
                "ffmpeg", "-hide_banner", "-loglevel", "error",
                "-ss", f"{target_s:.2f}",
                "-i", str(source),
                "-frames:v", "1",
                "-vf", "scale=640:-2",
                "-q:v", "5",  # jpeg quality 2 (best) - 31 (worst); 5 ≈ 75%
                "-y", str(out),
            ],
            check=True,
            timeout=30,
        )
        if not out.exists() or out.stat().st_size == 0:
            return None
        import base64
        data = out.read_bytes()
        # Sanity cap: refuse anything absurdly large; JPEG @ 640w
        # should be well under 200KB.
        if len(data) > 512 * 1024:
            return None
        return "data:image/jpeg;base64," + base64.b64encode(data).decode("ascii")
    except Exception as e:
        print(f"[poster] extraction failed (non-fatal): {e}", flush=True)
        return None


# ─────────────────────────────────────────────────────────────────────
# Whisper
# ─────────────────────────────────────────────────────────────────────

def _transcribe_full_cached(
    project_id: str,
    source: Path,
    tmpdir: Path,
    duration_s: float | None = None,
    on_progress: Callable[[float], None] | None = None,
) -> tuple[list[dict], list[dict]]:
    """_transcribe_full, cached on the Volume per project. The source
    (and so the transcript) never changes for a project, so a retry or
    Re-analyze after a downstream failure skips the whisper pass."""
    cache_path = Path(CACHE_MOUNT) / "transcripts" / f"{project_id}.json"
    try:
        if cache_path.exists():
            cached = json.loads(cache_path.read_text())
            if cached.get("words"):
                print(f"[cache] TRANSCRIPT HIT · {len(cached['words'])} words", flush=True)
                if on_progress:
                    on_progress(1.0)
                return cached["segments"], cached["words"]
    except Exception as e:
        print(f"[cache] transcript read failed (non-fatal): {e}", flush=True)

    segments, words = _transcribe_full(
        source, tmpdir, duration_s=duration_s, on_progress=on_progress,
    )
    try:
        cache_path.parent.mkdir(parents=True, exist_ok=True)
        cache_path.write_text(json.dumps({"segments": segments, "words": words}))
        source_cache.commit()
        print("[cache] TRANSCRIPT SAVED", flush=True)
    except Exception as e:
        print(f"[cache] transcript save failed (non-fatal): {e}", flush=True)
    return segments, words


def _transcribe_full(
    source: Path,
    tmpdir: Path,
    duration_s: float | None = None,
    on_progress: Callable[[float], None] | None = None,
) -> tuple[list[dict], list[dict]]:
    """Whole-video transcript. Returns:
       - a list of {start, end, text} whisper segments
       - a list of {text, start, end} words (word-level timestamps),
         used to build numbered sentences for Claude and to snap cut
         points to real pauses.
       If on_progress is given, calls it with a float in [0, 1] each
       time a new whisper segment arrives — used to drive the live
       stage bar during a long transcribe."""
    from faster_whisper import WhisperModel

    wav = tmpdir / "full.wav"
    subprocess.run(
        [
            "ffmpeg", "-hide_banner", "-loglevel", "error",
            "-i", str(source), "-ar", "16000", "-ac", "1",
            "-c:a", "pcm_s16le", str(wav), "-y",
        ],
        check=True,
    )

    model = WhisperModel("medium.en", device="cuda", compute_type="float16")
    segments, info = model.transcribe(
        str(wav),
        beam_size=5,
        word_timestamps=True,
        vad_filter=True,
        vad_parameters={"min_silence_duration_ms": 500},
    )

    total_dur = duration_s or float(getattr(info, "duration", 0.0) or 0.0)

    seg_list: list[dict] = []
    words: list[dict] = []
    last_pct_report = -1.0
    for seg in segments:
        text = seg.text.strip()
        if text:
            seg_list.append({
                "start": float(seg.start),
                "end": float(seg.end),
                "text": text,
            })
            for w in (seg.words or []):
                wt = w.word.strip()
                if wt:
                    words.append({"text": wt, "start": float(w.start), "end": float(w.end)})
        if on_progress and total_dur > 0:
            pct = max(0.0, min(1.0, float(seg.end) / total_dur))
            # Throttle: only report on ~2% jumps to avoid DB thrash.
            if pct - last_pct_report >= 0.02:
                try:
                    on_progress(pct)
                    last_pct_report = pct
                except Exception:
                    pass
    if on_progress:
        try:
            on_progress(1.0)
        except Exception:
            pass
    return seg_list, words


def _slice_transcript_segments(
    segments: list[dict], start_s: float, end_s: float
) -> list[dict]:
    """Pick whisper segments that overlap [start_s, end_s] and
    normalize their times to be relative to the clip (start=0 at
    clip start). Used to drive the candidate preview's live
    captions."""
    out: list[dict] = []
    for s in segments:
        # Overlap check — we want anything whose midpoint or a good
        # chunk sits inside the range.
        if s["end"] <= start_s or s["start"] >= end_s:
            continue
        clipped_start = max(0.0, s["start"] - start_s)
        clipped_end = max(clipped_start + 0.1, min(s["end"] - start_s, end_s - start_s))
        out.append({
            "start": round(clipped_start, 3),
            "end": round(clipped_end, 3),
            "text": s["text"],
        })
    return out


def _transcribe_words(video_path: Path, tmpdir: Path) -> list[dict]:
    """Extract audio + faster-whisper with word timestamps for captions."""
    from faster_whisper import WhisperModel

    wav = tmpdir / "clip.wav"
    subprocess.run(
        [
            "ffmpeg", "-hide_banner", "-loglevel", "error",
            "-i", str(video_path), "-ar", "16000", "-ac", "1",
            "-c:a", "pcm_s16le", str(wav), "-y",
        ],
        check=True,
    )

    model = WhisperModel("medium.en", device="cuda", compute_type="float16")
    segments, _info = model.transcribe(
        str(wav),
        beam_size=5,
        word_timestamps=True,
        vad_filter=True,
    )

    words: list[dict] = []
    for seg in segments:
        for w in (seg.words or []):
            text = w.word.strip()
            if not text:
                continue
            words.append({"text": text, "start": float(w.start), "end": float(w.end)})
    return words


# ─────────────────────────────────────────────────────────────────────
# Claude
# ─────────────────────────────────────────────────────────────────────

def _format_speakers(speakers: Any) -> str | None:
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


CLAUDE_MODEL = "claude-sonnet-4-5"


def _ask_claude_json(system: str, user: str, max_tokens: int) -> Any:
    """Small JSON-returning call used by the per-clip boundary and
    verification passes (worker/clipping.py)."""
    from anthropic import Anthropic

    client = Anthropic(max_retries=4)
    msg = client.messages.create(
        model=CLAUDE_MODEL,
        max_tokens=max_tokens,
        system=system,
        messages=[{"role": "user", "content": user}],
    )
    text = "".join(b.text for b in msg.content if b.type == "text")
    return clipping.parse_json_loose(text)


def _user_taste(sb, user_id: str, project_id: str) -> dict | None:
    """The user's own picks as few-shot taste examples: up to 25 clips
    they rendered (newest first) and up to 15 they skipped, taken from
    episodes where they rendered something (so a skip was a real
    choice). Never blocks analyze."""
    try:
        rows = (
            sb.table("clips")
            .select("project_id, title, pull_quote, speaker_label, render_status, selected, created_at")
            .eq("user_id", user_id)
            .neq("project_id", project_id)
            .order("created_at", desc=True)
            .limit(600)
            .execute()
            .data
            or []
        )
    except Exception as e:
        print(f"[taste] lookup failed (non-fatal): {e}", flush=True)
        return None

    def line(r: dict) -> str:
        who = f"{r['speaker_label']}: " if r.get("speaker_label") else ""
        q = (r.get("pull_quote") or "").strip()
        q = f' ("{q[:140]}")' if q else ""
        return f"{who}{r.get('title') or ''}{q}"

    liked = [r for r in rows if r.get("render_status") == "done"]
    chosen_projects = {r["project_id"] for r in liked}
    skipped = [
        r for r in rows
        if r["project_id"] in chosen_projects
        and r.get("render_status") != "done" and not r.get("selected")
    ]
    # Spread skips across episodes instead of 15 from one.
    skipped = skipped[::max(1, len(skipped) // 15)][:15]
    if not liked:
        return None
    print(f"[taste] {len(liked[:25])} rendered + {len(skipped)} skipped examples", flush=True)
    return {"liked": [line(r) for r in liked[:25]], "skipped": [line(r) for r in skipped]}


def _call_claude(
    transcript: str,
    speakers_note: str | None,
    episode_title: str | None = None,
    source_url: str | None = None,
    video_description: str | None = None,
    video_uploader: str | None = None,
    video_chapters: list[dict] | None = None,
    length_pref: str | None = None,
    stash_key: str | None = None,
    taste: dict | None = None,
) -> tuple[str | None, list[dict]]:
    """Returns (project_title, clips). project_title may be None if
    Claude returned the older array-only shape.

    stash_key: if parsing a response fails, the raw tool input is saved
    to the Volume under this key, and the next analyze retries parsing
    it before paying for a new Claude call."""
    from anthropic import Anthropic

    stash = Path(f"/cache/claude_failed/{stash_key}.json") if stash_key else None
    if stash and stash.exists():
        try:
            out = _parse_clips_input(json.loads(stash.read_text()))
            print(f"[claude] recovered previous unparsed response from stash", flush=True)
            stash.unlink()
            source_cache.commit()
            return out
        except Exception as e:
            print(f"[claude] stash still unparseable ({e}); calling Claude", flush=True)

    client = Anthropic(max_retries=4)
    # Forced tool call instead of free-text JSON: the API hands back
    # tool input already parsed, so a raw `"` inside caption_x can't
    # break the JSON. (The old text path fell back to json_repair,
    # which silently cut every caption off at its first quote.)
    # Streamed because a long podcast's clips can run past what a
    # non-streaming request allows before the HTTP timeout.
    with client.messages.stream(
        model=CLAUDE_MODEL,
        max_tokens=64000,
        system=SYSTEM_PROMPT,
        tools=[CLIPS_TOOL],
        tool_choice={"type": "tool", "name": CLIPS_TOOL["name"]},
        messages=[
            {
                "role": "user",
                "content": user_message(
                    transcript,
                    speakers_note,
                    episode_title=episode_title,
                    source_url=source_url,
                    video_description=video_description,
                    video_uploader=video_uploader,
                    video_chapters=video_chapters,
                    length_pref=length_pref,
                    taste=taste,
                ),
            }
        ],
    ) as stream:
        msg = stream.get_final_message()

    print(
        f"[claude] stop_reason={msg.stop_reason} "
        f"output_tokens={msg.usage.output_tokens}",
        flush=True,
    )
    # A cut-off tool call carries partial input — fail loudly rather
    # than store half the clips / half a caption.
    if msg.stop_reason == "max_tokens":
        raise RuntimeError(
            f"Claude hit max_tokens ({msg.usage.output_tokens} output tokens) "
            "before finishing the clip list."
        )
    call = next((b for b in msg.content if b.type == "tool_use"), None)
    if call is None:
        raise RuntimeError(
            f"Claude didn't call {CLIPS_TOOL['name']} (stop_reason={msg.stop_reason})."
        )
    data = call.input if isinstance(call.input, dict) else {}
    try:
        return _parse_clips_input(data)
    except Exception:
        if stash:
            stash.parent.mkdir(parents=True, exist_ok=True)
            stash.write_text(json.dumps(data))
            source_cache.commit()
            print(f"[claude] saved unparsed response to {stash}", flush=True)
        raise


def _parse_clips_input(data: dict) -> tuple[str | None, list[dict]]:
    # Even with strict tool use, Sonnet 4.5 sometimes sends the big
    # nested clips array as a JSON-encoded *string*. Decode it leniently
    # (see _decode_if_str) and validate every clip's shape.
    clips = _decode_if_str(data.get("clips"))
    if isinstance(clips, dict) and isinstance(clips.get("clips"), list):
        clips = clips["clips"]
    if isinstance(clips, list):
        clips = [_decode_if_str(c) for c in clips]
    if not isinstance(clips, list) or not all(isinstance(c, dict) for c in clips):
        err = getattr(_decode_if_str, "last_error", None)
        raise RuntimeError(
            f"Tool input has no clips array (decode error: {err}): {str(data)[:300]}"
        )
    for c in clips:
        for k in ("start_id", "end_id"):
            if isinstance(c.get(k), str) and c[k].strip().lstrip("S").isdigit():
                c[k] = int(c[k].strip().lstrip("S"))
    title = data.get("project_title")
    title = title.strip() or None if isinstance(title, str) else None
    return title, clips


def _decode_if_str(v: Any) -> Any:
    """Decode a JSON-encoded string, tolerating what the model actually
    emits: raw newlines/tabs inside strings (strict=False), JS-style \\'
    escapes, and trailing junk after the array. Never json_repair — it
    silently truncates captions at stray quotes."""
    if not isinstance(v, str):
        return v
    t = v.strip()
    if not t or t[0] not in "[{":
        return v
    dec = json.JSONDecoder(strict=False)
    last = None
    for cand in (t, t.replace("\\'", "'")):
        try:
            obj, _end = dec.raw_decode(cand)
            return obj
        except json.JSONDecodeError as e:
            last = f"{e.msg} at char {e.pos}: {cand[max(0, e.pos - 60):e.pos + 60]!r}"
    _decode_if_str.last_error = last
    print(f"[claude] could not decode string field: {last}", flush=True)
    return v


# Mirrors the JSON shape SYSTEM_PROMPT describes; Claude fills it as
# tool input so the API (not us) guarantees well-formed JSON.
CLIPS_TOOL = {
    "name": "submit_clips",
    "description": (
        "Submit the episode title and every clip-worthy passage, in "
        "chronological order, following the system prompt's rules."
    ),
    # strict: the API enforces this schema, so clips always arrives as
    # a real array (without it Sonnet 4.5 often sent the whole array as
    # one JSON-encoded string, with unescaped quotes from captions).
    "strict": True,
    "input_schema": {
        "type": "object",
        "properties": {
            "project_title": {"type": "string"},
            "clips": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "title": {"type": "string"},
                        "start_id": {"type": "integer"},
                        "end_id": {"type": "integer"},
                        "speaker": {"type": "string"},
                        "pull_quote": {"type": "string"},
                        "transcript_excerpt": {"type": "string"},
                        "strength": {"type": "integer"},
                    },
                    "required": [
                        "title", "start_id", "end_id", "speaker",
                        "pull_quote", "transcript_excerpt", "strength",
                    ],
                    "additionalProperties": False,
                },
            },
        },
        "required": ["project_title", "clips"],
        "additionalProperties": False,
    },
}


def _clamp_score(v: Any) -> int | None:
    try:
        n = int(v)
    except (TypeError, ValueError):
        return None
    return max(1, min(5, n))


def _clip_sentences(c: dict, sentences: list[dict]) -> list[dict]:
    clip_sents = [dict(s) for s in sentences[c["start_id"] : c["end_id"] + 1]]
    if c.get("opening_text") and clip_sents:
        # Leading "So/And/But" was cut at the word level.
        clip_sents[0]["text"] = c["opening_text"]
        clip_sents[0]["start"] = float(c["start_seconds"])
    return clip_sents


CAPTION_SEARCH_MAX_USES = 1  # search results dominate input tokens


def _write_caption(
    clip_transcript: str,
    *,
    speaker: str | None = None,
    clip_title: str | None = None,
    pull_quote: str | None = None,
    episode_title: str | None = None,
    channel: str | None = None,
    speakers_note: str | None = None,
    video_description: str | None = None,
    source_url: str | None = None,
) -> dict:
    """One clip -> {caption_x, caption_hooks, caption_notes} following
    the caption guide (caption_prompt.py). Claude may run a few web
    searches (context, credentials, one new fact) before calling
    submit_caption. Falls back to no search if the org can't use it."""
    from anthropic import Anthropic, BadRequestError
    from caption_prompt import CAPTION_SYSTEM, SUBMIT_CAPTION_TOOL, caption_user_message

    client = Anthropic(max_retries=4)
    user = caption_user_message(
        clip_transcript=clip_transcript,
        today=datetime.now(timezone.utc).strftime("%B %d, %Y"),
        speaker=speaker, clip_title=clip_title, pull_quote=pull_quote,
        episode_title=episode_title, channel=channel,
        speakers_note=speakers_note, video_description=video_description,
        source_url=source_url,
    )
    search_tool = {
        "type": "web_search_20250305", "name": "web_search",
        "max_uses": CAPTION_SEARCH_MAX_USES,
    }
    tools: list[dict] = [search_tool, SUBMIT_CAPTION_TOOL]
    messages: list[dict] = [{"role": "user", "content": user}]
    no_search_note = None
    call = None
    for attempt in range(6):
        forced = attempt >= 4 or len(tools) == 1
        kwargs: dict = dict(
            model=CLAUDE_MODEL, max_tokens=8000,
            # The guide is identical on every call: cache it.
            system=[{"type": "text", "text": CAPTION_SYSTEM,
                     "cache_control": {"type": "ephemeral"}}],
            tools=tools, messages=messages,
        )
        if forced:
            kwargs["tool_choice"] = {"type": "tool", "name": SUBMIT_CAPTION_TOOL["name"]}
        try:
            msg = client.messages.create(**kwargs)
        except BadRequestError as e:
            if "web_search" in str(e) and len(tools) == 2:
                print(f"[caption] web search unavailable ({str(e)[:160]}); writing without research", flush=True)
                tools = [SUBMIT_CAPTION_TOOL]
                no_search_note = "Written without web research (search unavailable); verify every credential and fact."
                messages = [{"role": "user", "content": user}]
                continue
            raise
        call = next(
            (b for b in msg.content
             if b.type == "tool_use" and b.name == SUBMIT_CAPTION_TOOL["name"]),
            None,
        )
        if call is not None:
            break
        if msg.stop_reason == "max_tokens":
            raise RuntimeError("caption writer hit max_tokens")
        messages.append({"role": "assistant", "content": msg.content})
        if msg.stop_reason != "pause_turn":
            # Finished without submitting: ask for the submission.
            messages.append({"role": "user", "content": "Now call submit_caption with the finished caption."})
            tools = [SUBMIT_CAPTION_TOOL] if attempt >= 2 else tools
    if call is None:
        raise RuntimeError("caption writer never called submit_caption")

    data = call.input if isinstance(call.input, dict) else {}
    caption = (data.get("caption") or "").strip()
    if not caption:
        raise RuntimeError("caption writer returned an empty caption")

    def _strs(v) -> list[str]:
        v = _decode_if_str(v)
        return [str(x).strip() for x in v if str(x).strip()] if isinstance(v, list) else []

    checks = _strs(data.get("checks"))
    if no_search_note:
        checks.insert(0, no_search_note)
    return {
        "caption_x": caption,
        "caption_hooks": _strs(data.get("hooks")) or None,
        "caption_notes": {"checks": checks, "sources": _strs(data.get("sources"))},
    }


def _rank_strengths(clips: list[dict]) -> None:
    """Turn Claude's grades into a ranking, in place. Order by its score
    (ties keep transcript order); the top 25% (at least 1) get 5, up to
    40% total get 4, everyone else is capped at 3. Never raises a score."""
    n = len(clips)
    if not n:
        return
    order = sorted(range(n), key=lambda i: -(_clamp_score(clips[i].get("strength")) or 0))
    fives = max(1, round(n * 0.25))
    fours = max(fives, round(n * 0.40))
    for rank, i in enumerate(order):
        cap = 5 if rank < fives else 4 if rank < fours else 3
        cur = _clamp_score(clips[i].get("strength"))
        if cur is not None:
            clips[i]["strength"] = min(cur, cap)


def _write_captions_for_clips(
    clips: list[dict], sentences: list[dict], *, log: Callable[[str], None],
    on_progress: Callable[[int, int], None] | None = None, **ctx,
) -> None:
    """Fill caption fields on each clip in place, a few at a time. A
    failed caption leaves the clip without one (Regenerate fixes it)
    rather than failing the whole analyze."""
    from concurrent.futures import ThreadPoolExecutor

    def one(c: dict) -> None:
        raw = " ".join(s["text"] for s in _clip_sentences(c, sentences)).strip()
        if not raw:
            return
        try:
            c.update(_write_caption(
                raw, speaker=c.get("speaker"), clip_title=c.get("title"),
                pull_quote=c.get("pull_quote"), **ctx,
            ))
            log(f"[caption] {c.get('title')!r}: {len(c['caption_x'].split())} words")
        except Exception as e:
            log(f"[caption] FAILED for {c.get('title')!r}: {type(e).__name__}: {e}")

    import threading

    lock = threading.Lock()
    finished = [0]

    def tracked(c: dict) -> None:
        one(c)
        with lock:
            finished[0] += 1
            n = finished[0]
        if on_progress:
            on_progress(n, len(clips))

    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(tracked, clips))


def _insert_clips(
    sb,
    project_id: str,
    user_id: str,
    clips: list[dict],
    sentences: list[dict],
) -> None:
    """Write refined clips. Boundaries were already decided by sentence
    id + boundary/verify passes + pause snapping (worker/clipping.py);
    this only checks fidelity (WARN-only) and builds the rows."""
    rows = []
    for idx, c in enumerate(clips, start=1):
        start_s = float(c["start_seconds"])
        end_s = float(c["end_seconds"])
        clip_sents = _clip_sentences(c, sentences)
        raw = " ".join(s["text"] for s in clip_sents).strip()

        pq = (c.get("pull_quote") or "").strip()
        if pq and raw:
            pq_key = _normalize_for_match(pq)[:40]
            if pq_key and pq_key not in _normalize_for_match(raw):
                print(
                    f"[fidelity] WARN · pull_quote not inside clip "
                    f"{start_s:.1f}-{end_s:.1f}: {pq[:120]!r}",
                    flush=True,
                )
        caption = (c.get("caption_x") or "").strip()
        if caption:
            ok, missing = _verify_caption_against_transcript(caption, raw)
            if not ok:
                print(
                    f"[fidelity] WARN · caption has {len(missing)} quote(s) "
                    f"not in clip. First: {missing[0][:120]!r}",
                    flush=True,
                )

        rows.append({
            "project_id": project_id,
            "user_id": user_id,
            "candidate_index": idx,
            "title": str(c.get("title", f"Clip {idx}"))[:200],
            "start_seconds": start_s,
            "end_seconds": end_s,
            "speaker_label": (c.get("speaker") or None),
            "transcript_excerpt": c.get("transcript_excerpt") or None,
            "pull_quote": c.get("pull_quote") or None,
            "caption_x": c.get("caption_x") or None,
            "caption_hooks": c.get("caption_hooks") or None,
            "score": _clamp_score(c.get("strength")),
            "caption_notes": c.get("caption_notes") or None,
            "transcript_raw": raw or None,
            # Sentence-level timings make the candidate preview's live
            # captions much tighter than 5-15s whisper segments.
            "transcript_segments": _slice_transcript_segments(clip_sents, start_s, end_s) or None,
            "aspect_ratio": "9:16",
            "boundary_flag": c.get("boundary_flag"),
            # Flagged clips are never pre-selected for render.
            "selected": False,
        })
    if not rows:
        return
    try:
        sb.table("clips").insert(rows).execute()
    except Exception as e:
        # Migration 0019 not applied yet: keep the captions, drop the
        # hook/check columns rather than lose the whole analyze.
        missing = [k for k in ("caption_hooks", "caption_notes", "score") if k in repr(e)]
        if not missing:
            raise
        print(f"[clips] columns missing ({missing}); inserting without them", flush=True)
        for r in rows:
            for k in missing:
                r.pop(k, None)
        sb.table("clips").insert(rows).execute()


def _normalize_for_match(s: str) -> str:
    """Lowercase, strip punctuation and collapse whitespace so
    "It's like a text box" ~= "its like a text box"."""
    import re
    s = s.lower()
    s = re.sub(r"[^\w\s]", " ", s)
    s = re.sub(r"\s+", " ", s)
    return s.strip()


def _extract_caption_quotes(text: str) -> list[str]:
    """Pull every double-quoted span out of a caption. Handles both
    straight (") and curly ("" "") quotes. Filters to spans long
    enough to be meaningful (>= 15 chars) so we don't false-positive
    on "the" or single-word quotes."""
    import re
    out: list[str] = []
    for m in re.finditer(r'"([^"]{15,})"', text):
        out.append(m.group(1))
    # Curly quotes U+201C / U+201D
    for m in re.finditer(r"“([^”]{15,})”", text):
        out.append(m.group(1))
    return out


def _verify_caption_against_transcript(
    caption: str, wider_transcript: str,
) -> tuple[bool, list[str]]:
    """Check every double-quoted phrase in caption_x against the
    widened transcript window. Returns (all_ok, missing_list) — the
    caller treats missing as a WARN signal, not a drop reason, since
    captions are editable in the UI."""
    quotes = _extract_caption_quotes(caption or "")
    if not quotes:
        return True, []
    hay = _normalize_for_match(wider_transcript)
    missing: list[str] = []
    for q in quotes:
        # First 30 chars of the normalized quote. Lenient enough
        # that minor paraphrases of the latter half still pass.
        key = _normalize_for_match(q)[:30]
        if key and key not in hay:
            missing.append(q)
    return len(missing) == 0, missing


# ─────────────────────────────────────────────────────────────────────
# ffmpeg render pipeline
# ─────────────────────────────────────────────────────────────────────

# Full 1080p output. Upload path uses TUS resumable when a file
# exceeds the ~45MB single-shot cap, so file size is no longer a
# render-quality constraint.
RATIO_DIMS = {
    "9:16": (1080, 1920),
    "1:1": (1080, 1080),
    "4:5": (1080, 1350),
    "16:9": (1920, 1080),
}


def _ffmpeg_cut(source: Path, start_s: float, end_s: float, out: Path) -> None:
    subprocess.run(
        [
            "ffmpeg", "-hide_banner", "-loglevel", "error",
            "-ss", f"{start_s:.3f}", "-to", f"{end_s:.3f}",
            "-i", str(source),
            "-c:v", "libx264", "-preset", "fast", "-crf", "23",
            "-c:a", "aac", "-b:a", "192k",
            "-movflags", "+faststart",
            "-y", str(out),
        ],
        check=True,
    )


def _ffmpeg_reframe(src: Path, out: Path, aspect: str) -> None:
    w, h = RATIO_DIMS.get(aspect, RATIO_DIMS["9:16"])
    # Scale so the frame COVERS both target dims (aspect preserved),
    # then crop the excess. Works whether source is bigger or smaller
    # than target — the old `scale=-1:H` variant blew up on sources
    # narrower than the target width because crop had nothing to trim.
    vf = f"scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h}"
    subprocess.run(
        [
            "ffmpeg", "-hide_banner", "-loglevel", "error",
            "-i", str(src),
            "-vf", vf,
            "-c:v", "libx264", "-preset", "fast", "-crf", "23",
            "-c:a", "copy",
            "-movflags", "+faststart",
            "-y", str(out),
        ],
        check=True,
    )


def _ffmpeg_burn_captions(src: Path, ass_path: Path, out: Path) -> None:
    # ffmpeg's ass= filter needs the path escaped
    escaped = str(ass_path).replace(":", r"\:").replace("'", r"\'")
    subprocess.run(
        [
            "ffmpeg", "-hide_banner", "-loglevel", "error",
            "-i", str(src),
            "-vf", f"ass={escaped}",
            # crf=22 at 1080p is visually indistinguishable from crf=20
            # on mobile / social feeds but ~30% smaller — keeps 60-90s
            # clips comfortably under any per-file bucket cap.
            "-c:v", "libx264", "-preset", "medium", "-crf", "22",
            "-c:a", "aac", "-b:a", "160k",
            "-movflags", "+faststart",
            "-y", str(out),
        ],
        check=True,
    )


# ─────────────────────────────────────────────────────────────────────
# Caption ASS generation
# ─────────────────────────────────────────────────────────────────────

# Alignment codes for ASS format:
#   1: bottom-left    2: bottom-center    3: bottom-right
#   4: middle-left    5: middle-center    6: middle-right
#   7: top-left       8: top-center       9: top-right
_POSITION_ALIGN = {"bottom": 2, "middle": 5, "top": 8}

# Font family → the actual name libass sees after fc-cache.
# "inter" falls back to Liberation Sans Bold — visually close, no
# extra install cost. Anton is downloaded during image build.
_FONT_MAP = {
    "anton": "Anton",
    "inter": "Liberation Sans",
    "sans": "DejaVu Sans",
    "sans-bold": "DejaVu Sans",  # bold flag flipped in style
    "liberation": "Liberation Sans",
}


def _hex_to_ass(hex_color: str, fallback: str = "&H00FFFFFF") -> str:
    """Convert #RRGGBB to ASS &H00BBGGRR (yes, reversed)."""
    if not hex_color:
        return fallback
    h = hex_color.lstrip("#").strip()
    if len(h) != 6:
        return fallback
    try:
        r, g, b = h[0:2], h[2:4], h[4:6]
        return f"&H00{b.upper()}{g.upper()}{r.upper()}"
    except Exception:
        return fallback


def _build_ass(
    words: list[dict],
    ass_path: Path,
    aspect: str,
    caption_style: dict | None = None,
) -> None:
    play_w, play_h = RATIO_DIMS.get(aspect, RATIO_DIMS["9:16"])
    style = caption_style or {}

    # Font family
    font_key = (style.get("font") or "anton").lower()
    fontname = _FONT_MAP.get(font_key, "Anton")
    is_bold = 1 if font_key in ("anton", "inter", "sans-bold") else 0

    # Font size: prefer explicit px @ 1080 reference; fall back to the
    # old S/M/L strings for projects rendered before we exposed pixels.
    # Presets bumped to match modern TikTok/Reels burn: the old "medium"
    # (~87px on 1920) was visibly small even on laptop.
    ref_h = 1920 if play_h >= play_w else 1080
    if "size_px" in style and style["size_px"] is not None:
        px_at_ref = int(style["size_px"])
    else:
        size_preset = (style.get("size") or "medium").lower()
        px_at_ref = {"small": 90, "medium": 120, "large": 160}.get(
            size_preset, 120
        )
    px_at_ref = max(40, min(320, px_at_ref))
    fontsize = int(px_at_ref * (play_h / ref_h))

    # Colors
    primary = _hex_to_ass(style.get("color_text"), "&H00FFFFFF")
    outline = _hex_to_ass(style.get("color_outline"), "&H00000000")

    # Position
    position = (style.get("position") or "bottom").lower()
    align = _POSITION_ALIGN.get(position, 2)
    if position == "middle":
        margin_v = 0
    else:
        margin_v = int(play_h * 0.10)

    # Chunking — smaller default (3) prevents multi-line wrap that
    # visually stacked before.
    words_per_chunk = int(style.get("words_per_chunk") or 3)
    words_per_chunk = max(1, min(6, words_per_chunk))

    header = (
        "[Script Info]\n"
        "ScriptType: v4.00+\n"
        f"PlayResX: {play_w}\n"
        f"PlayResY: {play_h}\n"
        "WrapStyle: 2\n"
        "ScaledBorderAndShadow: yes\n"
        "\n"
        "[V4+ Styles]\n"
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, "
        "Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, "
        "Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n"
        f"Style: Default,{fontname},{fontsize},{primary},&H000000FF,{outline},&H80000000,"
        f"{is_bold},0,0,0,100,100,0,0,1,4,2,{align},80,80,{margin_v},1\n"
        "\n"
        "[Events]\n"
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n"
    )

    chunks = _chunk_words(words, target=words_per_chunk)
    lines = [header]
    for chunk in chunks:
        start = _fmt_ass_time(chunk[0]["start"])
        # Push end just before next chunk's start (prevents overlap)
        end_s = chunk[-1]["end"]
        end = _fmt_ass_time(end_s)
        text = " ".join(w["text"] for w in chunk).upper()
        text = text.replace("\n", " ").replace("{", "").replace("}", "")
        lines.append(f"Dialogue: 0,{start},{end},Default,,0,0,0,,{text}")
    ass_path.write_text("\n".join(lines), encoding="utf-8")


def _chunk_words(words: list[dict], target: int = 3) -> list[list[dict]]:
    """Group into `target`-sized chunks. Tail merged into last chunk if
    it's too small to stand alone."""
    if target < 1:
        target = 1
    chunks: list[list[dict]] = []
    current: list[dict] = []
    for w in words:
        current.append(w)
        if len(current) >= target:
            chunks.append(current)
            current = []
    if current:
        if chunks and len(current) < max(1, target - 1):
            chunks[-1].extend(current)
        else:
            chunks.append(current)
    return chunks


def _fmt_ass_time(seconds: float) -> str:
    h = int(seconds // 3600)
    m = int((seconds % 3600) // 60)
    s = seconds % 60
    return f"{h}:{m:02d}:{s:05.2f}"


# ═════════════════════════════════════════════════════════════════════
# WATCHLIST POLLER — slice 2 of the auto-flow
# ═════════════════════════════════════════════════════════════════════
#
# Every 4 hours the scheduled `poll_watched_feeds` function walks the
# `watched_feeds` table and inserts newly-dropped episodes into the
# `incoming_episodes` table for user triage. Also exposed as a manual
# HTTPS dispatcher so the /watchlist page can kick a poll on demand.
#
# YouTube RSS gives us the 15 most recent videos per channel for free
# (no API key, no rate limits worth worrying about). Any feed whose
# source_ref is still an @handle (never resolved) gets upgraded to a
# UCxxx channel ID on first poll via yt-dlp metadata, then cached.

@app.function(image=lite_image, secrets=secrets, timeout=60)
@modal.fastapi_endpoint(method="POST")
def start_poll(payload: dict) -> dict:
    """Manually kick the watchlist poller. Used by the 'Poll now'
    button on /watchlist for immediate feedback."""
    _check_token(payload)
    call = poll_watched_feeds.spawn()
    return {"call_id": call.object_id}


@app.function(
    image=heavy_image,
    secrets=secrets,
    timeout=20 * 60,
    schedule=modal.Period(hours=4),
)
def poll_watched_feeds() -> dict:
    """Walk every active feed, fetch latest videos via RSS, insert
    new ones into incoming_episodes. Resolves @handle refs to
    channel IDs on first touch."""
    sb = _supabase()
    feeds = (
        sb.table("watched_feeds")
        .select("id, user_id, kind, source_ref, title, thumbnail_url")
        .eq("active", True)
        .execute()
        .data
        or []
    )
    print(f"[poll] walking {len(feeds)} active feed(s)", flush=True)

    total_new = 0
    for feed in feeds:
        try:
            new_count = _poll_one_feed(sb, feed)
            total_new += new_count
        except Exception as e:
            import traceback
            print(
                f"[poll] feed {feed['id']} ({feed['source_ref']}) FAILED: {e}\n"
                f"{traceback.format_exc()}",
                flush=True,
            )
    print(f"[poll] done · {total_new} new episode(s) across all feeds", flush=True)
    return {"feeds": len(feeds), "new_episodes": total_new}


def _poll_one_feed(sb, feed: dict) -> int:
    """Resolve the feed's channel ID if needed, list the latest ~15
    videos via yt-dlp (same Webshare-proxied path as analyze/render),
    upsert any new episodes into incoming_episodes. Returns the
    number of new rows inserted.

    We used to use YouTube's free RSS endpoint, but it 404s from
    Modal's IP range — YouTube rate-limits cloud providers on the
    feeds endpoint. yt-dlp through the residential proxy sidesteps
    that cleanly."""
    feed_id = feed["id"]
    user_id = feed["user_id"]
    kind = feed["kind"]
    ref = feed["source_ref"]

    # Resolve @handle → UCxxx on first touch and cache it.
    channel_id: str | None = None
    if kind == "youtube_channel" and re.fullmatch(r"UC[A-Za-z0-9_-]{22}", ref):
        channel_id = ref
    elif kind in {"youtube_handle", "youtube_channel"}:
        handle_url = (
            ref if ref.startswith("http") else f"https://www.youtube.com/{ref}"
        )
        resolved = _resolve_youtube_channel_id(handle_url)
        if not resolved:
            print(f"[poll] could not resolve channel for {ref!r}; skipping", flush=True)
            return 0
        channel_id = resolved["channel_id"]
        update_payload: dict = {
            "kind": "youtube_channel",
            "source_ref": channel_id,
        }
        # Backfill title/thumbnail if the user left them blank.
        if not feed.get("title") and resolved.get("title"):
            update_payload["title"] = resolved["title"][:200]
        if not feed.get("thumbnail_url") and resolved.get("thumbnail_url"):
            update_payload["thumbnail_url"] = resolved["thumbnail_url"]
        sb.table("watched_feeds").update(update_payload).eq("id", feed_id).execute()
        print(
            f"[poll] resolved {ref!r} → {channel_id} "
            f"({resolved.get('title', '')!r})",
            flush=True,
        )
    else:
        print(f"[poll] unknown feed kind {kind!r}; skipping", flush=True)
        return 0

    # Pull the 15 most-recent videos via yt-dlp flat-playlist. Fast
    # (metadata only, no video pulled), proxy-friendly, no dependency
    # on YouTube's RSS endpoint.
    channel_url = f"https://www.youtube.com/channel/{channel_id}/videos"
    try:
        entries = _yt_dlp_channel_videos(channel_url, limit=15)
    except Exception as e:
        print(f"[poll] yt-dlp list failed for {channel_id}: {e}", flush=True)
        _mark_feed_polled(sb, feed_id)
        return 0

    rows_to_insert: list[dict] = []
    for entry in entries:
        video_id = (entry.get("id") or "").strip()
        if not video_id:
            continue
        title = (entry.get("title") or "").strip() or None
        # flat-playlist doesn't include per-video description or
        # thumbnails reliably; construct thumbnail from the stable
        # YouTube URL pattern + leave description null (user has
        # the "open on youtube" link on the card).
        thumbnail_url = f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"
        duration = entry.get("duration")
        duration_secs = int(duration) if isinstance(duration, (int, float)) else None
        # yt-dlp's timestamp is unix-seconds when present.
        ts = entry.get("timestamp")
        if isinstance(ts, (int, float)) and ts > 0:
            published_at = datetime.fromtimestamp(ts, tz=timezone.utc).isoformat()
        else:
            published_at = None
        rows_to_insert.append({
            "user_id": user_id,
            "feed_id": feed_id,
            "source_video_id": video_id,
            "source_url": f"https://www.youtube.com/watch?v={video_id}",
            "title": title,
            "description": None,
            "thumbnail_url": thumbnail_url,
            "duration_secs": duration_secs,
            "published_at": published_at,
            "status": "new",
        })

    if not rows_to_insert:
        _mark_feed_polled(sb, feed_id)
        return 0

    # Idempotent insert: `on_conflict` on the (feed_id, source_video_id)
    # unique index means re-polling the same feed inserts nothing new.
    res = (
        sb.table("incoming_episodes")
        .upsert(
            rows_to_insert,
            on_conflict="feed_id,source_video_id",
            ignore_duplicates=True,
        )
        .execute()
    )
    inserted = len(res.data or [])
    print(
        f"[poll] feed {channel_id}: {len(rows_to_insert)} RSS entries, "
        f"{inserted} new episode(s)",
        flush=True,
    )
    _mark_feed_polled(sb, feed_id)
    return inserted


def _mark_feed_polled(sb, feed_id: str) -> None:
    sb.table("watched_feeds").update({
        "last_polled_at": _now_iso(),
    }).eq("id", feed_id).execute()


def _yt_dlp_channel_videos(channel_url: str, limit: int = 15) -> list[dict]:
    """List the most-recent `limit` videos on a channel using yt-dlp's
    flat-playlist mode. Metadata only — no videos pulled. Routed
    through the same Webshare proxy as the heavy downloads so Modal
    IPs aren't the ones calling YouTube directly."""
    args = _yt_dlp_base_args() + [
        "--skip-download",
        "--flat-playlist",
        "--playlist-end", str(limit),
        "--dump-single-json",
        "--no-warnings",
    ]
    raw = _yt_dlp_run_capture(args, channel_url, timeout=180)
    try:
        info = json.loads(raw)
    except Exception as e:
        print(f"[poll] JSON parse failed for {channel_url}: {e}", flush=True)
        return []
    entries = info.get("entries")
    return entries if isinstance(entries, list) else []


def _resolve_youtube_channel_id(channel_url: str) -> dict | None:
    """Resolve an @handle URL to a stable UCxxx channel ID + title +
    avatar via yt-dlp metadata (one cheap API call, no video pulled).
    Returns dict with channel_id, title, thumbnail_url — or None."""
    args = _yt_dlp_base_args() + [
        "--skip-download",
        "--dump-single-json",
        "--playlist-items", "1",
        "--no-warnings",
    ]
    try:
        raw = _yt_dlp_run_capture(args, channel_url, timeout=120)
    except Exception as e:
        print(f"[resolve] yt-dlp failed for {channel_url}: {e}", flush=True)
        return None
    try:
        info = json.loads(raw)
    except Exception as e:
        print(f"[resolve] JSON parse failed: {e}", flush=True)
        return None

    # yt-dlp returns either a playlist info dict (channel) or a bare
    # video info dict. Prefer channel-level fields; fall back to the
    # nested entry.
    channel_id = (
        info.get("channel_id")
        or info.get("uploader_id")
        or (info.get("entries") or [{}])[0].get("channel_id")
    )
    if not channel_id or not re.fullmatch(r"UC[A-Za-z0-9_-]{22}", channel_id):
        return None

    title = info.get("channel") or info.get("uploader") or info.get("title")
    thumbs = info.get("thumbnails") or []
    thumbnail_url = thumbs[-1].get("url") if thumbs else None
    return {
        "channel_id": channel_id,
        "title": title,
        "thumbnail_url": thumbnail_url,
    }


@app.local_entrypoint()
def main() -> None:
    project_id = os.environ.get("TEST_PROJECT_ID")
    clip_id = os.environ.get("TEST_CLIP_ID")
    if clip_id:
        print(render_clip.remote(clip_id))
    elif project_id:
        print(analyze_project.remote(project_id))
    else:
        print("Set TEST_PROJECT_ID=<uuid> or TEST_CLIP_ID=<uuid> to smoke test.")
