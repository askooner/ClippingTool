"""Clip boundary pipeline.

Why this exists: Claude used to pick clips by emitting raw
`start_seconds` / `end_seconds` read off coarse 5-15s whisper
segments. That drifted, and our downstream "realign" / snap logic
padded ranges outward (±30s realign, +12s end snap), so clips
routinely ran to the duration cap long after the idea had ended.

Now:
  1. Whisper word timestamps → numbered sentences (`build_sentences`).
  2. Selection pass: Claude sees `[S12 3:04] text` lines and returns
     sentence IDs (start_id, end_id). Code converts IDs → times.
  3. Boundary pass (per clip): ~90s of sentences either side of the
     pick; Claude says where the thought starts and on which
     sentence the conversation moves on.
  4. Verification pass (per clip): final clip transcript + title;
     Claude names the last on-topic sentence; we trim to it (never
     extend).
  5. Cut points snap to the nearest >300ms pause in word timings.
  6. Anything that lands on / over MAX_CLIP_SECONDS is flagged
     (`boundary_flag`) and is not rendered until a human retrims it.

Everything here is pure Python except the `ask_json` callable that
the caller injects, so it can be unit-tested without Modal or the
Anthropic API.
"""

from __future__ import annotations

import json
import re
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Callable

MAX_CLIP_SECONDS = 120.0
MIN_CLIP_SECONDS = 5.0
# A clip whose duration is within this tolerance of the cap is treated
# as "landed on the max" — almost always a sign the end was chosen by
# the limit, not by the thought ending.
MAX_TOLERANCE_S = 1.0
CONTEXT_WINDOW_S = 90.0
# Boundary-pass results longer than this get one "tighten" re-ask.
TARGET_MAX_SECONDS = 60.0
PAUSE_MIN_S = 0.30
PAUSE_SEARCH_S = 1.5

FLAG_HIT_MAX = "hit_max_duration"
FLAG_OVER_MAX = "over_max_duration"

AskJson = Callable[[str, str, int], Any]  # (system, user, max_tokens) -> parsed JSON


# ─────────────────────────────────────────────────────────────────────
# Sentences
# ─────────────────────────────────────────────────────────────────────

_TERMINAL = re.compile(r"[.?!…]+[\"'”’)\]]*$")


def build_sentences(
    words: list[dict] | None,
    segments: list[dict] | None = None,
    *,
    max_words: int = 45,
    split_gap_s: float = 1.2,
) -> list[dict]:
    """Group word timings into sentences.

    Splits on terminal punctuation, on long silences (speaker change /
    unpunctuated stop), and hard-caps very long run-ons. Falls back to
    whisper segments if no word timings are available.

    Returns [{id, start, end, text, w0, w1}] where w0..w1 (inclusive)
    index into `words` (None when built from segments)."""
    out: list[dict] = []
    if words:
        cur: list[int] = []

        def flush() -> None:
            if not cur:
                return
            text = " ".join(words[i]["text"] for i in cur).strip()
            text = re.sub(r"\s+([,.?!;:])", r"\1", text)
            out.append({
                "id": len(out),
                "start": float(words[cur[0]]["start"]),
                "end": float(words[cur[-1]]["end"]),
                "text": text,
                "w0": cur[0],
                "w1": cur[-1],
            })
            cur.clear()

        for i, w in enumerate(words):
            if cur:
                gap = float(w["start"]) - float(words[cur[-1]]["end"])
                if gap >= split_gap_s:
                    flush()
            cur.append(i)
            if _TERMINAL.search(w["text"].strip()) or len(cur) >= max_words:
                flush()
        flush()
        return out

    for s in segments or []:
        out.append({
            "id": len(out),
            "start": float(s["start"]),
            "end": float(s["end"]),
            "text": s["text"].strip(),
            "w0": None,
            "w1": None,
        })
    return out


def fmt_mmss(seconds: float) -> str:
    seconds = max(0.0, seconds)
    h = int(seconds // 3600)
    m = int((seconds % 3600) // 60)
    s = int(seconds % 60)
    return f"{h}:{m:02d}:{s:02d}" if h else f"{m}:{s:02d}"


def format_sentences(
    sentences: list[dict], lo: int = 0, hi: int | None = None,
    offset_from: float | None = None,
) -> str:
    """`[S12 3:04] text` lines for ids lo..hi inclusive. With
    offset_from, lines also carry seconds relative to that time
    (`[S12 3:04 | +18s]`) so the model can see clip durations
    directly instead of doing timestamp arithmetic."""
    hi = len(sentences) - 1 if hi is None else hi
    def tag(s: dict) -> str:
        if offset_from is None:
            return f"S{s['id']} {fmt_mmss(s['start'])}"
        return f"S{s['id']} {fmt_mmss(s['start'])} | {s['start'] - offset_from:+.0f}s"
    return "\n".join(f"[{tag(s)}] {s['text']}" for s in sentences[lo : hi + 1])


def span_seconds(sentences: list[dict], a: int, b: int) -> float:
    return sentences[b]["end"] - sentences[a]["start"]


def sentence_window(sentences: list[dict], start_id: int, end_id: int, pad_s: float) -> tuple[int, int]:
    """Ids covering [start - pad_s, end + pad_s]."""
    t0 = sentences[start_id]["start"] - pad_s
    t1 = sentences[end_id]["end"] + pad_s
    lo = start_id
    while lo > 0 and sentences[lo - 1]["start"] >= t0:
        lo -= 1
    hi = end_id
    while hi < len(sentences) - 1 and sentences[hi + 1]["end"] <= t1:
        hi += 1
    return lo, hi


# ─────────────────────────────────────────────────────────────────────
# ID coercion
# ─────────────────────────────────────────────────────────────────────

def coerce_id(v: Any) -> int | None:
    """Accept 12, "12", "S12", 12.0. None for anything else."""
    if isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return int(v)
    if isinstance(v, str):
        m = re.fullmatch(r"\s*[Ss]?(\d+)\s*", v)
        if m:
            return int(m.group(1))
    return None


def valid_range(a: int | None, b: int | None, lo: int, hi: int) -> bool:
    return a is not None and b is not None and lo <= a <= b <= hi


# ─────────────────────────────────────────────────────────────────────
# Pause snapping
# ─────────────────────────────────────────────────────────────────────

def _gaps(words: list[dict]) -> list[tuple[float, float]]:
    """(silence_start, silence_end) for every inter-word gap > PAUSE_MIN_S."""
    out = []
    for a, b in zip(words, words[1:]):
        if float(b["start"]) - float(a["end"]) > PAUSE_MIN_S:
            out.append((float(a["end"]), float(b["start"])))
    return out


def snap_start(t: float, words: list[dict] | None, gaps: list[tuple[float, float]] | None = None) -> float:
    """Move a start cut into the nearest >300ms pause at/near t.
    The cut lands just before the next word (≤0.2s lead-in)."""
    if not words:
        return t
    gaps = _gaps(words) if gaps is None else gaps
    best = None
    for g0, g1 in gaps:
        if abs(g1 - t) <= PAUSE_SEARCH_S and (best is None or abs(g1 - t) < abs(best[1] - t)):
            best = (g0, g1)
    if best is None:
        return t
    g0, g1 = best
    return round(max(g0, g1 - 0.2), 2)


def snap_end(t: float, words: list[dict] | None, gaps: list[tuple[float, float]] | None = None) -> float:
    """Move an end cut into the nearest >300ms pause at/near t.
    The cut lands just after the last word (≤0.25s tail)."""
    if not words:
        return t
    gaps = _gaps(words) if gaps is None else gaps
    best = None
    for g0, g1 in gaps:
        if abs(g0 - t) <= PAUSE_SEARCH_S and (best is None or abs(g0 - t) < abs(best[0] - t)):
            best = (g0, g1)
    if best is None:
        return t
    g0, g1 = best
    return round(min(g1, g0 + 0.25), 2)


# ─────────────────────────────────────────────────────────────────────
# LLM passes
# ─────────────────────────────────────────────────────────────────────

BOUNDARY_SYSTEM = """You fix the boundaries of short-form video clips cut from a long podcast/interview transcript.

Each transcript line is one sentence: `[S<id> <timestamp> | <offset>] text`, where offset is seconds relative to the proposed clip start — use it to see how long a clip is.

You'll get a clip title, its key quote, a proposed start/end sentence, and the sentences around it. Decide:
- start_id: the sentence where THIS specific thought begins. Include a host's setup question only if the answer doesn't make sense without it. Don't start on a sentence that depends on something said before it ("And that's why…", "So…" referring back).
- end_id: the last sentence that is still about THIS thought — the sentence right before the conversation moves on (a new question, a new example about something else, a tangent, the host changing subject, banter).

The clip must be as short as the idea. 10-40 seconds is normal. Over 60 seconds is only acceptable for ONE continuous story whose payoff needs the setup — not for a section that covers several related points (pick the single strongest point instead). Never extend a clip just to make it longer, and never include the start of the next topic. If the proposed boundaries include more than one point, keep the one that matches the title and key quote and cut the rest.

Return ONLY JSON: {"start_id": <int>, "end_id": <int>, "reason": "<one short sentence>"}"""


VERIFY_SYSTEM = """You check whether a short video clip stays on topic until its last sentence.

You'll get the clip title and the clip's full transcript, one sentence per line as `[S<id> <timestamp> | <offset>] text` (offset = seconds since clip start).

Find the LAST sentence that is still about the clip's title/topic. Everything after it — the conversation moving to a new point, a new question, a tangent, a reaction, filler — will be trimmed off. If every sentence is on topic, return the id of the final sentence.

Return ONLY JSON: {"last_on_topic_id": <int>, "reason": "<one short sentence>"}"""


def boundary_pass(
    clip: dict, sentences: list[dict], ask_json: AskJson
) -> tuple[int, int, str]:
    s_id, e_id = clip["start_id"], clip["end_id"]
    lo, hi = sentence_window(sentences, s_id, e_id, CONTEXT_WINDOW_S)
    user = (
        f"Clip title: {clip.get('title', '')}\n"
        f"Key quote: {clip.get('pull_quote', '')}\n"
        f"Proposed: start S{s_id} → end S{e_id} "
        f"({sentences[e_id]['end'] - sentences[s_id]['start']:.0f}s)\n\n"
        f"Sentences S{lo}–S{hi}:\n"
        f"{format_sentences(sentences, lo, hi, offset_from=sentences[s_id]['start'])}"
    )
    try:
        res = ask_json(BOUNDARY_SYSTEM, user, 400)
        a, b = coerce_id(res.get("start_id")), coerce_id(res.get("end_id"))
        if not valid_range(a, b, lo, hi):
            return s_id, e_id, f"boundary pass returned invalid ids {res!r:.120}"
        why = str(res.get("reason") or "")[:300]
    except Exception as e:  # keep pass-1 ids on any failure
        return s_id, e_id, f"boundary pass error: {type(e).__name__}: {e}"[:300]

    dur = span_seconds(sentences, a, b)
    if dur <= TARGET_MAX_SECONDS:
        return a, b, why
    # Too long: one tighten re-ask, restricted to the chosen span.
    user2 = (
        f"Clip title: {clip.get('title', '')}\n"
        f"Key quote: {clip.get('pull_quote', '')}\n\n"
        f"This span (S{a}–S{b}) is {dur:.0f}s — too long for one idea. "
        f"Pick the tightest self-contained span INSIDE it that delivers the "
        f"idea in the title (aim for 10-40s, at most {TARGET_MAX_SECONDS:.0f}s "
        f"unless it is one continuous story that cannot be cut).\n\n"
        f"{format_sentences(sentences, a, b, offset_from=sentences[a]['start'])}"
    )
    try:
        res = ask_json(BOUNDARY_SYSTEM, user2, 400)
        a2, b2 = coerce_id(res.get("start_id")), coerce_id(res.get("end_id"))
        if valid_range(a2, b2, a, b):
            return a2, b2, (
                f"{why} → tightened {dur:.0f}s→{span_seconds(sentences, a2, b2):.0f}s: "
                f"{str(res.get('reason') or '')[:200]}"
            )
        return a, b, f"{why} (tighten returned invalid ids)"
    except Exception as e:
        return a, b, f"{why} (tighten error: {type(e).__name__})"


def verify_pass(
    clip: dict, sentences: list[dict], ask_json: AskJson
) -> tuple[int, str]:
    s_id, e_id = clip["start_id"], clip["end_id"]
    user = (
        f"Clip title: {clip.get('title', '')}\n\n"
        f"Clip transcript:\n"
        f"{format_sentences(sentences, s_id, e_id, offset_from=sentences[s_id]['start'])}"
    )
    try:
        res = ask_json(VERIFY_SYSTEM, user, 300)
        last = coerce_id(res.get("last_on_topic_id"))
        if last is not None and s_id <= last <= e_id:
            return last, str(res.get("reason") or "")[:300]
        return e_id, f"verify pass returned invalid id {res!r:.120}"
    except Exception as e:
        return e_id, f"verify pass error: {type(e).__name__}: {e}"[:300]


def duration_flag(duration: float) -> str | None:
    if duration > MAX_CLIP_SECONDS + MAX_TOLERANCE_S:
        return FLAG_OVER_MAX
    if duration >= MAX_CLIP_SECONDS - MAX_TOLERANCE_S:
        return FLAG_HIT_MAX
    return None


def refine_clips(
    raw_clips: list[dict],
    sentences: list[dict],
    words: list[dict] | None,
    ask_json: AskJson,
    *,
    max_workers: int = 6,
    log: Callable[[str], None] = print,
) -> list[dict]:
    """Run pass 2 + pass 3 + snapping on every pass-1 clip.

    Input clips carry start_id / end_id (any form coerce_id accepts).
    Output clips gain start_seconds, end_seconds, start_id, end_id,
    boundary_flag, boundary_log. Clips with unusable ids are dropped;
    clips that collapse below MIN_CLIP_SECONDS are dropped."""
    n = len(sentences)
    gaps = _gaps(words) if words else None

    prepared: list[dict] = []
    for c in raw_clips:
        a, b = coerce_id(c.get("start_id")), coerce_id(c.get("end_id"))
        if not valid_range(a, b, 0, n - 1):
            log(f"[clips] drop {c.get('title')!r}: bad ids start={c.get('start_id')!r} end={c.get('end_id')!r}")
            continue
        prepared.append({**c, "start_id": a, "end_id": b, "_p1": (a, b)})

    def work(c: dict) -> dict:
        notes = [f"p1 S{c['start_id']}-S{c['end_id']}"]
        a, b, why = boundary_pass(c, sentences, ask_json)
        c = {**c, "start_id": a, "end_id": b}
        notes.append(f"p2 S{a}-S{b} ({why})")
        last, why = verify_pass(c, sentences, ask_json)
        if last < c["end_id"]:
            notes.append(f"p3 trim S{c['end_id']}→S{last} ({why})")
            c["end_id"] = last
        else:
            notes.append("p3 ok")
        return {**c, "_notes": notes}

    with ThreadPoolExecutor(max_workers=max_workers) as pool:
        refined = list(pool.map(work, prepared))

    out: list[dict] = []
    for c in refined:
        s, e = sentences[c["start_id"]], sentences[c["end_id"]]
        start_t = snap_start(s["start"], words, gaps)
        end_t = snap_end(e["end"], words, gaps)
        # Snapping must never cross into a neighbouring sentence.
        prev_end = sentences[c["start_id"] - 1]["end"] if c["start_id"] > 0 else 0.0
        next_start = sentences[c["end_id"] + 1]["start"] if c["end_id"] + 1 < n else float("inf")
        start_t = max(start_t, prev_end) if start_t < s["start"] else start_t
        start_t = min(start_t, s["start"])
        end_t = min(end_t, next_start) if end_t > e["end"] else end_t
        end_t = max(end_t, e["end"])
        start_t, end_t = round(start_t, 2), round(end_t, 2)
        dur = end_t - start_t
        if dur < MIN_CLIP_SECONDS:
            log(f"[clips] drop {c.get('title')!r}: {dur:.1f}s after refinement · {' | '.join(c['_notes'])}")
            continue
        flag = duration_flag(dur)
        c.pop("_p1", None)
        notes = c.pop("_notes")
        out.append({
            **c,
            "start_seconds": start_t,
            "end_seconds": end_t,
            "boundary_flag": flag,
            "boundary_log": " | ".join(notes),
        })
        log(
            f"[clips] {c.get('title')!r} {fmt_mmss(start_t)}–{fmt_mmss(end_t)} "
            f"({dur:.1f}s){' FLAG=' + flag if flag else ''} · {' | '.join(notes)}"
        )
    out.sort(key=lambda c: c["start_seconds"])
    return out


def parse_json_loose(raw: str) -> Any:
    """Strip fences / prose and parse the first JSON object or array."""
    raw = re.sub(r"^```(?:json)?\s*", "", raw.strip())
    raw = re.sub(r"\s*```$", "", raw)
    starts = [i for i in (raw.find("{"), raw.find("[")) if i != -1]
    if not starts:
        raise ValueError(f"no JSON in: {raw[:200]!r}")
    i = min(starts)
    j = max(raw.rfind("}"), raw.rfind("]"))
    chunk = raw[i : j + 1]
    try:
        return json.loads(chunk)
    except json.JSONDecodeError:
        import json_repair  # available in the heavy image
        return json_repair.loads(chunk)
