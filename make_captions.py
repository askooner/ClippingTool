#!/usr/bin/env python3
"""Generate an ASS subtitle file from stable-ts JSON output, frame-accurate.

Two visual styles:
  classic   — one static caption per block (original behavior).
  highlight — block stays on screen while the spoken word flips to a highlight
              colour (the "Opus Clip / Hormozi" look), driven by per-word timing.

Options: style, highlight colour, optional background box, words-per-screen
density, font size, and vertical position — for both 16:9 and 9:16 output.

Settings come from (lowest → highest precedence):
  1. built-in defaults (classic — preserves original behavior)
  2. a sidecar `.caption_config.json` in the SAME directory as <stable.json>
     (written by the run pipeline; shared by horizontal + vertical captions)
  3. explicit CLI flags

Usage:
  make_captions.py <stable.json> <out.ass>
      [--portrait] [--style classic|highlight] [--highlight-color "#FFD500"]
      [--box on|off] [--box-opacity 0-100] [--min-words N] [--max-words N]
      [--font-scale 1.0] [--position lower|center] [--watermark TEXT]
"""

import json
import sys
from pathlib import Path

DEFAULT_MIN_WORDS = 3
DEFAULT_MAX_WORDS = 8
CHARS_PER_BLOCK_MAX = 38
MIN_BLOCK_DURATION_MS = 500
MAX_BLOCK_DURATION_MS = 3000
GAP_FOR_NEW_BLOCK_MS = 350
SENTENCE_END_CHARS = ".!?"
DEFAULT_HIGHLIGHT = "#FFD500"
CONFIG_SIDECAR = ".caption_config.json"


def s_to_ass_time(seconds: float) -> str:
    cs = int(round(seconds * 100))
    s, cs = divmod(cs, 100)
    m, s = divmod(s, 60)
    h, m = divmod(m, 60)
    return f"{h}:{m:02d}:{s:02d}.{cs:02d}"


def hex_to_ass_color(hex_color: str, fallback: str = "&H0000D5FF&") -> str:
    h = (hex_color or "").lstrip("#").strip()
    if len(h) != 6:
        return fallback
    try:
        r, g, b = h[0:2], h[2:4], h[4:6]
        return f"&H{b}{g}{r}&".upper()
    except Exception:
        return fallback


def box_colour_from_opacity(opacity_pct: float) -> str:
    opacity_pct = max(0.0, min(100.0, opacity_pct))
    alpha = int(round((100.0 - opacity_pct) / 100.0 * 255))
    return f"&H{alpha:02X}000000".upper()


def load_words_stable_ts(json_path: Path):
    with json_path.open() as f:
        data = json.load(f)
    words = []
    for seg in data.get("segments", []):
        for w in seg.get("words", []):
            text = w["word"].strip()
            if not text:
                continue
            start_ms = int(w["start"] * 1000)
            end_ms = int(w["end"] * 1000)
            if end_ms <= start_ms:
                end_ms = start_ms + 80
            words.append({"text": text, "start": start_ms, "end": end_ms})
    return words


def chunk_words(words, min_words: int, max_words: int, chars_max: int):
    blocks = []
    cur = []

    def flush():
        if not cur:
            return
        text = " ".join(w["text"] for w in cur)
        start = cur[0]["start"]
        end = cur[-1]["end"]
        if end - start < MIN_BLOCK_DURATION_MS:
            end = start + MIN_BLOCK_DURATION_MS
        blocks.append({"words": list(cur), "text": text, "start": start, "end": end})
        cur.clear()

    for i, w in enumerate(words):
        cur.append(w)
        prev_text = w["text"]
        next_w = words[i + 1] if i + 1 < len(words) else None
        cur_text = " ".join(x["text"] for x in cur)
        cur_duration = w["end"] - cur[0]["start"]
        gap_after = (next_w["start"] - w["end"]) if next_w else 9999

        ends_sentence = prev_text.rstrip(",").endswith(tuple(SENTENCE_END_CHARS))
        long_gap = gap_after >= GAP_FOR_NEW_BLOCK_MS
        at_max_words = len(cur) >= max_words
        over_chars = len(cur_text) > chars_max
        too_long = cur_duration > MAX_BLOCK_DURATION_MS

        prefer_break = (
            ends_sentence and len(cur) >= min_words
        ) or (long_gap and len(cur) >= min_words)

        if prefer_break or at_max_words or over_chars or too_long or not next_w:
            flush()

    for i in range(len(blocks) - 1):
        gap = blocks[i + 1]["start"] - blocks[i]["end"]
        if 0 < gap < 150:
            blocks[i]["end"] = blocks[i + 1]["start"]
    return blocks


def build_header(portrait: bool, font_scale: float, position: str,
                 box: bool = False, box_color: str = "&H26000000") -> str:
    if portrait:
        play_w, play_h = 1080, 1920
        base_size = 72
        wrap = 0
        lower_margin = 420
        wm_size, wm_margin = 34, 620
        box_pad, outline_w = 14, 3
    else:
        play_w, play_h = 1920, 1080
        base_size = 76
        wrap = 2
        lower_margin = 260
        wm_size, wm_margin = 32, 420
        box_pad, outline_w = 12, 2

    size = max(10, int(round(base_size * font_scale)))
    if position == "center":
        align, margin_v = 5, 0
    else:
        align, margin_v = 2, lower_margin

    if box:
        border_style, outline_colour, outline_val, shadow_val = 3, box_color, box_pad, 0
    else:
        border_style, outline_colour, outline_val, shadow_val = 1, "&H00000000", outline_w, 3

    return f"""[Script Info]
Title: Clip
ScriptType: v4.00+
WrapStyle: {wrap}
ScaledBorderAndShadow: yes
PlayResX: {play_w}
PlayResY: {play_h}

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Caption,Inter,{size},&H00FFFFFF,&H000000FF,{outline_colour},&H80000000,-1,0,0,0,100,100,0,0,{border_style},{outline_val},{shadow_val},{align},80,80,{margin_v},1
Style: Watermark,Inter,{wm_size},&H80FFFFFF,&H000000FF,&H80000000,&H00000000,-1,0,0,0,100,100,0,0,1,1,0,2,40,40,{wm_margin},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""


def _sanitize_ass_text(t: str) -> str:
    return (t.replace("\n", " ").replace("\r", " ")
             .replace("{", "(").replace("}", ")")
             .strip())


def write_ass(blocks, out_path: Path, *, watermark: str = "", portrait: bool = False,
              style: str = "classic", highlight_color: str = DEFAULT_HIGHLIGHT,
              font_scale: float = 1.0, position: str = "lower",
              box: bool = False, box_color: str = "&H26000000"):
    base_c = "&HFFFFFF&"
    hl_c = hex_to_ass_color(highlight_color)
    with out_path.open("w") as f:
        f.write(build_header(portrait, font_scale, position, box=box, box_color=box_color))
        if watermark:
            wm = _sanitize_ass_text(watermark)
            if wm:
                f.write(f"Dialogue: 0,0:00:00.00,9:59:59.99,Watermark,,0,0,0,,{wm}\n")

        for b in blocks:
            words = b.get("words") or []
            if style == "highlight" and words:
                n = len(words)
                for i, w in enumerate(words):
                    seg_start = max(b["start"], w["start"])
                    seg_end = words[i + 1]["start"] if i + 1 < n else b["end"]
                    if seg_end <= seg_start:
                        seg_end = seg_start + 60
                    parts = []
                    for j, ww in enumerate(words):
                        t = ww["text"].replace("\n", " ")
                        if j == i:
                            parts.append("{\\c" + hl_c + "}" + t + "{\\c" + base_c + "}")
                        else:
                            parts.append(t)
                    text = " ".join(parts)
                    f.write(f"Dialogue: 0,{s_to_ass_time(seg_start/1000)},{s_to_ass_time(seg_end/1000)},Caption,,0,0,0,,{text}\n")
            else:
                start = s_to_ass_time(b["start"] / 1000)
                end = s_to_ass_time(b["end"] / 1000)
                text = b["text"].replace("\n", " ")
                f.write(f"Dialogue: 0,{start},{end},Caption,,0,0,0,,{text}\n")


def _default_opts():
    return {
        "watermark": "", "portrait": False, "style": "classic",
        "highlight_color": DEFAULT_HIGHLIGHT,
        "min_words": DEFAULT_MIN_WORDS, "max_words": DEFAULT_MAX_WORDS,
        "font_scale": 1.0, "position": "lower",
        "box": False, "box_opacity": 85.0,
    }


def _apply_config_file(stable_json_path: Path, opts: dict, explicit: set):
    """Merge a sidecar `.caption_config.json` (same dir as the stable JSON) into
    opts. File values lose to flags the caller set explicitly (tracked in
    `explicit`) but win over built-in defaults. Style keys only — --portrait
    and --watermark are orthogonal and never come from the file."""
    try:
        cfg_path = stable_json_path.parent / CONFIG_SIDECAR
        if not cfg_path.exists():
            return
        data = json.loads(cfg_path.read_text())
        if not isinstance(data, dict):
            return
        if "style" not in explicit and isinstance(data.get("style"), str):
            opts["style"] = data["style"].strip().lower()
        if "highlight_color" not in explicit and isinstance(data.get("highlight_color"), str):
            opts["highlight_color"] = data["highlight_color"]
        if "position" not in explicit and isinstance(data.get("position"), str):
            opts["position"] = data["position"].strip().lower()
        if "min_words" not in explicit and isinstance(data.get("min_words"), (int, float)):
            opts["min_words"] = max(1, int(data["min_words"]))
        if "max_words" not in explicit and isinstance(data.get("max_words"), (int, float)):
            opts["max_words"] = max(1, int(data["max_words"]))
        if "font_scale" not in explicit and isinstance(data.get("font_scale"), (int, float)):
            opts["font_scale"] = float(data["font_scale"])
        if "box" not in explicit and "box" in data:
            opts["box"] = bool(data["box"])
        if "box_opacity" not in explicit and isinstance(data.get("box_opacity"), (int, float)):
            opts["box_opacity"] = float(data["box_opacity"])
    except Exception:
        pass


def _parse_args(argv):
    opts = _default_opts()
    explicit = set()
    positional = []
    i = 0
    while i < len(argv):
        a = argv[i]
        if a == "--watermark" and i + 1 < len(argv):
            opts["watermark"] = argv[i + 1]; explicit.add("watermark"); i += 2
        elif a == "--portrait":
            opts["portrait"] = True; explicit.add("portrait"); i += 1
        elif a == "--style" and i + 1 < len(argv):
            opts["style"] = argv[i + 1].strip().lower(); explicit.add("style"); i += 2
        elif a == "--highlight-color" and i + 1 < len(argv):
            opts["highlight_color"] = argv[i + 1]; explicit.add("highlight_color"); i += 2
        elif a == "--box" and i + 1 < len(argv):
            opts["box"] = argv[i + 1].strip().lower() in ("on", "true", "1", "yes"); explicit.add("box"); i += 2
        elif a == "--box-opacity" and i + 1 < len(argv):
            opts["box_opacity"] = float(argv[i + 1]); explicit.add("box_opacity"); i += 2
        elif a == "--min-words" and i + 1 < len(argv):
            opts["min_words"] = max(1, int(argv[i + 1])); explicit.add("min_words"); i += 2
        elif a == "--max-words" and i + 1 < len(argv):
            opts["max_words"] = max(1, int(argv[i + 1])); explicit.add("max_words"); i += 2
        elif a == "--font-scale" and i + 1 < len(argv):
            opts["font_scale"] = float(argv[i + 1]); explicit.add("font_scale"); i += 2
        elif a == "--position" and i + 1 < len(argv):
            opts["position"] = argv[i + 1].strip().lower(); explicit.add("position"); i += 2
        else:
            positional.append(a); i += 1
    if len(positional) < 2:
        print("Usage: make_captions.py <stable.json> <out.ass> [--portrait] "
              "[--style classic|highlight] [--highlight-color HEX] [--box on|off] "
              "[--box-opacity 0-100] [--min-words N] [--max-words N] "
              "[--font-scale F] [--position lower|center] [--watermark TEXT]", file=sys.stderr)
        sys.exit(2)
    return Path(positional[0]), Path(positional[1]), opts, explicit


def main():
    json_path, ass_path, opts, explicit = _parse_args(sys.argv[1:])
    _apply_config_file(json_path, opts, explicit)
    # Final validation
    if opts["style"] not in ("classic", "highlight"):
        opts["style"] = "classic"
    if opts["position"] not in ("lower", "center"):
        opts["position"] = "lower"
    if opts["max_words"] < opts["min_words"]:
        opts["min_words"] = opts["max_words"]

    words = load_words_stable_ts(json_path)
    blocks = chunk_words(words, opts["min_words"], opts["max_words"], CHARS_PER_BLOCK_MAX)
    box_color = box_colour_from_opacity(opts["box_opacity"])
    write_ass(blocks, ass_path,
              watermark=opts["watermark"], portrait=opts["portrait"],
              style=opts["style"], highlight_color=opts["highlight_color"],
              font_scale=opts["font_scale"], position=opts["position"],
              box=opts["box"], box_color=box_color)
    print(f"Generated {len(blocks)} caption blocks from {len(words)} words "
          f"[style={opts['style']}, box={opts['box']}, words={opts['min_words']}-{opts['max_words']}, "
          f"font_scale={opts['font_scale']}, position={opts['position']}, hl={opts['highlight_color']}]"
          + (f" (watermark: {opts['watermark']!r})" if opts["watermark"] else ""))


if __name__ == "__main__":
    main()
