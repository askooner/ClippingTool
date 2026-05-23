#!/usr/bin/env python3
"""Convert a horizontal podcast clip → 9:16 vertical with smart speaker framing.

Pipeline:
  1. detect_shots(video)  — PySceneDetect, find hard cuts
  2. track_persons(shot)  — YOLOv8 every K frames, IoU-match across samples,
                            linear interpolate the per-frame boxes
  3. diarize(audio)       — pyannote.audio, who's talking when  [Phase 3]
  4. plan_crops()         — conservative planner: snap on cuts, dwell within shots,
                            switch only on confirmed speaker change [Phase 4]
  5. render()             — ffmpeg shot-by-shot crop + scale + concat       [Phase 4]
  6. burn captions        — portrait-sized ASS overlay                      [Phase 4]

Usage:
  python3 verticalize.py <clip.mp4> --stable <stable_ts.json> \
          [--output <out.mp4>] [--debug-only]

This script is designed to plug alongside clip-it.py: it takes the raw cut MP4
(pre-captions) plus its stable-ts JSON and produces a vertical captioned clip.
"""

import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from dataclasses import dataclass, field
from pathlib import Path


def _load_env_file(env_path: Path):
    """Load .env (KEY=value lines) into os.environ. Used to pick up HF_TOKEN
    for pyannote without the user having to export it manually."""
    if not env_path.exists():
        return
    for raw_line in env_path.read_text().splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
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

# Suppress library noise
os.environ.setdefault("YOLO_VERBOSE", "False")
os.environ.setdefault("GLOG_minloglevel", "2")

import cv2
import numpy as np


# ──────────────────────────────────────────────────────────────────
# Config
# ──────────────────────────────────────────────────────────────────
ROOT = Path(__file__).parent
YOLO_MODEL = "yolov8n.pt"                       # auto-downloaded by ultralytics
PERSON_DETECT_CONF = 0.4                        # confidence threshold
FACE_DETECT_CONF = 0.2                          # blaze_face is conservative; lower threshold for profile shots
SAMPLE_FPS = 2.0                                # how often to detect persons (Hz)
SHOT_THRESHOLD = 27.0                           # PySceneDetect ContentDetector threshold
MIN_SHOT_LEN_SEC = 0.6                          # shots shorter than this get merged
# Missed-cut detection: with per-frame rolling-median smoothing in render_shot,
# the crop already follows real position changes (missed cuts) gracefully.
# Set very high to effectively disable artificial sub-splitting — it caused
# false splits on gesturing and broke close-up framing.
POSITION_JUMP_PX_FOR_SUBCUT = 10_000
# Person-box plausibility filters (reject chair legs, partial limbs, false positives)
MIN_PERSON_HEIGHT_FRAC = 0.35                   # box height must be ≥ 35% of frame height
MIN_PERSON_AREA_FRAC = 0.05                     # box area must be ≥ 5% of frame area
MAX_PERSON_ASPECT_W_OVER_H = 1.8                # box width/height; permissive enough for
                                                # gesturing/arms-out sitting subjects.
                                                # Chair-leg false positives fail the height
                                                # filter so they're caught anyway.
# Output portrait dimensions
OUT_W = 1080
OUT_H = 1920
# Crop window math: keep full source height, crop width to 9:16
def crop_width_for(source_h: int) -> int:
    return int(round(source_h * OUT_W / OUT_H))  # e.g. 1080 → 608
# Within-shot pan smoothing: max horizontal speed in source pixels per frame
MAX_PAN_PX_PER_FRAME = 6

FFMPEG = str(Path.home() / ".local/bin/ffmpeg")
if not Path(FFMPEG).exists():
    for cand in ["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/tmp/ffmpeg"]:
        if Path(cand).exists():
            FFMPEG = cand
            break


# ──────────────────────────────────────────────────────────────────
# Data types
# ──────────────────────────────────────────────────────────────────
@dataclass
class Shot:
    """One continuous camera shot in the source clip."""
    idx: int
    start_frame: int
    end_frame: int          # exclusive
    start_time: float       # seconds
    end_time: float

    @property
    def n_frames(self): return self.end_frame - self.start_frame
    @property
    def duration(self): return self.end_time - self.start_time


@dataclass
class PersonTrack:
    """A single person tracked across the frames of one shot.

    `boxes` maps frame_idx → (x1, y1, x2, y2) body bounding box.
    `face_centers` maps frame_idx → (cx, cy) center of the detected face,
    or absent if no face was detected in that sample frame.
    """
    shot_idx: int
    person_id: int              # 0, 1, 2... left-to-right within the shot
    boxes: dict[int, tuple[int, int, int, int]] = field(default_factory=dict)
    face_centers: dict[int, tuple[int, int]] = field(default_factory=dict)

    def center_x(self, frame_idx: int) -> float | None:
        # Prefer face center over body center when available — for sitting
        # people in profile, the head juts to one side of the body box and
        # centering on body misses the head.
        fc = self.face_centers.get(frame_idx)
        if fc is not None:
            return fc[0]
        b = self.boxes.get(frame_idx)
        return (b[0] + b[2]) / 2 if b else None


# ──────────────────────────────────────────────────────────────────
# Phase 2a: shot detection (PySceneDetect)
# ──────────────────────────────────────────────────────────────────
def detect_shots(video: Path, fps: float) -> list[Shot]:
    """Find scene cuts using PySceneDetect's ContentDetector. Merges shots
    shorter than MIN_SHOT_LEN_SEC into the previous shot."""
    from scenedetect import detect, ContentDetector

    scene_list = detect(str(video), ContentDetector(threshold=SHOT_THRESHOLD))
    if not scene_list:
        # No cuts detected — treat whole clip as one shot
        cap = cv2.VideoCapture(str(video))
        total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        cap.release()
        dur = total / fps
        return [Shot(0, 0, total, 0.0, dur)]

    shots: list[Shot] = []
    for i, (start, end) in enumerate(scene_list):
        shots.append(Shot(
            idx=i,
            start_frame=start.get_frames(),
            end_frame=end.get_frames(),
            start_time=start.get_seconds(),
            end_time=end.get_seconds(),
        ))

    # Merge tiny shots into their predecessor
    merged: list[Shot] = []
    for s in shots:
        if merged and s.duration < MIN_SHOT_LEN_SEC:
            prev = merged[-1]
            merged[-1] = Shot(prev.idx, prev.start_frame, s.end_frame, prev.start_time, s.end_time)
        else:
            merged.append(s)
    # Reassign indices
    for i, s in enumerate(merged):
        s.idx = i
    return merged


# ──────────────────────────────────────────────────────────────────
# Phase 2b: per-shot person tracking (YOLOv8 + IoU matching + interpolation)
# ──────────────────────────────────────────────────────────────────
def _iou(a, b):
    ax1, ay1, ax2, ay2 = a
    bx1, by1, bx2, by2 = b
    ix1, iy1 = max(ax1, bx1), max(ay1, by1)
    ix2, iy2 = min(ax2, bx2), min(ay2, by2)
    iw, ih = max(0, ix2 - ix1), max(0, iy2 - iy1)
    inter = iw * ih
    if inter == 0:
        return 0.0
    aa = (ax2 - ax1) * (ay2 - ay1)
    bb = (bx2 - bx1) * (by2 - by1)
    return inter / (aa + bb - inter)


def _interp_box(b0, b1, t):
    """Linearly interpolate between two boxes, t in [0, 1]."""
    return tuple(int(round(b0[i] + (b1[i] - b0[i]) * t)) for i in range(4))


def _is_plausible_person_box(box, frame_w: int, frame_h: int) -> bool:
    """Reject obvious false positives: chair legs, partial limbs at frame edges,
    tiny background figures."""
    x1, y1, x2, y2 = box
    w, h = x2 - x1, y2 - y1
    if h < MIN_PERSON_HEIGHT_FRAC * frame_h:
        return False
    if (w * h) < MIN_PERSON_AREA_FRAC * (frame_w * frame_h):
        return False
    if h > 0 and (w / h) > MAX_PERSON_ASPECT_W_OVER_H:
        return False  # too wide to be a person
    return True


def _detect_faces_in_frame(face_detector, frame_bgr) -> list[tuple[int, int, int, int, float]]:
    """Run MediaPipe FaceDetector on a BGR frame. Returns [(x1,y1,x2,y2,score), ...].

    The score is MediaPipe's per-detection confidence (categories[0].score).
    Threading it through lets the matcher prefer real faces over spurious
    detections in walls/plants/wallpaper textures that happen to pass the
    spatial filters.
    """
    import mediapipe as mp_lib
    rgb = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2RGB)
    mp_img = mp_lib.Image(image_format=mp_lib.ImageFormat.SRGB, data=rgb)
    res = face_detector.detect(mp_img)
    h, w = frame_bgr.shape[:2]
    out = []
    for d in res.detections:
        b = d.bounding_box
        x1 = max(0, b.origin_x)
        y1 = max(0, b.origin_y)
        x2 = min(w, b.origin_x + b.width)
        y2 = min(h, b.origin_y + b.height)
        score = float(d.categories[0].score) if d.categories else 0.0
        out.append((x1, y1, x2, y2, score))
    return out


# Confidence floor for using a detection in matching. Detection threshold
# stays at FACE_DETECT_CONF (0.2) to catch difficult profile shots, but
# anything weaker than this is ignored as a potential match — spurious
# wall/plant detections typically score 0.3–0.45.
FACE_MATCH_MIN_CONF = 0.50


def _match_face_to_person(person_box, face_boxes):
    """Return face_center (cx, cy) for the face that best matches `person_box`,
    or None if no good match.

    Spatial filters:
    - Face center X strictly inside the body box X range.
    - Face center Y in the UPPER 60% of the body box.
    - Face area ≤ 70% of body area (sanity check).

    Among qualifying faces, picks the HIGHEST CONFIDENCE detection. When real
    and spurious faces are both inside the body box (e.g. wall-pattern
    hallucinations next to a person), confidence is the signal that
    distinguishes them. Area is only used as a tiebreaker since spurious
    detections can be arbitrarily large.
    """
    px1, py1, px2, py2 = person_box
    y_band_max = py1 + int(0.6 * (py2 - py1))
    body_area = (px2 - px1) * (py2 - py1)
    best = None
    best_score = (-1.0, -1)  # (confidence, area) — higher conf wins, area breaks ties
    for fx1, fy1, fx2, fy2, conf in face_boxes:
        if conf < FACE_MATCH_MIN_CONF:
            continue
        fcx = (fx1 + fx2) / 2
        fcy = (fy1 + fy2) / 2
        if not (px1 <= fcx <= px2):
            continue
        if fcy > y_band_max:
            continue
        area = (fx2 - fx1) * (fy2 - fy1)
        if body_area > 0 and area / body_area > 0.7:
            continue
        score = (conf, area)
        if score > best_score:
            best_score = score
            best = (int(fcx), int(fcy))
    return best


def track_persons_in_shot(yolo, face_detector, video: Path, shot: Shot, fps: float,
                           frame_w: int, frame_h: int) -> list[PersonTrack]:
    """Sample frames from the shot, detect persons + faces, stabilize IDs across
    samples (by IoU match), and linear-interpolate the per-frame boxes.

    For each person box, attempts to match a detected face and records the face
    center — this is what the crop planner uses (face center is much more
    accurate than body center for profile shots where the head juts to one side
    of the body).
    """
    sample_stride = max(1, int(round(fps / SAMPLE_FPS)))
    sample_frames = list(range(shot.start_frame, shot.end_frame, sample_stride))
    if sample_frames[-1] != shot.end_frame - 1:
        sample_frames.append(shot.end_frame - 1)

    cap = cv2.VideoCapture(str(video))
    # samples: list of (frame_idx, [(box, face_center_or_None), …])
    samples: list[tuple[int, list[tuple[tuple[int,int,int,int], tuple[int,int] | None]]]] = []
    for fi in sample_frames:
        cap.set(cv2.CAP_PROP_POS_FRAMES, fi)
        ok, frame = cap.read()
        if not ok:
            continue
        results = yolo(frame, classes=[0], conf=PERSON_DETECT_CONF, verbose=False)
        boxes = []
        for r in results:
            for b in r.boxes:
                x1, y1, x2, y2 = b.xyxy[0].cpu().numpy().astype(int)
                box = (int(x1), int(y1), int(x2), int(y2))
                if _is_plausible_person_box(box, frame_w, frame_h):
                    boxes.append(box)
        # Detect faces ONCE per sample, then match each to a person box
        face_boxes = _detect_faces_in_frame(face_detector, frame)
        annotated = [(b, _match_face_to_person(b, face_boxes)) for b in boxes]
        # Sort L-to-R by body box center X (face order tracks body order)
        annotated.sort(key=lambda ab: (ab[0][0] + ab[0][2]) / 2)
        samples.append((fi, annotated))
    cap.release()

    if not samples or not samples[0][1]:
        return []

    # Initialize person IDs from the first sample's L-to-R order
    n_persons = len(samples[0][1])
    tracks = [PersonTrack(shot_idx=shot.idx, person_id=i) for i in range(n_persons)]
    last_boxes = {i: samples[0][1][i][0] for i in range(n_persons)}
    # Record the first sample
    for i, (b, fc) in enumerate(samples[0][1]):
        tracks[i].boxes[samples[0][0]] = b
        if fc is not None:
            tracks[i].face_centers[samples[0][0]] = fc

    # Match subsequent samples to existing tracks by IoU
    for fi, ann in samples[1:]:
        if not ann:
            continue
        unused = set(range(n_persons))
        used_box = [False] * len(ann)
        candidates = []
        for ti in range(n_persons):
            for bi, (b, _) in enumerate(ann):
                candidates.append((_iou(last_boxes[ti], b), ti, bi))
        candidates.sort(reverse=True)
        for iou_val, ti, bi in candidates:
            if iou_val < 0.2:
                break
            if ti in unused and not used_box[bi]:
                b, fc = ann[bi]
                tracks[ti].boxes[fi] = b
                if fc is not None:
                    tracks[ti].face_centers[fi] = fc
                last_boxes[ti] = b
                unused.discard(ti)
                used_box[bi] = True

    # Linear-interpolate between sample timestamps for each track
    for track in tracks:
        sampled_boxes = sorted(track.boxes.items())
        if len(sampled_boxes) < 2:
            if sampled_boxes:
                _, b = sampled_boxes[0]
                for f in range(shot.start_frame, shot.end_frame):
                    track.boxes[f] = b
        else:
            for i in range(len(sampled_boxes) - 1):
                f0, b0 = sampled_boxes[i]
                f1, b1 = sampled_boxes[i + 1]
                for f in range(f0, f1):
                    t = (f - f0) / (f1 - f0)
                    track.boxes[f] = _interp_box(b0, b1, t)
            f_last, b_last = sampled_boxes[-1]
            for f in range(f_last, shot.end_frame):
                track.boxes[f] = b_last
            f_first, b_first = sampled_boxes[0]
            for f in range(shot.start_frame, f_first):
                track.boxes[f] = b_first

        # Same interpolation for face centers (when we have any)
        sampled_faces = sorted(track.face_centers.items())
        if len(sampled_faces) >= 2:
            for i in range(len(sampled_faces) - 1):
                f0, c0 = sampled_faces[i]
                f1, c1 = sampled_faces[i + 1]
                for f in range(f0, f1):
                    t = (f - f0) / (f1 - f0)
                    track.face_centers[f] = (
                        int(round(c0[0] + (c1[0] - c0[0]) * t)),
                        int(round(c0[1] + (c1[1] - c0[1]) * t)),
                    )
            f_last, c_last = sampled_faces[-1]
            for f in range(f_last, shot.end_frame):
                track.face_centers[f] = c_last
            f_first, c_first = sampled_faces[0]
            for f in range(shot.start_frame, f_first):
                track.face_centers[f] = c_first
        elif sampled_faces:
            _, c = sampled_faces[0]
            for f in range(shot.start_frame, shot.end_frame):
                track.face_centers[f] = c

    return tracks


# ──────────────────────────────────────────────────────────────────
# Phase 3: audio diarization (pyannote.audio) + speaker→person mapping
# ──────────────────────────────────────────────────────────────────
@dataclass
class SpeakerTurn:
    start: float
    end: float
    speaker: str         # e.g. "SPEAKER_00"


def diarize_audio(video: Path) -> list[SpeakerTurn]:
    """Run pyannote.audio speaker diarization on the audio of `video`.

    Extracts mono 16 kHz wav (pyannote's expected format) then runs the
    speaker-diarization-3.1 pipeline. Returns ordered turns.

    Requires HF_TOKEN in environment (loaded from .env at import time).
    """
    import torch
    from pyannote.audio import Pipeline

    token = os.environ.get("HF_TOKEN") or os.environ.get("HUGGING_FACE_HUB_TOKEN")
    if not token:
        raise RuntimeError("HF_TOKEN not set — needed by pyannote. Check .env.")

    wav_path = Path(tempfile.mktemp(suffix=".wav"))
    try:
        subprocess.run([
            FFMPEG, "-hide_banner", "-loglevel", "error",
            "-i", str(video),
            "-ac", "1", "-ar", "16000",
            "-c:a", "pcm_s16le",
            str(wav_path), "-y",
        ], check=True, capture_output=True)

        pipeline = Pipeline.from_pretrained(
            "pyannote/speaker-diarization-3.1",
            token=token,
        )
        if torch.backends.mps.is_available():
            pipeline.to(torch.device("mps"))

        result = pipeline(str(wav_path))
        # pyannote 4.x: result is a DiarizeOutput with .serialize() returning
        # a dict where 'diarization' is a list of {start, end, speaker}.
        # pyannote 3.x: result is an Annotation with .itertracks().
        turns: list[SpeakerTurn] = []
        if hasattr(result, "serialize"):
            data = result.serialize()
            for d in data.get("diarization", []):
                turns.append(SpeakerTurn(float(d["start"]), float(d["end"]), str(d["speaker"])))
        else:
            for turn, _, speaker in result.itertracks(yield_label=True):
                turns.append(SpeakerTurn(turn.start, turn.end, str(speaker)))
        return turns
    finally:
        wav_path.unlink(missing_ok=True)


def build_speaker_position_map(turns: list[SpeakerTurn]) -> dict[str, int]:
    """Order speaker labels by their first appearance time and map them to
    expected visual positions (0 = leftmost in wide shots, 1 = next, …).

    Assumption: in podcast 2-shots, the first person to talk tends to be at
    one side of the frame consistently. This heuristic gets the ordering
    right most of the time; can be inverted via --swap-speakers if wrong.
    """
    first_seen: dict[str, float] = {}
    for t in turns:
        first_seen.setdefault(t.speaker, t.start)
    sorted_labels = [lbl for lbl, _ in sorted(first_seen.items(), key=lambda kv: kv[1])]
    return {lbl: i for i, lbl in enumerate(sorted_labels)}


def dominant_speaker_in_window(turns: list[SpeakerTurn], t0: float, t1: float) -> str | None:
    """Return the speaker label with the most speaking time within [t0, t1)."""
    totals: dict[str, float] = {}
    for t in turns:
        a = max(t.start, t0)
        b = min(t.end, t1)
        if b > a:
            totals[t.speaker] = totals.get(t.speaker, 0.0) + (b - a)
    if not totals:
        return None
    return max(totals, key=totals.get)


# ──────────────────────────────────────────────────────────────────
# Phase 4a: crop planner
# ──────────────────────────────────────────────────────────────────
@dataclass
class ShotCrop:
    """Crop window per shot: hard-cut at shot boundaries, optional smooth pan
    within a shot. Each entry is the source-x of the left edge of the crop
    at a given frame."""
    shot_idx: int
    start_frame: int
    end_frame: int
    # crop_x_by_frame[f] = source pixel X for the LEFT edge of the crop window
    crop_x_by_frame: dict[int, int] = field(default_factory=dict)


def _pick_primary_person(
    tracks: list[PersonTrack],
    shot: Shot,
    previous_primary_cx: float | None,
    turns: list[SpeakerTurn] | None,
    speaker_map: dict[str, int] | None,
    swap_speakers: bool,
) -> PersonTrack | None:
    """Decide which person to center the crop on for this shot.

    Rules:
    - 0 persons in shot:    None (caller will hold or center)
    - 1 person:             trivial — that person
    - 2+ persons:
        - If diarization available: find dominant speaker in this shot;
          map that to a person position via `speaker_map`.
          Speaker positions are ordered by first-appearance-in-clip; that
          ordering may match left-to-right or be reversed depending on the
          recording. `swap_speakers` flips the mapping.
        - Else fall back to "closest to previous shot's primary" (visual
          continuity), else leftmost.
    """
    if not tracks:
        return None
    if len(tracks) == 1:
        return tracks[0]

    # Multi-person: try diarization first
    if turns and speaker_map:
        dom = dominant_speaker_in_window(turns, shot.start_time, shot.end_time)
        if dom is not None and dom in speaker_map:
            person_id = speaker_map[dom]
            if swap_speakers:
                person_id = (len(tracks) - 1) - person_id
            if 0 <= person_id < len(tracks):
                return tracks[person_id]

    # Fall back to visual continuity heuristic
    if previous_primary_cx is not None:
        def shot_mean_cx(t: PersonTrack):
            cxs = [(b[0] + b[2]) / 2 for b in t.boxes.values()]
            return sum(cxs) / len(cxs) if cxs else 0
        return min(tracks, key=lambda t: abs(shot_mean_cx(t) - previous_primary_cx))
    return tracks[0]  # leftmost


def plan_crops(shots: list[Shot], shot_tracks: dict[int, list[PersonTrack]],
               source_w: int, source_h: int,
               turns: list[SpeakerTurn] | None = None,
               swap_speakers: bool = False) -> list[ShotCrop]:
    """Build per-shot crop plans. Each shot picks a primary person, then
    centers the crop on that person's box center. Within a shot, the crop X
    follows the person but is rate-limited (no jerky pans) and clamped to
    the source frame edges with generous margins."""
    crop_w = crop_width_for(source_h)
    max_x = source_w - crop_w  # rightmost legal left-edge
    plans: list[ShotCrop] = []
    prev_primary_cx: float | None = None
    last_crop_x: int | None = None
    speaker_map = build_speaker_position_map(turns) if turns else None

    for shot in shots:
        tracks = shot_tracks.get(shot.idx, [])
        primary = _pick_primary_person(tracks, shot, prev_primary_cx,
                                        turns, speaker_map, swap_speakers)

        plan = ShotCrop(shot_idx=shot.idx, start_frame=shot.start_frame, end_frame=shot.end_frame)

        if primary is None:
            # No person — center crop. Hold this across the shot.
            target_x = max_x // 2
            for f in range(shot.start_frame, shot.end_frame):
                plan.crop_x_by_frame[f] = target_x
            last_crop_x = target_x
            prev_primary_cx = None
        else:
            # Snap to centered on the primary person at shot start (hard cut)
            current_x = None
            for f in range(shot.start_frame, shot.end_frame):
                cx = primary.center_x(f)
                if cx is None:
                    if current_x is None:
                        current_x = last_crop_x if last_crop_x is not None else max_x // 2
                    plan.crop_x_by_frame[f] = current_x
                    continue
                target_x = int(round(cx - crop_w / 2))
                target_x = max(0, min(max_x, target_x))
                if current_x is None:
                    current_x = target_x  # hard snap at shot start
                else:
                    # Rate-limit within the shot
                    delta = target_x - current_x
                    if abs(delta) > MAX_PAN_PX_PER_FRAME:
                        delta = MAX_PAN_PX_PER_FRAME * (1 if delta > 0 else -1)
                    current_x = current_x + delta
                plan.crop_x_by_frame[f] = current_x
            last_crop_x = current_x
            # Mean cx of primary in this shot — used as continuity hint next shot
            # Use face centers if we have them, else body centers
            cxs = list(primary.face_centers.values()) if primary.face_centers else None
            if cxs:
                cxs_x = [c[0] for c in cxs]
                prev_primary_cx = sum(cxs_x) / len(cxs_x)
            else:
                cxs_x = [(b[0] + b[2]) / 2 for b in primary.boxes.values()]
                prev_primary_cx = sum(cxs_x) / len(cxs_x) if cxs_x else None

        plans.append(plan)
    return plans


# ──────────────────────────────────────────────────────────────────
# Phase 4b: render
# ──────────────────────────────────────────────────────────────────
def _run_ffmpeg(cmd: list, log_label=""):
    """Run ffmpeg suppressed unless it fails."""
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        print(f"ffmpeg failed ({log_label}):", file=sys.stderr)
        print(result.stderr[-2000:], file=sys.stderr)
        raise RuntimeError(f"ffmpeg failed: {log_label}")


def _smooth_xs(xs: list[int], window_frames: int = 24) -> list[int]:
    """Apply a rolling median over the per-frame crop X list. Window of 24
    frames at 24fps = ~1 second — smooths detection jitter and gesturing
    without softening real position changes."""
    n = len(xs)
    out = [0] * n
    half = window_frames // 2
    for i in range(n):
        a = max(0, i - half)
        b = min(n, i + half + 1)
        window = sorted(xs[a:b])
        out[i] = window[len(window) // 2]
    return out


def render_shot(source: Path, shot: Shot, crop: ShotCrop, source_h: int, fps: float,
                 out_path: Path):
    """Render one shot to a 9:16 file using a per-frame crop X with rolling-
    median smoothing. This handles:
      - Real position changes mid-shot (missed cuts, person moves)
      - Detection jitter (smoothed away by the rolling median)
      - Hard cuts at real shot boundaries (each shot rendered separately)
    """
    crop_w = crop_width_for(source_h)
    raw_xs = [crop.crop_x_by_frame.get(f, 0) for f in range(shot.start_frame, shot.end_frame)]
    if not raw_xs:
        raw_xs = [0]
    # Smooth via rolling median (~1 second window)
    smoothed = _smooth_xs(raw_xs, window_frames=int(round(fps)))
    # If smoothed result is essentially constant (≤5px variation), use static crop
    # for cleanest ffmpeg filter; otherwise build a time-varying expression.
    if max(smoothed) - min(smoothed) <= 5:
        x_static = int(sum(smoothed) / len(smoothed))
        vf = f"crop={crop_w}:{source_h}:{x_static}:0,scale={OUT_W}:{OUT_H}:flags=lanczos"
    else:
        # Build a piecewise crop X expression. With -ss after -i, t starts at 0
        # at the shot's first emitted frame.
        # Downsample to ~10 control points so the expression doesn't get huge.
        n = len(smoothed)
        ctrl_step = max(1, n // 10)
        ctrl = []
        for i in range(0, n, ctrl_step):
            ctrl.append((i / fps, smoothed[i]))
        if ctrl[-1][0] < (n - 1) / fps:
            ctrl.append(((n - 1) / fps, smoothed[-1]))
        # Build chained `if(lt(t, t1), x0+(t-t0)*slope, ...)` expression
        expr = str(ctrl[-1][1])
        for i in range(len(ctrl) - 2, -1, -1):
            t0, x0 = ctrl[i]; t1, x1 = ctrl[i + 1]
            dt = max(0.001, t1 - t0)
            seg = f"({x0}+(t-{t0:.4f})*({x1-x0})/{dt:.4f})"
            expr = f"if(lt(t,{t1:.4f}),{seg},{expr})"
        vf = f"crop={crop_w}:{source_h}:'{expr}':0,scale={OUT_W}:{OUT_H}:flags=lanczos"

    # -ss must come AFTER -i for frame-accurate seeking. Putting it before -i
    # does keyframe-aligned fast seek, which drifts each shot by up to a few
    # frames; when 22 shots concat, the resulting output is misaligned with
    # the source frame numbering and the crop windows land on wrong frames.
    cmd = [
        FFMPEG, "-hide_banner", "-loglevel", "error",
        "-i", str(source),
        "-ss", f"{shot.start_time:.3f}", "-to", f"{shot.end_time:.3f}",
        "-vf", vf,
        "-c:v", "h264_videotoolbox", "-b:v", "8M",
        "-c:a", "aac", "-b:a", "192k",
        "-movflags", "+faststart",
        str(out_path), "-y",
    ]
    _run_ffmpeg(cmd, log_label=f"shot{shot.idx}")


def burn_portrait_captions(vertical_mp4: Path, stable_json: Path, out_path: Path,
                            watermark: str = ""):
    """Generate portrait-sized ASS captions from stable-ts JSON and burn into
    the 9:16 video. Uses make_captions.py --portrait."""
    work = vertical_mp4.parent / f".{vertical_mp4.stem}_caps"
    work.mkdir(parents=True, exist_ok=True)
    ass_path = work / "captions_portrait.ass"

    chunker = ROOT / "make_captions.py"
    cmd = ["python3", str(chunker), str(stable_json), str(ass_path), "--portrait"]
    if watermark:
        cmd += ["--watermark", watermark]
    subprocess.run(cmd, check=True, capture_output=True)

    cmd = [
        FFMPEG, "-hide_banner", "-loglevel", "error",
        "-i", str(vertical_mp4),
        "-vf", f"ass={ass_path}",
        "-c:v", "h264_videotoolbox", "-b:v", "9M",
        "-c:a", "copy",
        "-movflags", "+faststart",
        str(out_path), "-y",
    ]
    _run_ffmpeg(cmd, log_label="burn_portrait_captions")
    shutil.rmtree(work)


def render_vertical(source: Path, shots: list[Shot], crops: list[ShotCrop],
                     source_h: int, fps: float, out_path: Path):
    """Render each shot separately then concat. Concat-demuxer needs a textfile
    listing the parts."""
    work_dir = out_path.parent / f".{out_path.stem}_shots"
    if work_dir.exists():
        shutil.rmtree(work_dir)
    work_dir.mkdir(parents=True)

    list_file = work_dir / "concat.txt"
    parts: list[Path] = []
    for shot, crop in zip(shots, crops):
        assert shot.idx == crop.shot_idx
        part = work_dir / f"shot{shot.idx:03d}.mp4"
        render_shot(source, shot, crop, source_h, fps, part)
        parts.append(part)

    list_file.write_text("".join(f"file '{p.name}'\n" for p in parts))
    cmd = [
        FFMPEG, "-hide_banner", "-loglevel", "error",
        "-f", "concat", "-safe", "0", "-i", str(list_file),
        "-c", "copy",
        str(out_path), "-y",
    ]
    _run_ffmpeg(cmd, log_label="concat")
    shutil.rmtree(work_dir)


# ──────────────────────────────────────────────────────────────────
# Phase 2c: split shots where person position jumps mid-shot (missed cuts)
# ──────────────────────────────────────────────────────────────────
def split_shots_on_position_jumps(shots: list[Shot],
                                    shot_tracks: dict[int, list[PersonTrack]],
                                    fps: float) -> tuple[list[Shot], dict[int, list[PersonTrack]]]:
    """For each tracked shot, look at the sampled face/body centers across the
    shot. If two consecutive samples show a big lateral jump (POSITION_JUMP_PX),
    PySceneDetect probably missed a cut — split the shot at that boundary and
    re-track each half.

    Returns possibly-expanded (shots, shot_tracks) with sequential indices.
    """
    new_shots: list[Shot] = []
    new_tracks: dict[int, list[PersonTrack]] = {}
    next_idx = 0
    sample_stride = max(1, int(round(fps / SAMPLE_FPS)))

    for shot in shots:
        tracks = shot_tracks.get(shot.idx, [])
        if not tracks:
            ns = Shot(next_idx, shot.start_frame, shot.end_frame, shot.start_time, shot.end_time)
            new_shots.append(ns)
            new_tracks[next_idx] = []
            next_idx += 1
            continue

        # Use the primary (first/leftmost) person's per-sample centers to spot jumps
        primary = tracks[0]
        # Gather sampled positions (face center preferred, then body)
        samples_pos: list[tuple[int, float]] = []  # (frame_idx, center_x)
        # Iterate the original sample frames within this shot
        for fi in range(shot.start_frame, shot.end_frame, sample_stride):
            if fi in primary.face_centers:
                samples_pos.append((fi, float(primary.face_centers[fi][0])))
            elif fi in primary.boxes:
                b = primary.boxes[fi]
                samples_pos.append((fi, (b[0] + b[2]) / 2))
        # Find first big jump
        split_frame = None
        for i in range(1, len(samples_pos)):
            if abs(samples_pos[i][1] - samples_pos[i - 1][1]) > POSITION_JUMP_PX_FOR_SUBCUT:
                split_frame = samples_pos[i][0]
                break

        if split_frame is None:
            ns = Shot(next_idx, shot.start_frame, shot.end_frame, shot.start_time, shot.end_time)
            new_shots.append(ns)
            new_tracks[next_idx] = tracks
            next_idx += 1
            continue

        # Split this shot in two. The track data we have is interpolated through
        # the original shot — for each half, slice the boxes/face_centers dicts.
        a_start, a_end = shot.start_frame, split_frame
        b_start, b_end = split_frame, shot.end_frame
        a_time_end = a_start / fps + (a_end - a_start) / fps
        b_time_start = b_start / fps
        a_time_end = shot.start_time + (a_end - shot.start_frame) / fps
        b_time_start = shot.start_time + (b_start - shot.start_frame) / fps

        def slice_tracks(start_f: int, end_f: int, idx_out: int) -> list[PersonTrack]:
            out: list[PersonTrack] = []
            for t in tracks:
                nt = PersonTrack(shot_idx=idx_out, person_id=t.person_id)
                nt.boxes = {f: b for f, b in t.boxes.items() if start_f <= f < end_f}
                nt.face_centers = {f: c for f, c in t.face_centers.items() if start_f <= f < end_f}
                if nt.boxes:
                    out.append(nt)
            return out

        ns_a = Shot(next_idx, a_start, a_end, shot.start_time, a_time_end)
        new_shots.append(ns_a)
        new_tracks[next_idx] = slice_tracks(a_start, a_end, next_idx)
        next_idx += 1
        ns_b = Shot(next_idx, b_start, b_end, b_time_start, shot.end_time)
        new_shots.append(ns_b)
        new_tracks[next_idx] = slice_tracks(b_start, b_end, next_idx)
        next_idx += 1

    return new_shots, new_tracks


# ──────────────────────────────────────────────────────────────────
# Debug: write annotated frames so we can eyeball tracking quality
# ──────────────────────────────────────────────────────────────────
def write_debug_overlay(video: Path, shots: list[Shot],
                         shot_tracks: dict[int, list[PersonTrack]],
                         out_dir: Path, sample_per_shot=2):
    """Write a few annotated frames per shot."""
    out_dir.mkdir(parents=True, exist_ok=True)
    colors = [(0, 255, 0), (255, 100, 100), (100, 100, 255), (255, 255, 0), (255, 100, 255)]
    cap = cv2.VideoCapture(str(video))
    for shot in shots:
        n = max(1, sample_per_shot)
        for k in range(n):
            t = (k + 0.5) / n
            fi = shot.start_frame + int(t * (shot.n_frames - 1))
            cap.set(cv2.CAP_PROP_POS_FRAMES, fi)
            ok, frame = cap.read()
            if not ok:
                continue
            # Header bar
            cv2.rectangle(frame, (0, 0), (frame.shape[1], 35), (0, 0, 0), -1)
            cv2.putText(frame, f"shot {shot.idx} ({shot.start_time:.1f}s-{shot.end_time:.1f}s)  frame {fi}",
                        (10, 25), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 255), 2)
            for track in shot_tracks.get(shot.idx, []):
                b = track.boxes.get(fi)
                if not b:
                    continue
                color = colors[track.person_id % len(colors)]
                cv2.rectangle(frame, (b[0], b[1]), (b[2], b[3]), color, 3)
                cv2.putText(frame, f"P{track.person_id}", (b[0], max(40, b[1] - 8)),
                            cv2.FONT_HERSHEY_SIMPLEX, 0.8, color, 2)
            out_path = out_dir / f"shot{shot.idx:02d}_frame{fi:06d}.jpg"
            cv2.imwrite(str(out_path), frame)
    cap.release()


# ──────────────────────────────────────────────────────────────────
# Main
# ──────────────────────────────────────────────────────────────────
def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("clip", type=Path, help="raw cut MP4 (pre-captions)")
    ap.add_argument("--stable", type=Path, help="stable-ts JSON (for caption re-burn)")
    ap.add_argument("--output", "-o", type=Path, help="output vertical MP4")
    ap.add_argument("--watermark", type=str, default="",
                    help="watermark text to burn above the captions (optional)")
    ap.add_argument("--no-captions", action="store_true",
                    help="skip caption re-burn step (output is uncaptioned 9:16)")
    ap.add_argument("--no-diarize", action="store_true",
                    help="skip audio diarization (active-speaker detection); use simple"
                         " leftmost-person heuristic for multi-person shots")
    ap.add_argument("--swap-speakers", action="store_true",
                    help="reverse the speaker→position mapping if active-speaker"
                         " framing picks the wrong person in 2-shots")
    ap.add_argument("--debug-only", action="store_true",
                    help="just run detection + tracking and dump debug overlays, no render")
    ap.add_argument("--debug-dir", type=Path, default=Path("/tmp/verticalize_debug"),
                    help="where to write debug overlays")
    args = ap.parse_args()

    if not args.clip.exists():
        print(f"clip not found: {args.clip}", file=sys.stderr); sys.exit(1)

    # Probe video
    cap = cv2.VideoCapture(str(args.clip))
    fps = cap.get(cv2.CAP_PROP_FPS)
    n_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    cap.release()
    print(f"input: {w}x{h} @ {fps:.2f}fps, {n_frames} frames ({n_frames/fps:.1f}s)")

    # Phase 2a: shot detection
    print("\n[shot detection]")
    t0 = time.time()
    shots = detect_shots(args.clip, fps)
    print(f"  {len(shots)} shots in {time.time()-t0:.1f}s:")
    for s in shots:
        print(f"    shot {s.idx}: {s.start_time:.1f}s–{s.end_time:.1f}s ({s.duration:.1f}s, {s.n_frames} frames)")

    # Phase 2b: per-shot person tracking + face detection
    print("\n[person tracking]")
    from ultralytics import YOLO
    from mediapipe.tasks import python as mp_py
    from mediapipe.tasks.python import vision as mp_vision
    yolo = YOLO(YOLO_MODEL)
    face_model_path = ROOT / "models" / "blaze_face_short_range.tflite"
    face_options = mp_vision.FaceDetectorOptions(
        base_options=mp_py.BaseOptions(model_asset_path=str(face_model_path)),
        min_detection_confidence=FACE_DETECT_CONF,
    )
    face_detector = mp_vision.FaceDetector.create_from_options(face_options)
    shot_tracks: dict[int, list[PersonTrack]] = {}
    t0 = time.time()
    for shot in shots:
        tracks = track_persons_in_shot(yolo, face_detector, args.clip, shot, fps, w, h)
        shot_tracks[shot.idx] = tracks
        n_persons = len(tracks)
        face_info = []
        for t in tracks:
            face_info.append(f"P{t.person_id}(face_frames={len(t.face_centers)})")
        print(f"    shot {shot.idx}: {n_persons} person(s), " + ", ".join(face_info))
    print(f"  tracking complete in {time.time()-t0:.1f}s")

    # Phase 2c: detect missed shot cuts via position jumps, iterate until stable
    prev_n = len(shots)
    for _ in range(10):  # safety bound
        shots, shot_tracks = split_shots_on_position_jumps(shots, shot_tracks, fps)
        if len(shots) == prev_n:
            break
        prev_n = len(shots)
    print(f"  after subshot-split pass: {len(shots)} shots total")

    # Always write debug overlays
    print(f"\n[writing debug overlays to {args.debug_dir}]")
    if args.debug_dir.exists():
        shutil.rmtree(args.debug_dir)
    write_debug_overlay(args.clip, shots, shot_tracks, args.debug_dir)
    print(f"  open {args.debug_dir}/ to eyeball")

    if args.debug_only:
        print("\nDebug-only mode — stopping here.")
        return

    # Phase 3: audio diarization (skip if --no-diarize)
    turns: list[SpeakerTurn] | None = None
    has_multiperson = any(len(t) >= 2 for t in shot_tracks.values())
    if args.no_diarize or not has_multiperson:
        if not has_multiperson:
            print("\n[diarization skipped — no multi-person shots]")
    else:
        print("\n[diarization]")
        t0 = time.time()
        try:
            turns = diarize_audio(args.clip)
            print(f"  identified {len(turns)} speaker turns in {time.time()-t0:.1f}s")
            speaker_summary: dict[str, float] = {}
            for t in turns:
                speaker_summary[t.speaker] = speaker_summary.get(t.speaker, 0.0) + (t.end - t.start)
            for spk, dur in sorted(speaker_summary.items(), key=lambda kv: -kv[1]):
                print(f"    {spk}: {dur:.1f}s total speaking time")
        except Exception as e:
            print(f"  diarization FAILED ({type(e).__name__}: {e}) — falling back to leftmost-person heuristic")
            turns = None

    # Phase 4a: crop planner
    print("\n[crop planning]")
    t0 = time.time()
    crops = plan_crops(shots, shot_tracks, w, h,
                       turns=turns, swap_speakers=args.swap_speakers)
    print(f"  planned crops for {len(crops)} shots in {time.time()-t0:.1f}s")

    # Phase 4b: render uncaptioned 9:16
    final_path = args.output or args.clip.with_name(args.clip.stem + "_VERTICAL.mp4")
    if args.no_captions or not args.stable:
        uncap_path = final_path
    else:
        uncap_path = final_path.with_name(final_path.stem + "_uncap.mp4")
    print(f"\n[render → {uncap_path}]")
    t0 = time.time()
    render_vertical(args.clip, shots, crops, h, fps, uncap_path)
    print(f"  rendered in {time.time()-t0:.1f}s")
    print(f"  output: {uncap_path}  ({uncap_path.stat().st_size / 1024 / 1024:.1f} MB)")

    # Phase 4c: re-burn portrait captions (if stable-ts JSON provided)
    if not args.no_captions and args.stable and args.stable.exists():
        print(f"\n[burn portrait captions]")
        t0 = time.time()
        burn_portrait_captions(uncap_path, args.stable, final_path, watermark=args.watermark)
        print(f"  burned in {time.time()-t0:.1f}s")
        uncap_path.unlink()  # delete intermediate
        print(f"  output: {final_path}  ({final_path.stat().st_size / 1024 / 1024:.1f} MB)")
    elif args.no_captions:
        print("\n[--no-captions set — skipping caption burn]")
    elif not args.stable:
        print("\n[no --stable JSON provided — skipping caption burn; output has no captions]")

    print("\nDone.")


if __name__ == "__main__":
    main()
