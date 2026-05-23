#!/usr/bin/env bash
# ──────────────────────────────────────────────────────────────────────
# clip-engine pipeline — one-time setup for a teammate's Mac.
#
#   Run from inside the cloned repo:   bash setup.sh
#
# Safe to re-run: every step checks before installing, so running it again
# just fills in whatever's missing.
# ──────────────────────────────────────────────────────────────────────
set -uo pipefail

say()  { printf "\n\033[1;36m▶ %s\033[0m\n" "$*"; }
ok()   { printf "  \033[32m✓ %s\033[0m\n" "$*"; }
warn() { printf "  \033[33m! %s\033[0m\n" "$*"; }
die()  { printf "\n\033[31m✗ %s\033[0m\n" "$*" >&2; exit 1; }

cd "$(dirname "$0")"

# 1 ─ OS / chip ─────────────────────────────────────────────────────────
say "Checking your Mac…"
[ "$(uname -s)" = "Darwin" ] || die "This pipeline runs on macOS only."
if [ "$(uname -m)" != "arm64" ]; then
  die "Needs an Apple Silicon Mac (M1/M2/M3/M4). Yours reports '$(uname -m)'. Ask your team lead about the centralized-render option."
fi
ok "Apple Silicon Mac"

# 2 ─ Homebrew ──────────────────────────────────────────────────────────
say "Checking Homebrew…"
command -v brew >/dev/null 2>&1 || die "Homebrew not found. Install it from https://brew.sh then re-run this script."
ok "Homebrew present"

# 3 ─ Python 3.11 ───────────────────────────────────────────────────────
say "Checking Python 3.11…"
if ! command -v python3.11 >/dev/null 2>&1; then
  echo "  installing python@3.11…"
  brew install python@3.11 || die "couldn't install python@3.11"
fi
PY311="$(command -v python3.11)"
ok "Python 3.11 ($("$PY311" --version 2>&1))"

# 4 ─ libass-enabled ffmpeg (required for burning captions) ─────────────
say "Checking ffmpeg with libass…"
if ! ffmpeg -version 2>/dev/null | grep -q "enable-libass"; then
  warn "installing a libass-enabled ffmpeg — this COMPILES from source and can take 10-20 min…"
  brew tap homebrew-ffmpeg/ffmpeg
  brew install homebrew-ffmpeg/ffmpeg/ffmpeg || die "ffmpeg install failed"
fi
ffmpeg -version 2>/dev/null | grep -q "enable-libass" || die "ffmpeg is installed but lacks libass — captions won't burn."
ok "ffmpeg with libass"

# 5 ─ yt-dlp + stable-ts (clip-it.py shells out to these by name) ───────
say "Installing yt-dlp + stable-ts…"
command -v yt-dlp >/dev/null 2>&1 || brew install yt-dlp
if ! command -v pipx >/dev/null 2>&1; then brew install pipx; fi
pipx ensurepath >/dev/null 2>&1 || true
command -v stable-ts >/dev/null 2>&1 || pipx install stable-ts
ok "yt-dlp + stable-ts"

# 6 ─ Vertical-render venv (torch, mediapipe, pyannote, ultralytics…) ───
say "Building the vertical-render venv — this downloads ~2 GB (torch etc.), be patient…"
[ -d venv-vertical ] || "$PY311" -m venv venv-vertical
./venv-vertical/bin/pip install --quiet --upgrade pip
./venv-vertical/bin/pip install --quiet -r requirements-vertical.txt || die "venv dependency install failed"
ok "venv-vertical ($(./venv-vertical/bin/pip freeze | wc -l | tr -d ' ') packages)"

# 7 ─ MediaPipe face-detection model ────────────────────────────────────
say "Downloading the face-detection model…"
mkdir -p models
if [ ! -s models/blaze_face_short_range.tflite ]; then
  curl -fsSL -o models/blaze_face_short_range.tflite \
    "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite" \
    || die "couldn't download the face model"
fi
ok "face model present"
# yolov8n.pt (body detection) auto-downloads via ultralytics on first run.

# 8 ─ Credentials ───────────────────────────────────────────────────────
say "Checking credentials (.env)…"
if [ ! -f .env ]; then
  cp .env.example .env
  warn ".env created from the template — you MUST paste the real values from your"
  warn "team lead before running anything. Open it with:  open -e .env"
else
  ok ".env present"
fi

# ── Done ────────────────────────────────────────────────────────────────
say "Setup complete."
echo "  1. Make sure .env has the real values (open -e .env)"
echo "  2. Open the team web UI, paste a transcript, pick clips + an account,"
echo "     click 'Build run command', and paste it into this Terminal."
echo ""
echo "  First run also downloads the body-detection model (~6 MB) automatically."
