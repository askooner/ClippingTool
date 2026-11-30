# Proposal: real frames for unrendered clips (item 6, needs Armaan's approval)

**Goal:** a true 9:16 still for every *found* clip, so the pick list can become the contact sheet. No code until approved.

## Where it happens
At the end of **analyze**, after clip boundaries are final (`refine_clips` in `worker/app.py`) and before the clips insert.
Analyze only downloads **audio** today, so frames need a small video fetch:
- **YouTube projects:** for each clip, one yt-dlp `--download-sections "*START-START+2"` call at ≤720p through the existing proxy, then `ffmpeg -ss … -frames:v 1` and a 9:16 centre crop (the same crop math the render uses), saved as JPEG.
- **Upload projects:** the full source is already cached on the Volume, so it's one `ffmpeg` seek per clip, with no download.
- Store at `clips/<user>/<project>/<clip>-frame.jpg` and add a nullable `clips.frame_path` column (one migration).

## Cost per episode (5–7 clips)
- **Proxy bandwidth:** about 1–1.5 MB per 2-second 720p section, so **≈ 7–10 MB per episode**. At Webshare's residential rate that's roughly **$0.03–0.07** per episode. Uploads cost $0.
- **Storage:** 540×960 JPEG ≈ 60–90 KB each, so **≈ 0.5 MB per episode**, which is negligible on Supabase Storage.
- **No AI cost.** Claude isn't involved.

## Added processing time
About **10–30 s per episode**: the section fetches run in parallel, plus ~0.3 s of ffmpeg per clip. Analyze already takes 6–10 min for an hour of video.
If a fetch fails, the analyze still succeeds: frames are best-effort, never a reason to fail the run.

## Fallback while a frame is missing (old episodes, failures)
The row keeps today's layout: the 16:9 source thumbnail **letterboxed inside** the 9:16 `Frame` (never cropped), with a `ce-pulse` plate until it loads.
Old episodes can get frames by re-running only this step (cheap, no Claude). That would be a separate "Get frames" action, if wanted.

## Alternative considered
YouTube storyboard sprites (free, already public) are only ~160×90 and 16:9, which is too small and blurry for a 9:16 crop. Rejected.

**Recommendation:** approve the section-fetch approach. ≈ $0.05 and ≈ 20 s per episode buys the contact sheet.
