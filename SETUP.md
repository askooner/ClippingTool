# Operator setup — clip-engine pipeline

This gets the clip renderer running on your Mac so you can produce clips
yourself. One-time, ~30-45 min (mostly unattended downloads). After this you
use the shared web UI exactly like everyone else.

> **You need an Apple Silicon Mac** (M1 / M2 / M3 / M4). Check in Terminal
> (Cmd+Space → "Terminal"):
> ```
> uname -m
> ```
> It must print `arm64`. If it prints `x86_64` (older Intel Mac), stop — you
> can't be an operator on this machine. Tell the team lead; you can still be a
> reviewer (publish in Typefully, no setup).

## Step 1 — Tell the team lead your GitHub username

The code is in a **private** repo. Send the team lead your GitHub username (or
make a free account at github.com first). They'll add you and you'll get an
email invite — **accept it** before Step 3.

## Step 2 — Install Homebrew (Mac's software installer)

Check if you already have it:
```
brew --version
```
If that errors, install it (it'll ask for your Mac password):
```
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
```
When it finishes it prints a "Next steps" block. Run these two lines so
`brew` works in your Terminal:
```
echo 'eval "$(/opt/homebrew/bin/brew shellenv)"' >> ~/.zprofile
eval "$(/opt/homebrew/bin/brew shellenv)"
```

## Step 3 — Get the code

```
brew install gh
gh auth login
```
At the prompts choose: **GitHub.com** → **HTTPS** → **Login with a web
browser**. Copy the code shown, press Enter, approve in the browser.

Then download the code to the exact required location:
```
gh repo clone nico-shk/clip-engine-pipeline ~/Desktop/applovin-clips-test
cd ~/Desktop/applovin-clips-test
```
> It MUST be at `~/Desktop/applovin-clips-test` — the web UI's commands assume
> that path.

## Step 4 — Run setup

```
bash setup.sh
```
This installs ffmpeg / yt-dlp / stable-ts, builds the ML environment (~2 GB
download), and grabs the face model. Safe to re-run if interrupted.

> The ffmpeg step **compiles from source** — it can sit with no visible
> progress for 10-20 minutes. That's normal. Let it run.

## Step 5 — Add your credentials (from 1Password)

The team lead keeps the secrets in a shared **1Password** item. Open it, copy
the contents, then:
```
open -e .env
```
Paste the values after each `=`, save, close. Never share or commit these.

## Step 6 — Use it

Open the team web UI in your browser, paste a transcript, pick clips, choose an
account + formats, click **Build run command**, copy it, paste into Terminal,
press Enter. Each clip becomes a Typefully draft tagged `needs-review`.

## Updating later

```
cd ~/Desktop/applovin-clips-test && git pull
```
If `git pull` says `requirements-vertical.txt` changed, re-run `bash setup.sh`.

## Troubleshooting

- **`brew: command not found` after installing Homebrew** — you skipped the two
  `eval` lines in Step 2. Run them, or close and reopen Terminal.
- **clone says "repository not found"** — you're not logged in (`gh auth login`)
  or haven't accepted the collaborator invite yet (Step 1).
- **`command not found: stable-ts` / `yt-dlp`** — close and reopen Terminal
  (PATH needs refreshing), then re-run.
- **Captions don't appear / ffmpeg libass error** — re-run `bash setup.sh`.
- **Vertical render fails mentioning a token/model** — your `.env` is missing
  `HF_TOKEN` or has a wrong value. Re-check Step 5.
- **Anything else** — send the team lead the last ~20 lines of red text.
