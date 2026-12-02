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

# Length follows the idea; this is only a safety ceiling. A clip that
# runs past it is clamped to the last sentence that fits, and the end
# check runs again on the clamped range. It's flagged (not rendered
# until a human retrims) only if that check can't confirm a real end.
MAX_CLIP_SECONDS = 300.0
MIN_CLIP_SECONDS = 15.0
# A refinement pass may nudge a clip; it may not collapse one. A pass
# whose result is shorter than this, or keeps less than SHRINK_KEEP of
# the range it was given, is treated as a model error and ignored.
SHRINK_FLOOR_S = 20.0
SHRINK_KEEP = 0.35
CONTEXT_WINDOW_S = 90.0
# Start pass: how much lead-in before / how much of the clip it sees.
START_BEFORE_S = 60.0
START_INTO_S = 60.0
PAUSE_MIN_S = 0.30
PAUSE_SEARCH_S = 1.5

FLAG_HIT_MAX = "hit_max_duration"

# Openers that are never allowed: the clip would start leaning on
# something the viewer didn't hear. Enforced in code — the model will
# happily rationalise "So my question is…" as a fine cold open.
# (Back-pointing pronouns need judgement — "It feels like…" is fine,
# "It was the worst call" isn't — so those are left to the start pass.)
_BANNED_OPEN = re.compile(r"^(and|so|but|because|or|which)\b", re.I)
# Leading words that can be cut off at the word level when the rest of
# the sentence stands on its own ("So in the early 90s…" → "In the
# early 90s…"). "because"/"which"/"or" change meaning — never stripped.
_STRIPPABLE = {"so", "and", "but", "well", "yeah", "um", "uh", "okay", "ok"}
_QUOTE_CHARS = "\"'“”‘’-—… "


def _first_word(text: str) -> str:
    m = re.match(r"[A-Za-z']+", text.strip().lstrip(_QUOTE_CHARS))
    return m.group(0).lower() if m else ""


def weak_open(text: str) -> bool:
    return bool(_BANNED_OPEN.match(text.strip().lstrip(_QUOTE_CHARS)))


def strip_lead_words(sentence: dict, words: list[dict] | None) -> int:
    """How many leading filler/connector words to cut from the opening
    sentence so it starts cold (0 if not possible). Needs word timings,
    and at least 4 words must remain."""
    if not words or sentence.get("w0") is None:
        return 0
    w0, w1 = sentence["w0"], sentence["w1"]
    k = 0
    while w0 + k <= w1 and _first_word(words[w0 + k]["text"]) in _STRIPPABLE:
        k += 1
    if k == 0 or (w1 - (w0 + k) + 1) < 4:
        return 0
    return k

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

BOUNDARY_SYSTEM = """You fix the boundaries of video clips cut from a long podcast/interview transcript.

Each transcript line is one sentence: `[S<id> <timestamp> | <offset>] text`, where offset is seconds relative to the proposed clip start.

You'll get a clip title, its key quote, a proposed start/end sentence, and the sentences around it. Decide:
- start_id: the sentence where THIS thought begins. Include a host's setup question or earlier setup only if the payoff depends on it.
- end_id: the last sentence that is still part of THIS thought — the sentence right before the conversation moves on (a new question, a different topic, a tangent, the host changing subject, banter).

Length follows the idea. A clip can be 15 seconds or 3+ minutes — whatever the thought actually takes. Never cut a thought short, never end mid-argument or before the payoff, and never run on into the next topic. If the proposed range contains two separate topics, keep the one that matches the title and key quote.

Return ONLY JSON: {"start_id": <int>, "end_id": <int>, "reason": "<one short sentence>"}"""


START_SYSTEM = """You choose the opening sentence of a video clip. The clip will be posted on its own, so its first sentence is the hook a cold viewer hears.

Each line is one sentence: `[S<id> <timestamp> | <offset>] text`, offset = seconds relative to the current start.

Rules for the opening sentence:
- It must work cold. It must NOT begin with "and", "so", "but", "because", "or", "which", or a pronoun/reference that points back to something the viewer didn't hear ("it", "that", "he", "they", "this" referring to earlier talk).
- No slow lead-ins: skip throat-clearing, pleasantries, filler, "yeah, great question", or a meandering run-up before the point gets going.
- Do NOT cut setup the payoff depends on. If the payoff only makes sense with an earlier sentence (the question being answered, the claim being proven, the person being talked about), start there instead — earlier is allowed.
- Prefer, in order: a clear question that frames the clip, a bold self-contained claim, or the first sentence that names the subject.

Pick start_id from the ids shown. Return ONLY JSON: {"start_id": <int>, "reason": "<one short sentence>"}"""


VERIFY_SYSTEM = """You check whether a video clip stays on topic until its last sentence.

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

    return a, b, why


def start_pass(
    clip: dict, sentences: list[dict], ask_json: AskJson
) -> tuple[int, str]:
    """Pick a cold-open start. May move earlier (to keep setup the
    payoff needs) or later (to skip a weak/slow lead-in), but never
    past end_id."""
    s_id, e_id = clip["start_id"], clip["end_id"]
    t0 = sentences[s_id]["start"]
    lo = s_id
    while lo > 0 and sentences[lo - 1]["start"] >= t0 - START_BEFORE_S:
        lo -= 1
    hi = s_id
    while hi < e_id and sentences[hi + 1]["start"] <= t0 + START_INTO_S:
        hi += 1
    user = (
        f"Clip title: {clip.get('title', '')}\n"
        f"Key quote: {clip.get('pull_quote', '')}\n"
        f"Current start: S{s_id}. Clip ends at S{e_id} "
        f"({span_seconds(sentences, s_id, e_id):.0f}s from the current start).\n\n"
        f"Lead-in and opening (S{lo}–S{hi}):\n"
        f"{format_sentences(sentences, lo, hi, offset_from=t0)}"
    )
    try:
        res = ask_json(START_SYSTEM, user, 300)
        new = coerce_id(res.get("start_id"))
        if new is None or not (lo <= new <= hi):
            new, why = s_id, f"start pass returned invalid id {res!r:.120}"
        else:
            why = str(res.get("reason") or "")[:300]
    except Exception as e:
        return s_id, f"start pass error: {type(e).__name__}: {e}"[:300]

    if not weak_open(sentences[new]["text"]):
        return new, why
    # Banned opener: one re-ask that names the violation.
    word = _first_word(sentences[new]["text"])
    user2 = (
        f"{user}\n\nS{new} begins with \"{word}\" — that is not allowed as "
        f"an opening. Pick a different start_id whose sentence works cold "
        f"(earlier if the payoff needs that setup, later to skip it)."
    )
    try:
        res = ask_json(START_SYSTEM, user2, 300)
        alt = coerce_id(res.get("start_id"))
        if alt is not None and lo <= alt <= hi and not weak_open(sentences[alt]["text"]):
            return alt, f"{why} → re-asked (S{new} opens with '{word}'): {str(res.get('reason') or '')[:200]}"
    except Exception:
        pass
    return new, f"{why} (still opens with '{word}' after re-ask)"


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


def shrink_ok(sentences: list[dict], old: tuple[int, int], new: tuple[int, int]) -> bool:
    """False when a pass would collapse the clip (see SHRINK_FLOOR_S)."""
    before = span_seconds(sentences, *old)
    after = span_seconds(sentences, *new)
    if after >= before:
        return True
    return after >= min(SHRINK_FLOOR_S, before) and after >= SHRINK_KEEP * before


def clamp_to_max(sentences: list[dict], a: int, b: int) -> tuple[int, bool]:
    """If S{a}..S{b} runs past MAX_CLIP_SECONDS, return the last end id
    that fits (and True). A single sentence longer than the max is
    left alone — the time clamp in refine_clips handles it."""
    if span_seconds(sentences, a, b) <= MAX_CLIP_SECONDS:
        return b, False
    limit = sentences[a]["start"] + MAX_CLIP_SECONDS
    while b > a and sentences[b]["end"] > limit:
        b -= 1
    return b, True


def duration_flag(hit_max_unconfirmed: bool) -> str | None:
    """Flag only clips that hit the ceiling without a confirmed end.
    Long clips that end on their own are never flagged."""
    return FLAG_HIT_MAX if hit_max_unconfirmed else None


def refine_clips(
    raw_clips: list[dict],
    sentences: list[dict],
    words: list[dict] | None,
    ask_json: AskJson,
    *,
    max_workers: int = 6,
    log: Callable[[str], None] = print,
) -> list[dict]:
    """Boundary pass → start pass → end check → max clamp → pause
    snapping, on every pass-1 clip.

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
        if shrink_ok(sentences, (c["start_id"], c["end_id"]), (a, b)):
            c = {**c, "start_id": a, "end_id": b}
            notes.append(f"p2 S{a}-S{b} ({why})")
        else:
            notes.append(f"p2 REJECTED S{a}-S{b}: would collapse the clip ({why})")
        new_start, why = start_pass(c, sentences, ask_json)
        if new_start != c["start_id"] and not shrink_ok(
            sentences, (c["start_id"], c["end_id"]), (new_start, c["end_id"])
        ):
            notes.append(f"start REJECTED S{c['start_id']}→S{new_start}: would collapse the clip ({why})")
        elif new_start != c["start_id"]:
            notes.append(f"start S{c['start_id']}→S{new_start} ({why})")
            c["start_id"] = new_start
        else:
            notes.append("start ok")
        if weak_open(sentences[c["start_id"]]["text"]):
            notes.append("WARN weak-looking open")
        last, why = verify_pass(c, sentences, ask_json)
        if last < c["end_id"] and not shrink_ok(
            sentences, (c["start_id"], c["end_id"]), (c["start_id"], last)
        ):
            notes.append(f"p3 REJECTED trim S{c['end_id']}→S{last}: would collapse the clip ({why})")
        elif last < c["end_id"]:
            notes.append(f"p3 trim S{c['end_id']}→S{last} ({why})")
            c["end_id"] = last
        else:
            notes.append("p3 ok")
        end_id, clamped = clamp_to_max(sentences, c["start_id"], c["end_id"])
        unconfirmed = False
        if clamped:
            notes.append(f"clamped S{c['end_id']}→S{end_id} at {MAX_CLIP_SECONDS:.0f}s max")
            c["end_id"] = end_id
            # Re-run the end check on the clamped range: if it's on topic
            # to the last sentence (or trims to a real ending) the clip
            # stands; only an unconfirmed end stays flagged.
            last, why = verify_pass(c, sentences, ask_json)
            if why.startswith(("verify pass error", "verify pass returned invalid")):
                unconfirmed = True
                notes.append(f"post-clamp end check failed ({why})")
            elif last < c["end_id"] and not shrink_ok(
                sentences, (c["start_id"], c["end_id"]), (c["start_id"], last)
            ):
                unconfirmed = True
                notes.append(f"post-clamp trim REJECTED S{c['end_id']}→S{last} ({why})")
            elif last < c["end_id"]:
                notes.append(f"post-clamp trim S{c['end_id']}→S{last} ({why})")
                c["end_id"] = last
            else:
                notes.append(f"post-clamp end check: on-topic through S{last}")
        return {**c, "_notes": notes, "_unconfirmed": unconfirmed}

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
        unconfirmed = c.pop("_unconfirmed", False)
        # Cut a leading "So/And/But…" at the word level when the rest of
        # the opening sentence stands on its own.
        k = strip_lead_words(s, words)
        if k:
            start_t = max(float(words[s["w0"] + k]["start"]) - 0.03, prev_end)
            c["_notes"].append(
                f"stripped opener {' '.join(words[s['w0'] + i]['text'] for i in range(k))!r}"
            )
            c["opening_text"] = " ".join(
                words[i]["text"] for i in range(s["w0"] + k, s["w1"] + 1)
            )
        if end_t - start_t > MAX_CLIP_SECONDS:  # single over-long sentence
            end_t, unconfirmed = start_t + MAX_CLIP_SECONDS, True
        start_t, end_t = round(start_t, 2), round(end_t, 2)
        dur = end_t - start_t
        if dur < MIN_CLIP_SECONDS:
            log(f"[clips] drop {c.get('title')!r}: {dur:.1f}s after refinement · {' | '.join(c['_notes'])}")
            continue
        flag = duration_flag(unconfirmed)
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
