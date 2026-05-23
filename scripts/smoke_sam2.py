#!/usr/bin/env python3
"""SAM 2 smoke test: detect faces in frame 0 with MediaPipe, then track them
through ~100 frames using SAM 2's video predictor. Outputs annotated frames
so we can eyeball if the tracking works.

Usage: python smoke_sam2.py <clip.mp4>
"""

import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

import cv2
import numpy as np
import torch

# Suppress noise from underlying libs
os.environ.setdefault("GLOG_minloglevel", "2")
os.environ.setdefault("YOLO_VERBOSE", "False")


SAM2_CFG = "configs/sam2.1/sam2.1_hiera_b+.yaml"
SAM2_CKPT = Path(__file__).parent.parent / "models" / "sam2.1_hiera_base_plus.pt"
FFMPEG = str(Path.home() / ".local/bin/ffmpeg")
N_FRAMES = 100  # how many frames to test on
PERSON_CONF = 0.3  # YOLOv8 confidence threshold for person class


def extract_frames(video: Path, out_dir: Path, n_frames: int) -> tuple[float, tuple[int, int]]:
    """Pull the first n_frames of `video` as JPEGs into out_dir. Returns
    (fps, (width, height))."""
    out_dir.mkdir(parents=True, exist_ok=True)
    # Use ffmpeg for speed and consistency with the rest of the pipeline.
    subprocess.run([
        FFMPEG, "-hide_banner", "-loglevel", "error",
        "-i", str(video), "-vframes", str(n_frames),
        "-q:v", "2",
        str(out_dir / "%05d.jpg"), "-y",
    ], check=True)
    cap = cv2.VideoCapture(str(video))
    fps = cap.get(cv2.CAP_PROP_FPS)
    w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    cap.release()
    return fps, (w, h)


def detect_persons(image_path: Path) -> list[tuple[int, int, int, int]]:
    """Return [(x1, y1, x2, y2), ...] person bounding boxes using YOLOv8.

    Person boxes are better than face boxes for vertical cropping — they
    include head + shoulders + torso, which is what we want to frame.
    Sorted left-to-right by box center so consumer code can map speakers
    to screen position predictably.
    """
    from ultralytics import YOLO
    model = YOLO("yolov8n.pt")  # cached after first run
    img = cv2.imread(str(image_path))
    results = model(img, classes=[0], conf=PERSON_CONF, verbose=False)
    boxes = []
    for r in results:
        for box in r.boxes:
            x1, y1, x2, y2 = box.xyxy[0].cpu().numpy().astype(int)
            boxes.append((int(x1), int(y1), int(x2), int(y2)))
    # Sort left-to-right (by box center X)
    boxes.sort(key=lambda b: (b[0] + b[2]) / 2)
    return boxes


def track_with_sam2(frames_dir: Path, prompts: list[tuple[int, int, int, int]]):
    """Initialize SAM 2 video predictor on frames_dir, add each prompt box as a
    separate object, propagate, return {obj_id: {frame_idx: (x1, y1, x2, y2)}}."""
    from sam2.build_sam import build_sam2_video_predictor

    device = torch.device("mps" if torch.backends.mps.is_available() else "cpu")
    print(f"  using device: {device}")

    predictor = build_sam2_video_predictor(SAM2_CFG, str(SAM2_CKPT), device=device)
    state = predictor.init_state(video_path=str(frames_dir))

    for obj_id, (x1, y1, x2, y2) in enumerate(prompts):
        predictor.add_new_points_or_box(
            inference_state=state,
            frame_idx=0,
            obj_id=obj_id,
            box=np.array([x1, y1, x2, y2], dtype=np.float32),
        )

    tracks: dict[int, dict[int, tuple[int, int, int, int]]] = {i: {} for i in range(len(prompts))}
    for frame_idx, obj_ids, mask_logits in predictor.propagate_in_video(state):
        for i, oid in enumerate(obj_ids):
            mask = (mask_logits[i] > 0.0).cpu().numpy()[0]  # H x W bool
            ys, xs = np.where(mask)
            if len(xs) == 0:
                continue
            x1 = int(xs.min()); x2 = int(xs.max())
            y1 = int(ys.min()); y2 = int(ys.max())
            tracks[oid][frame_idx] = (x1, y1, x2, y2)
    return tracks


def render_overlay(frames_dir: Path, tracks: dict, out_dir: Path,
                   sample_frames=(0, 25, 50, 75, 99)):
    """Write a few annotated frames so we can eyeball quality."""
    out_dir.mkdir(parents=True, exist_ok=True)
    colors = [(0, 255, 0), (255, 100, 100), (100, 100, 255), (255, 255, 0)]
    for fi in sample_frames:
        fp = frames_dir / f"{fi+1:05d}.jpg"
        if not fp.exists():
            continue
        img = cv2.imread(str(fp))
        for oid, frame_boxes in tracks.items():
            if fi in frame_boxes:
                x1, y1, x2, y2 = frame_boxes[fi]
                color = colors[oid % len(colors)]
                cv2.rectangle(img, (x1, y1), (x2, y2), color, 4)
                cv2.putText(img, f"obj{oid}", (x1, max(20, y1 - 10)),
                            cv2.FONT_HERSHEY_SIMPLEX, 1.0, color, 2)
        out_path = out_dir / f"overlay_{fi:05d}.jpg"
        cv2.imwrite(str(out_path), img)
        print(f"  wrote {out_path}")


def main():
    if len(sys.argv) < 2:
        print("usage: smoke_sam2.py <clip.mp4>")
        sys.exit(1)
    video = Path(sys.argv[1])
    if not video.exists():
        print(f"not found: {video}")
        sys.exit(1)

    work = Path("/tmp/sam2_smoke")
    if work.exists():
        shutil.rmtree(work)
    work.mkdir(parents=True)
    frames = work / "frames"

    print(f"[1/4] extracting first {N_FRAMES} frames of {video.name}…")
    t0 = time.time()
    fps, (w, h) = extract_frames(video, frames, N_FRAMES)
    print(f"      {fps:.2f} fps, {w}x{h}, took {time.time()-t0:.1f}s")

    print(f"[2/4] detecting persons in frame 0 (YOLOv8)…")
    t0 = time.time()
    boxes = detect_persons(frames / "00001.jpg")
    print(f"      found {len(boxes)} person(s) in {time.time()-t0:.2f}s:")
    for i, (x1, y1, x2, y2) in enumerate(boxes):
        print(f"        person {i}: ({x1},{y1}) -> ({x2},{y2})  [{x2-x1}x{y2-y1}]")
    if not boxes:
        print("      NO PERSONS — can't proceed. Try a different clip.")
        sys.exit(1)

    print(f"[3/4] tracking {len(boxes)} face(s) through {N_FRAMES} frames with SAM 2…")
    t0 = time.time()
    tracks = track_with_sam2(frames, boxes)
    elapsed = time.time() - t0
    print(f"      tracked in {elapsed:.1f}s ({elapsed/N_FRAMES*1000:.0f} ms/frame)")
    for oid, by_frame in tracks.items():
        print(f"      obj{oid}: tracked in {len(by_frame)}/{N_FRAMES} frames")

    print(f"[4/4] writing overlay samples to {work}/overlays/")
    render_overlay(frames, tracks, work / "overlays")

    print("\nDone. Open the overlay JPEGs to eyeball tracking quality:")
    print(f"  open {work}/overlays/")


if __name__ == "__main__":
    main()
