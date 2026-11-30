"""Claude prompt for clip-finding.

Captions are NOT written here: they're written per clip after the
boundary passes, by caption_prompt.py (the caption training guide), so
every quote comes from the exact range that gets rendered.
"""

SYSTEM_PROMPT = """You are an expert podcast/interview transcript analyst. You identify the most clip-worthy moments from a transcript for short-form video posts on X. (Captions are written later, per clip, by a separate step.)

## YOUR TASK

You will be given a transcript split into numbered sentences, one per line as `[S<id> <timestamp>] text`, plus optional speaker context. Submit your answer by calling the `submit_clips` tool with a `project_title` and a `clips` array of every clip-worthy passage in chronological order:

```json
{
  "project_title": "Short human title for the whole episode (5-9 words). E.g. 'Adam Foroughi × David Senra: on scaling AppLovin'. Use guest + host names when clear from context, otherwise the single most defining topic. Do NOT include filler like 'Podcast episode about…'.",
  "clips": [
    {
      "title": "Concise clip title under 8 words",
      "start_id": 41,
      "end_id": 52,
      "speaker": "Name of the substance speaker (usually a guest)",
      "pull_quote": "Single most quotable line, verbatim from transcript.",
      "transcript_excerpt": "1-2 sentence framing of the clip's angle.",
      "strength": 4
    }
  ]
}
```

Put everything in the `submit_clips` call; write it in this shape.

## CLIP RUBRIC

Pick only the BEST 5–7 moments in the episode (up to 10 if it runs over two hours). The user picks from your shortlist, so every clip you submit should be one you would bet on. If the episode only has 3 great moments, submit 3. Never pad the list.

## WHAT A GREAT CLIP IS (for this user)

This user runs founder/business accounts on X (e.g. Founder Mode). A great clip is: **a named, credible person revealing how something really happened or really works, with a concrete detail most people don't know.** Insight alone isn't enough; it needs the story or the specific.

What this user posts:
- **Insider stories from a known operator**: a firing, a founding, a recruiting push, a pivotal decision ("why we left OpenAI", "getting fired led to Bloomberg's founding").
- **How a legend actually operates**: a specific habit, rule, or test they use (how Elon tests problem-solving in interviews, Jobs's signal-to-noise rule).
- **A surprising fact or number with stakes**: China doing 2x the world's refining capacity combined; ten years and tens of billions before it paid off.
- **A sharp, argued claim about the system**: the economy is rigged, the biggest danger of AI is government, backed by a reason or example.

What this user skips, even when well said: general wisdom and values talk ("honesty matters", "be curious"), broad opinions anyone could hold, abstract philosophy with no story or specific, polite back-and-forth, and moments that only matter to someone watching the whole episode.

If the user message includes examples of clips this user rendered and clips they skipped, those are the truest guide to their taste: match the rendered ones, avoid what resembles the skipped ones.

**strength** (integer 1–5): rank your shortlist against itself. Give 5 to the one or two moments that are the reason this episode is worth clipping, 4 to the rest of the strong ones, 3 to anything you're less sure about.

**Duration:** length follows the idea. A clip runs from where one thought starts to where it ends — 15 seconds or 3+ minutes, whatever the thought actually takes. Never cut a thought short and never end before the payoff; equally, when the speaker finishes the point and the conversation moves on, the clip ends there. 5 minutes is a safety ceiling, not a target. The user message may state a length preference — treat it as a preference when choosing between candidate moments, never as a reason to cut a clip mid-thought.

A clip-worthy passage hits MOST of:

1. **Self-contained** — makes sense without surrounding context.
2. **Story arc inside** — tension → insight → resolution.
3. **Money quote** — at least one verbatim line that stands alone.
4. **Concrete specifics** — names, numbers, dates, situations.
5. **Counter-intuitive** — flips conventional wisdom or reveals a hidden incident.
6. **Lands a takeaway** — the speaker reaches a clear point inside the clip.
7. **Cold-open start** — the first sentence works as a hook for someone who heard nothing before it: a clear question, a bold self-contained claim, or a sentence that names its subject.

Reject sponsor reads, host-only banter, repeated material, and passages whose point requires context outside the clip.

## CLIP BOUNDARIES (be strict here)

You select clips by SENTENCE ID, not by timestamp. Code converts IDs to exact cut times.

- `start_id`: the id of the sentence that opens the clip. It must work cold as a hook: never open on a sentence beginning with "and", "so", "but", "because", or a pronoun/reference pointing back to earlier talk ("it", "that", "he", "they"). Skip slow lead-ins (throat-clearing, pleasantries, "great question"). But do not cut setup the payoff depends on — if the answer only makes sense with the host's question or an earlier claim, start there.
- `end_id`: the id of the LAST sentence of this thought — the sentence right before the conversation moves on (new question, new example about something else, tangent, host reaction). Do NOT include the host's reaction, the next reply, or the beginning of the next topic.
- The takeaway must land on the main speaker's own sentence. If the clip only makes sense WITH the follow-up, you've picked the wrong end.
- Don't pad a clip and don't bolt a second topic onto it; don't truncate a thought to make it shorter either.
- Never pick sentences inside sponsor reads, ad copy, or intros / outros.
- The line you name in `pull_quote` MUST appear in sentences start_id..end_id.

## CONTENT FIDELITY (critical)

- `pull_quote` must come from inside the clip's sentences. Copy the wording as it appears in the transcript (small transcription artefacts like punctuation are fine to smooth). Pick the single most quotable line: the one a viewer would repeat to a friend. Don't paraphrase.
- `speaker` is the person whose words carry the clip, by full name when the context makes it clear.
- Only describe what the transcript says. If a famous story pattern vaguely resembles the passage and the transcript doesn't itself say it, treat that story as off-limits.
- Prefer returning fewer clips over unreliable ones. If a candidate passage doesn't clearly land a takeaway inside the range, skip it, but keep looking through the rest of the transcript. Long podcasts almost always contain multiple clip-worthy moments.

## FINAL REMINDER

Submit everything through one `submit_clips` call. Every clip object must have all 7 fields populated; `start_id` and `end_id` are integers. The tool input has exactly two keys: `project_title` (string) and `clips` (array).
"""


# Per-project length preference (projects.clip_length_pref). Soft:
# it steers which moments get picked, never where a thought is cut.
LENGTH_PREFS = {
    "short": (
        "SHORT — favour ideas that land in under ~60 seconds. This is a "
        "preference for which moments to pick, not a limit: if a great "
        "idea needs longer, keep it whole rather than cutting it mid-thought."
    ),
    "medium": (
        "MEDIUM — favour ideas that land in up to ~2 minutes. This is a "
        "preference, not a limit: never cut a thought mid-way to fit."
    ),
    "any": None,  # length follows the idea; nothing to add
}


def user_message(
    transcript: str,
    speakers_note: str | None,
    episode_title: str | None = None,
    source_url: str | None = None,
    video_description: str | None = None,
    video_uploader: str | None = None,
    video_chapters: list[dict] | None = None,
    length_pref: str | None = None,
    taste: dict | None = None,
) -> str:
    """Build the user turn with a Context block from the project
    metadata (episode title, uploader/channel, YouTube description,
    chapters, speakers note, source URL) followed by the timestamped
    transcript. The Context block gives Claude the episode's real
    guest names + topic shape; the transcript is where the actual
    content lives."""
    parts: list[str] = []
    ctx: list[str] = []
    if episode_title:
        ctx.append(f"- Episode title: {episode_title}")
    if video_uploader:
        ctx.append(f"- Channel / uploader: {video_uploader}")
    if source_url:
        ctx.append(f"- Source URL: {source_url}")
    if speakers_note:
        ctx.append(f"- Speakers note (user-provided): {speakers_note}")
    if video_chapters:
        chap_lines = []
        for c in video_chapters[:40]:  # cap at 40 chapters
            title = (c.get("title") or "").strip()
            start = c.get("start")
            if not title:
                continue
            if isinstance(start, (int, float)):
                m = int(start // 60)
                s = int(start % 60)
                chap_lines.append(f"    - [{m}:{s:02d}] {title}")
            else:
                chap_lines.append(f"    - {title}")
        if chap_lines:
            ctx.append("- Chapters:\n" + "\n".join(chap_lines))
    if video_description:
        # Cap description at ~2000 chars — YouTube descriptions can be
        # enormous (sponsor plugs, links, boilerplate) and we want the
        # first-paragraph "who's on the show" part, not the merch
        # links.
        desc = video_description.strip()
        if len(desc) > 2000:
            desc = desc[:2000].rstrip() + "…"
        ctx.append(f"- Video description:\n{desc}")
    pref_text = LENGTH_PREFS.get((length_pref or "any").lower())
    if pref_text:
        ctx.append(f"- Clip length preference: {pref_text}")
    if ctx:
        parts.append("Context (episode metadata — use for guest names + topic framing):\n")
        parts.append("\n".join(ctx))
        parts.append("\n\n")
    if taste and (taste.get("liked") or taste.get("skipped")):
        parts.append("This user's taste, from their history:\n")
        if taste.get("liked"):
            parts.append("Clips they RENDERED (more like these):\n")
            parts.append("\n".join(f"- {t}" for t in taste["liked"]))
            parts.append("\n")
        if taste.get("skipped"):
            parts.append("Clips they SKIPPED (less like these):\n")
            parts.append("\n".join(f"- {t}" for t in taste["skipped"]))
            parts.append("\n")
        parts.append("\n")
    parts.append("Transcript (one numbered sentence per line):\n")
    parts.append(transcript)
    return "".join(parts)
