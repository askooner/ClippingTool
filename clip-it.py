#!/usr/bin/env python3
"""End-to-end clip + caption + ship pipeline.

Usage:
    python3 clip-it.py config.json [--skip-typefully] [--skip-drive]
                                   [--skip-vertical] [--skip-horizontal]

Pipeline per clip: download source (once) → refine start+end to natural audio
pauses → cut → transcribe (stable-ts) → caption (make_captions.py, styling from
a sidecar .caption_config.json) → burn → Drive copy → Typefully draft → optional
9:16 vertical + second draft.

Cross-episode safety: a `.url` sidecar by source.mp4; on URL change the source
is re-downloaded and stale intermediates wiped.

Render-signature cache: each rendered file gets a `.sig` recording watermark +
caption styling (+ vertical flags); a mismatch on re-run forces a re-render, so
UI setting changes actually take effect.

Run report: a summary is printed AND written to <output_dir>/last_run_report.txt
so failures don't get lost in terminal scrollback.
"""

import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path
from urllib.parse import urlparse, parse_qsl


def _load_env_file(env_path: Path):
    if not env_path.exists():
        return
    for raw_line in env_path.read_text().splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        if "=" not in line:
            continue
        key, _, value = line.partition("=")
        key = key.strip()
        value = value.strip()
        if value.startswith('"') and value.endswith('"'):
            value = value[1:-1]
        elif value.startswith("'") and value.endswith("'"):
            value = value[1:-1]
        if key and key not in os.environ:
            os.environ[key] = value


_load_env_file(Path(__file__).parent / ".env")

WHISPER_MODEL = "small.en"


def _find_ffmpeg():
    candidates = [
        Path.home() / ".local" / "bin" / "ffmpeg",
        Path("/opt/homebrew/bin/ffmpeg"),
        Path("/usr/local/bin/ffmpeg"),
        Path("/tmp/ffmpeg"),
    ]
    for c in candidates:
        if c.exists() and c.is_file() and os.access(c, os.X_OK):
            try:
                result = subprocess.run([str(c), "-version"],
                                         capture_output=True, text=True, timeout=10)
                if "--enable-libass" in result.stdout:
                    return str(c)
            except Exception:
                continue
    raise RuntimeError(
        "No libass-enabled ffmpeg found. Install with:\n"
        "  brew tap homebrew-ffmpeg/ffmpeg && brew install homebrew-ffmpeg/ffmpeg/ffmpeg\n"
        "or download the evermeet static build:\n"
        "  curl -L https://evermeet.cx/ffmpeg/getrelease/ffmpeg/zip -o /tmp/ffmpeg.zip && unzip -o /tmp/ffmpeg.zip -d /tmp"
    )


FFMPEG = _find_ffmpeg()
TYPEFULLY_API_BASE = "https://api.typefully.com/v2"

try:
    import urllib.request
    import urllib.error
except ImportError:
    pass


def run(cmd, **kwargs):
    if isinstance(cmd, str):
        print(f"$ {cmd}")
    else:
        print(f"$ {' '.join(str(c) for c in cmd)}")
    return subprocess.run(cmd, check=True, **kwargs)


def download_source(url: str, output: Path) -> bool:
    sidecar = output.with_suffix(output.suffix + ".url")
    if output.exists():
        cached_url = sidecar.read_text().strip() if sidecar.exists() else ""
        if cached_url == url:
            print(f"  source already exists (matched URL): {output}")
            return False
        print(f"  cached source is from a different episode — re-downloading")
        print(f"    cached: {cached_url or '<unknown>'}")
        print(f"    needed: {url}")
        output.unlink()
        if sidecar.exists():
            sidecar.unlink()
    output.parent.mkdir(parents=True, exist_ok=True)
    run([
        "yt-dlp",
        "-f", "bestvideo[ext=mp4][height<=1080]+bestaudio[ext=m4a]/best[ext=mp4]/best",
        "--merge-output-format", "mp4",
        "-o", str(output),
        url,
    ])
    sidecar.write_text(url)
    return True


def wipe_stale_clip_outputs(out_dir: Path, work_dir: Path):
    wiped = 0
    if out_dir.exists():
        for f in out_dir.glob("*.mp4"):
            f.unlink(missing_ok=True)
            wiped += 1
        for f in out_dir.glob("*.mp4.sig"):
            f.unlink(missing_ok=True)
        for d in out_dir.glob(".*_shots"):
            if d.is_dir():
                shutil.rmtree(d, ignore_errors=True)
                wiped += 1
    if work_dir.exists():
        for pattern in ("*_stable.json", "*_captions.ass"):
            for f in work_dir.glob(pattern):
                f.unlink(missing_ok=True)
                wiped += 1
        for d in work_dir.glob(".*_caps"):
            if d.is_dir():
                shutil.rmtree(d, ignore_errors=True)
                wiped += 1
    if wiped:
        print(f"  cleaned {wiped} stale clip output(s) from previous episode")


def _caption_signature(work_dir: Path) -> str:
    try:
        cfg = work_dir / ".caption_config.json"
        if cfg.exists():
            return cfg.read_text(encoding="utf-8").strip()
    except Exception:
        pass
    return ""


def _silences_in_window(source: Path, win_start: float, window: float, noise_db: int = -30,
                        min_dur: float = 0.25):
    """Run silencedetect over [win_start, win_start+window]. Returns a list of
    (abs_start, abs_end, duration) tuples (absolute seconds in the source)."""
    win_start = max(0.0, win_start)
    result = subprocess.run(
        [FFMPEG, "-ss", str(win_start), "-t", str(window), "-i", str(source),
         "-af", f"silencedetect=noise={noise_db}dB:duration={min_dur}", "-f", "null", "-"],
        capture_output=True, text=True,
    )
    silences = []
    cur = {}
    for line in result.stderr.split("\n"):
        m = re.search(r"silence_start: ([\d.\-]+)", line)
        if m:
            cur = {"start": float(m.group(1))}
        m = re.search(r"silence_end: ([\d.]+) \| silence_duration: ([\d.]+)", line)
        if m and cur:
            cur["end"] = float(m.group(1))
            cur["dur"] = float(m.group(2))
            # silencedetect timestamps are relative to the seeked start
            silences.append((win_start + cur["start"], win_start + cur["end"], cur["dur"]))
            cur = {}
    return silences


def detect_audio_onset(source: Path, around_seconds: float, window: float = 6.0) -> float:
    """Find the actual audio onset near a proposed START via silence detection —
    returns where speech resumes (end of the longest nearby silence)."""
    start = max(0, around_seconds - 3)
    silences = _silences_in_window(source, start, window, min_dur=0.2)
    if not silences:
        return around_seconds
    longest = max(silences, key=lambda s: s[2])
    return longest[1]  # end of the longest silence = where speech resumes


def detect_audio_offset(source: Path, around_seconds: float, tol: float = 1.2) -> float:
    """Snap a proposed END to a nearby natural pause so the clip doesn't cut
    mid-word. Conservative: only adjusts if a silence boundary sits within `tol`
    seconds of the proposed end; otherwise returns it unchanged. Prefers the
    silence START closest to the proposed end (where the speaker stops), with a
    small buffer so the last consonant isn't clipped."""
    win_start = max(0.0, around_seconds - 2.0)
    silences = _silences_in_window(source, win_start, 2.0 + tol + 1.0, min_dur=0.25)
    if not silences:
        return around_seconds
    # Candidate snap points: each silence's START (where speech stops).
    starts = [s[0] for s in silences]
    nearest = min(starts, key=lambda x: abs(x - around_seconds))
    if abs(nearest - around_seconds) <= tol:
        return round(nearest + 0.12, 3)  # tiny buffer past the last word
    return around_seconds


def cut_clip(source: Path, start_s: float, end_s: float, output: Path):
    run([
        FFMPEG, "-hide_banner", "-loglevel", "error",
        "-ss", f"{start_s:.3f}", "-to", f"{end_s:.3f}", "-i", str(source),
        "-c:v", "h264_videotoolbox", "-b:v", "4M",
        "-c:a", "aac", "-b:a", "192k",
        "-movflags", "+faststart",
        str(output), "-y",
    ])


def transcribe_clip(clip_mp4: Path, output_json: Path, work_dir: Path):
    wav = work_dir / f"{clip_mp4.stem}.wav"
    run([FFMPEG, "-hide_banner", "-loglevel", "error", "-i", str(clip_mp4),
         "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", str(wav), "-y"])
    run(["stable-ts", str(wav),
         "--model", WHISPER_MODEL,
         "--output_format", "json",
         "--output", str(output_json),
         "--overwrite",
         "-v", "0"])
    wav.unlink(missing_ok=True)


def generate_ass(stable_json: Path, ass_path: Path, watermark: str = ""):
    chunker = Path(__file__).parent / "make_captions.py"
    cmd = ["python3", str(chunker), str(stable_json), str(ass_path)]
    if watermark:
        cmd += ["--watermark", watermark]
    run(cmd)


def burn_captions(clip_mp4: Path, ass_path: Path, output: Path):
    run([
        FFMPEG, "-hide_banner", "-loglevel", "error",
        "-i", str(clip_mp4),
        "-vf", f"ass={ass_path}",
        "-c:v", "h264_videotoolbox", "-b:v", "5M",
        "-c:a", "copy",
        "-movflags", "+faststart",
        str(output), "-y",
    ])


# ────────────────────────────────────────────────────────────────────
# Typefully integration
# ────────────────────────────────────────────────────────────────────

def http_request(method: str, url: str, headers: dict, body=None):
    if body is not None and isinstance(body, (dict, list)):
        body = json.dumps(body).encode()
        headers = {**headers, "Content-Type": "application/json"}
    req = urllib.request.Request(url, method=method, data=body, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            return resp.status, json.loads(resp.read().decode() or "null")
    except urllib.error.HTTPError as e:
        body = e.read().decode(errors="replace") if hasattr(e, "read") else ""
        return e.code, body


def _extract_tag_list(body):
    if isinstance(body, list):
        return body
    if isinstance(body, dict):
        for key in ("results", "tags", "data"):
            val = body.get(key)
            if isinstance(val, list):
                return val
    return []


def typefully_ensure_tag(api_key: str, social_set_id: str, tag_name: str) -> str:
    headers = {"Authorization": f"Bearer {api_key}"}
    tags_url = f"{TYPEFULLY_API_BASE}/social-sets/{social_set_id}/tags?limit=50"

    def _find_existing():
        url = tags_url
        while url:
            status, body = http_request("GET", url, headers)
            if status != 200:
                return None
            for tag in _extract_tag_list(body):
                if tag.get("name", "").lower() == tag_name.lower():
                    return tag.get("slug") or tag.get("name") or tag_name
            url = body.get("next") if isinstance(body, dict) else None
        return None

    existing = _find_existing()
    if existing:
        return existing

    status, body = http_request(
        "POST",
        f"{TYPEFULLY_API_BASE}/social-sets/{social_set_id}/tags",
        headers,
        body={"name": tag_name},
    )
    if status in (200, 201) and isinstance(body, dict):
        return body.get("slug") or body.get("name") or tag_name

    body_str = body if isinstance(body, str) else json.dumps(body)
    if "already" in body_str.lower() or status == 400:
        existing = _find_existing()
        if existing:
            return existing

    print(f"  ! could not create Typefully tag (status={status}): {body}")
    return tag_name


def typefully_upload_media(api_key: str, social_set_id: str, mp4_path: Path) -> str:
    headers = {"Authorization": f"Bearer {api_key}"}
    file_size_mb = mp4_path.stat().st_size / (1024 * 1024)

    last_err = None
    for attempt in range(1, 4):
        status, body = http_request(
            "POST",
            f"{TYPEFULLY_API_BASE}/social-sets/{social_set_id}/media/upload",
            headers,
            body={"file_name": mp4_path.name},
        )
        if status not in (200, 201) or not isinstance(body, dict):
            raise RuntimeError(f"Typefully upload-URL request failed: status={status} body={body}")
        media_id = body["media_id"]
        upload_url = body["upload_url"]

        curl_cmd = ["curl", "-sS", "-X", "PUT", "-H", "Content-Type:"]
        for k, v in parse_qsl(urlparse(upload_url).query):
            if k.startswith("x-amz-meta-"):
                curl_cmd.extend(["-H", f"{k}: {v}"])
        curl_cmd.extend([
            "--data-binary", f"@{mp4_path}",
            "--write-out", "%{http_code}",
            "-o", "/dev/null",
            upload_url,
        ])

        try:
            print(f"  → uploading {file_size_mb:.1f}MB to Typefully (attempt {attempt}/3)...")
            result = subprocess.run(curl_cmd, capture_output=True, text=True, timeout=600)
            http_code = result.stdout.strip()
            if result.returncode == 0 and http_code in ("200", "201", "204"):
                print(f"  ✓ uploaded media to Typefully (media_id={media_id})")
                return media_id
            last_err = f"curl exit={result.returncode} status={http_code} stderr={result.stderr.strip()[:200]}"
            print(f"  ! upload attempt {attempt}/3 failed: {last_err}")
        except subprocess.TimeoutExpired:
            last_err = "upload timeout (10 min)"
            print(f"  ! upload attempt {attempt}/3 timed out")
        time.sleep(2 * attempt)

    raise RuntimeError(f"Typefully S3 upload failed after 3 attempts: {last_err}")


def typefully_wait_for_media(api_key: str, social_set_id: str, media_id: str,
                              timeout_s: int = 300, poll_interval_s: int = 5):
    headers = {"Authorization": f"Bearer {api_key}"}
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        status, body = http_request(
            "GET",
            f"{TYPEFULLY_API_BASE}/social-sets/{social_set_id}/media/{media_id}",
            headers,
        )
        if status == 200 and isinstance(body, dict):
            media_status = body.get("status", "")
            if media_status == "ready":
                return
            if media_status in ("failed", "error"):
                raise RuntimeError(f"Typefully media processing failed: {body}")
        time.sleep(poll_interval_s)
    raise RuntimeError(f"Typefully media still processing after {timeout_s}s (media_id={media_id})")


def typefully_create_draft(
    api_key: str, social_set_id: str,
    text: str, media_id: str,
    tag_slug: str, title: str,
):
    print(f"  → waiting for Typefully to finish processing media...")
    typefully_wait_for_media(api_key, social_set_id, media_id)
    print(f"  ✓ media ready, creating draft...")
    headers = {"Authorization": f"Bearer {api_key}"}
    payload = {
        "draft_title": title,
        "tags": [tag_slug],
        "platforms": {
            "x": {
                "enabled": True,
                "posts": [{"text": text, "media_ids": [media_id]}],
                "settings": {},
            }
        },
    }
    status, body = http_request(
        "POST",
        f"{TYPEFULLY_API_BASE}/social-sets/{social_set_id}/drafts",
        headers,
        body=payload,
    )
    if status in (200, 201) and isinstance(body, dict):
        draft_id = body.get("id") or "?"
        url = body.get("private_url") or body.get("url") or ""
        print(f"  ✓ Typefully draft created (id={draft_id}) {url}")
        return body
    raise RuntimeError(f"Typefully draft creation failed: status={status} body={body}")


def copy_to_drive_sync(mp4_path: Path, drive_sync_path: str):
    target_dir = Path(drive_sync_path).expanduser()
    if not target_dir.exists():
        print(f"  ! Drive sync path does not exist: {target_dir}")
        print(f"    Skipping Drive copy. To enable: 'Add shortcut to My Drive'")
        print(f"    on the shared folder in your browser, then update drive_sync_path.")
        return
    target = target_dir / mp4_path.name
    shutil.copy2(mp4_path, target)
    print(f"  ✓ copied to Drive sync: {target}")


# ────────────────────────────────────────────────────────────────────
# Pipeline
# ────────────────────────────────────────────────────────────────────

def verticalize_clip(raw_mp4: Path, stable_json: Path, output_mp4: Path,
                     watermark: str = "", swap_speakers: bool = False,
                     no_diarize: bool = False) -> bool:
    script = Path(__file__).parent / "verticalize.py"
    venv_py = Path(__file__).parent / "venv-vertical" / "bin" / "python3"
    if not script.exists() or not venv_py.exists():
        print(f"  ! verticalize.py / venv-vertical not found — skipping vertical render")
        return False
    cmd = [str(venv_py), str(script),
           str(raw_mp4),
           "--stable", str(stable_json),
           "--output", str(output_mp4)]
    if watermark:
        cmd += ["--watermark", watermark]
    if swap_speakers:
        cmd += ["--swap-speakers"]
    if no_diarize:
        cmd += ["--no-diarize"]
    try:
        subprocess.run(cmd, check=True)
        return output_mp4.exists()
    except subprocess.CalledProcessError as e:
        print(f"  ! verticalize.py exited with code {e.returncode}")
        return False


def _resolve_typefully_creds(typefully_cfg: dict) -> tuple:
    api_key = typefully_cfg.get("api_key") or os.environ.get(
        typefully_cfg.get("api_key_env", "TYPEFULLY_API_KEY")
    )
    social_set_id = typefully_cfg.get("social_set_id") or os.environ.get(
        typefully_cfg.get("social_set_id_env", "TYPEFULLY_SOCIAL_SET_ID")
    )
    review_tag = typefully_cfg.get("review_tag", "needs-review")
    return api_key, social_set_id, review_tag


def _render_signature(watermark: str, **extra) -> str:
    parts = [f"wm={watermark or ''}"]
    for k in sorted(extra):
        parts.append(f"{k}={extra[k]}")
    return "|".join(parts)


def _sig_path_for(output_mp4: Path) -> Path:
    return output_mp4.with_suffix(output_mp4.suffix + ".sig")


def process_clip(
    source_mp4: Path, clip_def: dict, output_dir: Path, work_dir: Path,
    drive_sync_path, typefully_cfg,
    watermark: str = "",
    horizontal_cfg=None,
    vertical_cfg=None,
    refine_boundaries: bool = True,
) -> dict:
    clip_id = clip_def["id"]
    title = clip_def["title"]
    start_s = float(clip_def["start_seconds"])
    end_s = float(clip_def["end_seconds"])
    caption_text = clip_def.get("caption_markdown", "")
    result = {"id": clip_id, "title": title, "captioned": False, "typefully": None, "error": None}

    horizontal_enabled = (horizontal_cfg is None) or bool(horizontal_cfg.get("enabled", True))
    vertical_enabled = bool(vertical_cfg and vertical_cfg.get("enabled"))
    if not horizontal_enabled and not vertical_enabled:
        result["error"] = "no formats enabled (set horizontal.enabled or vertical.enabled)"
        print(f"  ✗ clip {clip_id}: no formats enabled, skipping")
        return result

    wm = clip_def.get("watermark", watermark)
    cap_sig = _caption_signature(work_dir)

    try:
        if refine_boundaries:
            refined = detect_audio_onset(source_mp4, start_s)
            if abs(refined - start_s) > 0.05:
                print(f"  audio onset refined (start): {start_s:.2f}s -> {refined:.2f}s")
            start_s = refined
            refined_end = detect_audio_offset(source_mp4, end_s)
            if abs(refined_end - end_s) > 0.05:
                print(f"  silence backstop (end): {end_s:.2f}s -> {refined_end:.2f}s")
            end_s = refined_end

        name = f"{clip_id:02d}_{title}"
        raw_mp4 = output_dir / f"{name}.mp4"
        captioned_mp4 = output_dir / f"{name}_CAPTIONED.mp4"
        stable_json = work_dir / f"{name}_stable.json"
        ass_path = work_dir / f"{name}_captions.ass"

        formats_label = []
        if horizontal_enabled: formats_label.append("horizontal")
        if vertical_enabled:   formats_label.append("vertical")
        print(f"\n=== Clip {clip_id}: {title} ({start_s:.1f}s - {end_s:.1f}s) [{' + '.join(formats_label)}] ===")

        if not raw_mp4.exists():
            cut_clip(source_mp4, start_s, end_s, raw_mp4)
        else:
            print(f"  ✓ raw MP4 cached: {raw_mp4.name}")
        if not stable_json.exists():
            transcribe_clip(raw_mp4, stable_json, work_dir)
        else:
            print(f"  ✓ transcript cached: {stable_json.name}")

        if horizontal_enabled:
            sig = _render_signature(wm, cap=cap_sig)
            sig_path = _sig_path_for(captioned_mp4)
            cached_sig = sig_path.read_text().strip() if sig_path.exists() else None
            if captioned_mp4.exists() and cached_sig == sig:
                print(f"  ✓ captioned MP4 cached (settings match): {captioned_mp4.name}")
            else:
                if captioned_mp4.exists() and cached_sig != sig:
                    print(f"  watermark/caption settings changed — re-burning captions")
                generate_ass(stable_json, ass_path, watermark=wm)
                burn_captions(raw_mp4, ass_path, captioned_mp4)
                sig_path.write_text(sig)
                print(f"  ✓ captioned: {captioned_mp4}")
            result["captioned"] = True
    except Exception as e:
        result["error"] = f"render: {e}"
        print(f"  ✗ render failed for clip {clip_id}: {e}")
        return result

    if horizontal_enabled:
        if drive_sync_path:
            try:
                copy_to_drive_sync(captioned_mp4, drive_sync_path)
            except Exception as e:
                print(f"  ! Drive copy failed for clip {clip_id}: {e}")

        if typefully_cfg and caption_text:
            api_key, social_set_id, review_tag = _resolve_typefully_creds(typefully_cfg)
            if not api_key or not social_set_id:
                print("  ! Typefully credentials missing — skipping push")
                result["typefully"] = "skipped (no creds)"
            else:
                try:
                    tag_slug = typefully_ensure_tag(api_key, social_set_id, review_tag)
                    media_id = typefully_upload_media(api_key, social_set_id, captioned_mp4)
                    typefully_create_draft(
                        api_key, social_set_id,
                        text=caption_text,
                        media_id=media_id,
                        tag_slug=tag_slug,
                        title=f"{clip_id:02d} — {title}",
                    )
                    result["typefully"] = "shipped"
                except Exception as e:
                    result["typefully"] = "failed"
                    result["error"] = f"typefully: {e}"
                    print(f"  ! Typefully push failed for clip {clip_id}: {e}")
        elif typefully_cfg and not caption_text:
            print("  ! clip missing caption_markdown — skipping Typefully push")
            result["typefully"] = "skipped (no caption)"

    if vertical_enabled:
        vertical_mp4 = output_dir / f"{name}_VERTICAL.mp4"
        v_swap = vertical_cfg.get("swap_speakers", False)
        v_nodiar = vertical_cfg.get("no_diarize", False)
        v_sig = _render_signature(wm, swap=v_swap, nodiar=v_nodiar, cap=cap_sig)
        v_sig_path = _sig_path_for(vertical_mp4)
        cached_v_sig = v_sig_path.read_text().strip() if v_sig_path.exists() else None
        if vertical_mp4.exists() and cached_v_sig == v_sig:
            print(f"  ✓ vertical MP4 cached (settings match): {vertical_mp4.name}")
            v_ok = True
        else:
            if vertical_mp4.exists() and cached_v_sig != v_sig:
                print(f"  vertical params/caption settings changed — re-rendering")
            print(f"  → generating vertical 9:16 (this takes ~2–3 min)…")
            v_ok = verticalize_clip(
                raw_mp4=raw_mp4,
                stable_json=stable_json,
                output_mp4=vertical_mp4,
                watermark=wm,
                swap_speakers=v_swap,
                no_diarize=v_nodiar,
            )
            if v_ok:
                v_sig_path.write_text(v_sig)
                print(f"  ✓ vertical rendered: {vertical_mp4}")
            else:
                print(f"  ! vertical render failed")

        if v_ok:
            result["vertical"] = "rendered"
            if drive_sync_path:
                try:
                    copy_to_drive_sync(vertical_mp4, drive_sync_path)
                except Exception as e:
                    print(f"  ! Drive copy (vertical) failed for clip {clip_id}: {e}")
            if typefully_cfg and caption_text:
                api_key, social_set_id, review_tag = _resolve_typefully_creds(typefully_cfg)
                if api_key and social_set_id:
                    try:
                        suffix = " (vertical)" if horizontal_enabled else ""
                        tag_slug = typefully_ensure_tag(api_key, social_set_id, review_tag)
                        media_id = typefully_upload_media(api_key, social_set_id, vertical_mp4)
                        typefully_create_draft(
                            api_key, social_set_id,
                            text=caption_text,
                            media_id=media_id,
                            tag_slug=tag_slug,
                            title=f"{clip_id:02d} — {title}{suffix}",
                        )
                        result["vertical_typefully"] = "shipped"
                    except Exception as e:
                        result["vertical_typefully"] = "failed"
                        print(f"  ! Typefully push (vertical) failed for clip {clip_id}: {e}")
        else:
            result["vertical"] = "failed"

    return result


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    flags = [a for a in sys.argv[1:] if a.startswith("--")]
    if not args:
        print(__doc__)
        sys.exit(1)

    config = json.loads(Path(args[0]).read_text())
    out_dir = Path(config.get("output_dir", "output"))
    work_dir = out_dir / ".work"
    out_dir.mkdir(parents=True, exist_ok=True)
    work_dir.mkdir(parents=True, exist_ok=True)

    drive_sync_path = config.get("drive_sync_path") or os.environ.get("DRIVE_SYNC_PATH")
    if "--skip-drive" in flags:
        drive_sync_path = None

    typefully_cfg = config.get("typefully")
    if not typefully_cfg and os.environ.get("TYPEFULLY_API_KEY"):
        typefully_cfg = {
            "api_key_env": "TYPEFULLY_API_KEY",
            "social_set_id_env": "TYPEFULLY_SOCIAL_SET_ID",
            "review_tag": "needs-review",
        }
    if "--skip-typefully" in flags:
        typefully_cfg = None
    if not typefully_cfg and "--skip-typefully" not in flags:
        print("\n" + "=" * 70)
        print("⚠️  TYPEFULLY PUSH WILL BE SKIPPED — no credentials found.")
        print(f"   Check that {Path(__file__).parent / '.env'} exists and contains:")
        print("       TYPEFULLY_API_KEY=...")
        print("       TYPEFULLY_SOCIAL_SET_ID=...")
        print("   Pass --skip-typefully to suppress this warning intentionally.")
        print("=" * 70 + "\n")

    source = work_dir / "source.mp4"
    source_changed = download_source(config["source_url"], source)
    if source_changed:
        wipe_stale_clip_outputs(out_dir, work_dir)

    watermark = config.get("watermark", "") or ""
    if watermark:
        print(f"Watermark: {watermark!r}")

    horizontal_cfg = config.get("horizontal")
    vertical_cfg = config.get("vertical")
    if "--skip-vertical" in flags:
        vertical_cfg = None
    if "--skip-horizontal" in flags:
        horizontal_cfg = {"enabled": False}

    horizontal_on = (horizontal_cfg is None) or bool(horizontal_cfg.get("enabled", True))
    vertical_on = bool(vertical_cfg and vertical_cfg.get("enabled"))
    if not horizontal_on and not vertical_on:
        print("ERROR: both horizontal and vertical disabled — nothing to render.", file=sys.stderr)
        sys.exit(2)
    formats_summary = []
    if horizontal_on: formats_summary.append("Horizontal 16:9")
    if vertical_on:
        v_tag = "Vertical 9:16"
        if vertical_cfg.get("swap_speakers"):
            v_tag += " (swap_speakers)"
        formats_summary.append(v_tag)
    print(f"Formats: {' + '.join(formats_summary)}")
    cap_cfg_path = work_dir / ".caption_config.json"
    if cap_cfg_path.exists():
        try:
            cc = json.loads(cap_cfg_path.read_text())
            print(f"Captions: style={cc.get('style','?')}, position={cc.get('position','?')}, "
                  f"highlight={cc.get('highlight_color','?')}, words={cc.get('min_words','?')}-{cc.get('max_words','?')}")
        except Exception:
            pass

    results = []
    total = len(config["clips"])
    started = time.time()
    for idx, clip_def in enumerate(config["clips"], 1):
        print(f"\n[{idx}/{total}] {'─' * 60}")
        results.append(process_clip(
            source, clip_def, out_dir, work_dir, drive_sync_path, typefully_cfg,
            watermark=watermark,
            horizontal_cfg=horizontal_cfg,
            vertical_cfg=vertical_cfg,
        ))

    elapsed_min = (time.time() - started) / 60
    shipped = [r for r in results if r["typefully"] == "shipped"]
    failed = [r for r in results if r["error"]]
    captioned_only = [r for r in results if r["captioned"] and r["typefully"] != "shipped" and not r["error"]]
    vertical_shipped = [r for r in results if r.get("vertical_typefully") == "shipped"]
    vertical_failed = [r for r in results if r.get("vertical") == "failed"]

    # ── Run report: build once, print AND persist so failures aren't lost ──
    report = []
    def emit(line=""):
        print(line)
        report.append(line)

    emit("\n" + "=" * 70)
    summary = f"DONE in {elapsed_min:.1f} min — {time.strftime('%Y-%m-%d %H:%M')}"
    if horizontal_on:
        summary += f" — {len(shipped)}/{total} horizontal shipped"
    if vertical_on:
        summary += f"  ·  {len(vertical_shipped)}/{total} vertical drafts"
    emit(summary)
    emit("=" * 70)
    if shipped:
        emit(f"\n✓ Shipped ({len(shipped)}):")
        for r in shipped:
            extra = " + vertical" if r.get("vertical_typefully") == "shipped" else ""
            emit(f"    {r['id']:02d} — {r['title']}{extra}")
    if vertical_shipped and not horizontal_on:
        emit(f"\n✓ Vertical shipped ({len(vertical_shipped)}):")
        for r in vertical_shipped:
            emit(f"    {r['id']:02d} — {r['title']}")
    if captioned_only:
        emit(f"\n• Captioned but not shipped ({len(captioned_only)}):")
        for r in captioned_only:
            emit(f"    {r['id']:02d} — {r['title']} ({r['typefully']})")
    if vertical_failed:
        emit(f"\n✗ Vertical render failed ({len(vertical_failed)}):")
        for r in vertical_failed:
            emit(f"    {r['id']:02d} — {r['title']}")
    if failed:
        emit(f"\n✗ Failed ({len(failed)}):")
        for r in failed:
            emit(f"    {r['id']:02d} — {r['title']}: {r['error']}")
        emit("\n  → Re-run the same command to retry. Cached clips skip re-rendering.")

    emit(f"\nLocal: {out_dir.resolve()}")
    if drive_sync_path:
        emit(f"Drive: {drive_sync_path}")
    if typefully_cfg:
        emit("Typefully: filter by 'needs-review' at https://typefully.com/")

    # Persist the report
    report_path = out_dir / "last_run_report.txt"
    try:
        report_path.write_text("\n".join(report).lstrip("\n") + "\n")
    except Exception:
        pass

    # Loud, unmissable banner if anything failed — directs operators to the report.
    if failed or vertical_failed:
        print("\n" + "!" * 70)
        print(f"⚠️  {len(failed) + len(vertical_failed)} ITEM(S) FAILED. If you're an operator, send this file")
        print(f"    to your team lead:  {report_path}")
        print("!" * 70)


if __name__ == "__main__":
    main()
