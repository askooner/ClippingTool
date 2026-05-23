#!/usr/bin/env python3
"""List Typefully drafts and flag the ones with mismatched video filenames.

The clip-it.py pipeline names every shipped file as `NN_<slug>_CAPTIONED.mp4`
(or `_VERTICAL.mp4`), and the Typefully draft title is `NN — <slug>`. If the
slug in the filename doesn't match the slug in the title, the draft has the
wrong video attached — the symptom of the cross-episode stale-cache bug.

Two-phase scan:
  Phase 1 — list every draft across every configured social-set (fast, light).
            Filter to drafts whose title matches the "NN — slug" pattern (those
            are the only ones clip-it.py could have shipped). Skip everything
            else; it can't be from clip-it.py and won't carry the bug.
  Phase 2 — for each filtered draft, GET /drafts/{id} to fetch full detail
            (the list response only carries id + title + tags, not media).
            Then GET /media/{id} for the attached video's filename.
  Phase 3 — compare title slug vs filename slug; flag mismatches.

Usage:
    python3 scripts/list_drafts.py                  # scan ALL configured social-sets
    python3 scripts/list_drafts.py 187212           # scan only one social-set
    python3 scripts/list_drafts.py --bad-only       # show only mismatched drafts
    python3 scripts/list_drafts.py --tag <tag>      # filter to drafts with a tag
    python3 scripts/list_drafts.py --debug          # write 1 raw draft JSON to
                                                    # /tmp/typefully_draft_sample.json
                                                    # if media extraction returns
                                                    # zero across the board.

Reads TYPEFULLY_API_KEY and every TYPEFULLY_SOCIAL_SET_* env var from
applovin-clips-test/.env automatically.
"""

import json
import os
import re
import sys
import urllib.request
import urllib.error
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
API_BASE = "https://api.typefully.com/v2"


def load_env_file(path: Path):
    if not path.exists():
        return
    for raw in path.read_text().splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, _, v = line.partition("=")
        k = k.strip()
        v = v.strip()
        if v.startswith('"') and v.endswith('"'):
            v = v[1:-1]
        elif v.startswith("'") and v.endswith("'"):
            v = v[1:-1]
        if k and k not in os.environ:
            os.environ[k] = v


load_env_file(ROOT / ".env")
API_KEY = os.environ.get("TYPEFULLY_API_KEY", "")


def http_get(url: str):
    """GET with bearer auth. Returns (status, parsed_body | error_string)."""
    headers = {"Authorization": f"Bearer {API_KEY}"}
    req = urllib.request.Request(url, method="GET", headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            return resp.status, json.loads(resp.read().decode() or "null")
    except urllib.error.HTTPError as e:
        return e.code, (e.read().decode(errors="replace") if hasattr(e, "read") else "")
    except Exception as e:
        return 0, f"{type(e).__name__}: {e}"


def collect_social_set_ids() -> dict:
    """Find every TYPEFULLY_SOCIAL_SET* env var with a non-empty value.

    Returns {social_set_id: friendly_name}. Same ID under multiple env names
    gets reported once (env names joined).
    """
    ids: dict = {}
    for k, v in os.environ.items():
        if not k.startswith("TYPEFULLY_SOCIAL_SET"):
            continue
        v = (v or "").strip()
        if not v:
            continue
        friendly = k.replace("TYPEFULLY_SOCIAL_SET_", "") or "DEFAULT"
        if friendly == "ID":
            friendly = "DEFAULT"
        if v in ids:
            ids[v] = f"{ids[v]} / {friendly}"
        else:
            ids[v] = friendly
    return ids


def list_drafts(sid: str, tag_filter: str = "") -> list:
    """Walk pagination and return all drafts for a social-set."""
    drafts: list = []
    url = f"{API_BASE}/social-sets/{sid}/drafts?limit=50"
    while url:
        status, body = http_get(url)
        if status != 200 or not isinstance(body, dict):
            print(
                f"  ! couldn't list drafts for {sid}: status={status} body={str(body)[:200]}",
                file=sys.stderr,
            )
            break
        drafts.extend(body.get("results", body.get("drafts", [])))
        url = body.get("next")
    if tag_filter:
        drafts = [d for d in drafts if _draft_has_tag(d, tag_filter)]
    return drafts


def _draft_has_tag(draft: dict, tag: str) -> bool:
    tags = draft.get("tags") or []
    for t in tags:
        if isinstance(t, str):
            name = t
        elif isinstance(t, dict):
            name = t.get("name", "") or t.get("slug", "")
        else:
            name = ""
        if name.lower() == tag.lower():
            return True
    return False


def fetch_draft_detail(sid: str, did: str, cache: dict) -> dict:
    """GET /drafts/{id} for the full draft body. The list endpoint only
    returns summary info (id, title, tags) — media references live in the
    detail endpoint.
    """
    key = (sid, str(did))
    if key in cache:
        return cache[key]
    status, body = http_get(f"{API_BASE}/social-sets/{sid}/drafts/{did}")
    cache[key] = body if (status == 200 and isinstance(body, dict)) else {}
    return cache[key]


def media_filename(sid: str, mid: str, cache: dict) -> str:
    """GET /media/{id} → file_name. Cached per (sid, mid)."""
    key = (sid, mid)
    if key in cache:
        return cache[key]
    status, body = http_get(f"{API_BASE}/social-sets/{sid}/media/{mid}")
    if status == 200 and isinstance(body, dict):
        fname = body.get("file_name") or body.get("filename") or ""
    else:
        fname = ""
    cache[key] = fname
    return fname


def extract_media_info(draft: dict) -> list:
    """Pull (media_id, inline_filename_if_any) tuples out of a draft.

    Typefully has shifted draft shape between releases. This tries:
      A: platforms[*].posts[*].media_ids = ["abc", ...]
      B: platforms[*].posts[*].media     = [{"id": "abc", "file_name": "..."}, ...]
      C: top-level media / attachments arrays  (defensive — some endpoints)
      D: posts[*].media_ids / posts[*].media  (no platforms wrapper)
    """
    out: list = []

    def _scan_posts(posts):
        for post in posts or []:
            if not isinstance(post, dict):
                continue
            for m in post.get("media_ids", []) or []:
                if isinstance(m, str):
                    out.append((m, ""))
            for m in post.get("media", []) or []:
                if isinstance(m, str):
                    out.append((m, ""))
                elif isinstance(m, dict):
                    out.append(
                        (
                            m.get("id") or m.get("media_id") or "",
                            m.get("file_name") or m.get("filename") or "",
                        )
                    )

    # A + B: platforms wrapper
    platforms = draft.get("platforms", {}) if isinstance(draft, dict) else {}
    for _, p in platforms.items():
        if isinstance(p, dict):
            _scan_posts(p.get("posts", []))
    # D: bare posts
    _scan_posts(draft.get("posts", []))
    # C: top-level arrays
    for key in ("media", "attachments", "media_ids"):
        for m in draft.get(key, []) or []:
            if isinstance(m, str):
                out.append((m, ""))
            elif isinstance(m, dict):
                out.append(
                    (
                        m.get("id") or m.get("media_id") or "",
                        m.get("file_name") or m.get("filename") or "",
                    )
                )

    # Dedupe by ID, preferring entries that carry a filename inline.
    seen: dict = {}
    for mid, fname in out:
        if not mid:
            continue
        if mid not in seen or (not seen[mid] and fname):
            seen[mid] = fname
    return [(mid, seen[mid]) for mid in seen]


# Regex that recognises a clip-it.py-style title: "NN — slug" (optionally with
# " (vertical)" suffix). The em-dash is the canonical separator; we also
# accept a plain hyphen just in case the user hand-edited a title.
PIPELINE_TITLE_RE = re.compile(r"^\s*\d{1,3}\s*[—\-]\s*\S")


def slug_from_title(title: str) -> str:
    if not title:
        return ""
    m = re.match(r"^\s*\d+\s*[—\-]\s*(.+?)(?:\s+\(vertical\))?\s*$", title)
    return m.group(1).strip() if m else title.strip()


def slug_from_filename(fname: str) -> str:
    if not fname:
        return ""
    m = re.match(r"^\d+_(.+?)_(?:CAPTIONED|VERTICAL)(?:_uncap)?\.mp4$", fname)
    return m.group(1).strip() if m else fname.strip()


def normalize_slug(s: str) -> str:
    """Lowercase + strip non-alphanumerics so underscore/hyphen variants match."""
    return re.sub(r"[^a-z0-9]", "", (s or "").lower())


def main():
    if not API_KEY:
        print("ERROR: TYPEFULLY_API_KEY not set in environment / .env", file=sys.stderr)
        sys.exit(1)

    args = sys.argv[1:]
    bad_only = "--bad-only" in args
    debug    = "--debug" in args
    args = [a for a in args if a not in ("--bad-only", "--debug")]

    tag_filter = ""
    if "--tag" in args:
        i = args.index("--tag")
        if i + 1 < len(args):
            tag_filter = args[i + 1]
            args = args[:i] + args[i + 2:]

    only_sid = args[0] if args else ""

    if only_sid:
        ssids = {only_sid: "CLI"}
    else:
        ssids = collect_social_set_ids()
    if not ssids:
        print(
            "ERROR: no TYPEFULLY_SOCIAL_SET_* env vars found, and no ID passed on CLI",
            file=sys.stderr,
        )
        sys.exit(1)

    tag_str = f" (tag={tag_filter})" if tag_filter else ""
    print(f"Scanning {len(ssids)} social-set(s){tag_str}…\n")

    bad_drafts = []
    total_scanned = 0
    total_pipeline = 0
    media_cache: dict = {}
    detail_cache: dict = {}
    debug_dumped = False

    for sid, friendly in ssids.items():
        print(f"━━━ {friendly}  (set {sid}) ━━━")
        drafts = list_drafts(sid, tag_filter=tag_filter)
        total_scanned += len(drafts)
        if not drafts:
            print("  (no drafts)\n")
            continue

        # Filter to drafts that look like clip-it.py shipments. Everything
        # else is either pre-pipeline content, manually-created posts, or
        # drafts with empty titles — none of which can carry the bug.
        pipeline = []
        for d in drafts:
            title = (d.get("draft_title") or d.get("title") or "").strip()
            if PIPELINE_TITLE_RE.match(title):
                pipeline.append(d)
        total_pipeline += len(pipeline)
        print(f"  {len(drafts)} drafts total, {len(pipeline)} look like clip-it.py shipments")
        if not pipeline:
            print()
            continue

        # Fetch full detail for each pipeline draft (the list endpoint
        # doesn't include media). Print a dot per draft for visible progress.
        rows = []
        for i, d in enumerate(pipeline, 1):
            did = d.get("id", "")
            title = (d.get("draft_title") or d.get("title") or "").strip()
            t_slug = slug_from_title(title)

            full = fetch_draft_detail(sid, did, detail_cache) or d
            media = extract_media_info(full)

            # Optional debug dump: if the very first pipeline draft yields no
            # media references at all, dump its JSON so we can adapt the
            # extractor to whatever shape Typefully is returning today.
            if debug and not debug_dumped and not media:
                dump_path = Path("/tmp/typefully_draft_sample.json")
                try:
                    dump_path.write_text(json.dumps(full, indent=2))
                    print(f"\n  [debug] no media found on draft {did}; dumped raw JSON to {dump_path}")
                    print(f"  [debug] share that file so the extractor can be tightened\n")
                except Exception as e:
                    print(f"  [debug] couldn't write dump: {e}")
                debug_dumped = True

            primary_fname = ""
            for mid, fname in media:
                if fname:
                    primary_fname = fname
                    break
            if not primary_fname and media:
                primary_fname = media_filename(sid, media[0][0], media_cache)
            f_slug = slug_from_filename(primary_fname)

            mismatch = bool(t_slug and f_slug and normalize_slug(t_slug) != normalize_slug(f_slug))
            no_media = not media
            status = (
                "BAD" if mismatch
                else "no-media" if no_media
                else "ok" if (t_slug and f_slug)
                else "?"
            )
            rows.append({
                "id": did,
                "title": title,
                "filename": primary_fname,
                "status": status,
            })
            if mismatch:
                bad_drafts.append((sid, did, title, primary_fname))
            # progress dot every 5 drafts so user knows it's working
            if i % 5 == 0:
                print(f"  …checked {i}/{len(pipeline)}")

        for r in rows:
            if bad_only and r["status"] != "BAD":
                continue
            mark = {"BAD": "✗", "ok": "·", "no-media": "○", "?": "?"}[r["status"]]
            t = r["title"][:55]
            f = (r["filename"] or "(no media)")[:55]
            print(f'  {mark} [{r["id"]:>10}] {t:<55}  ←  {f}')
        print()

    print("─" * 70)
    print(f"Total drafts scanned:        {total_scanned}")
    print(f"Clip-it.py-shaped drafts:    {total_pipeline}")
    print(f"Mismatched (BAD):            {len(bad_drafts)}")

    if bad_drafts:
        print("\nBAD drafts (Typefully has no DELETE API — open each and delete in the UI):")
        for sid, did, title, fname in bad_drafts:
            print(f"  {did}   title={title!r}")
            print(f"               wrong video: {fname}")
            print(f"               https://typefully.com/?d={did}")


if __name__ == "__main__":
    main()
