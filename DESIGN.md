# Clip Engine — design system

## What we believe
The best minute is already inside the video. You don't make a great clip; you
recognise it. Taste is the scarce resource, not editing. Clip Engine exists to
protect the creator's taste, not to replace it.

## How the product behaves
1. The machine finds; the person chooses. Nothing ships without a human mark.
2. Honest about confidence. Unchecked claims look unchecked. Failures say why.
   Never fake progress, never invent estimates.
3. The footage is the hero. The interface steps back.

## The centre (never changes, on any screen)
- Colour lives only in the footage. The UI is neutral black, grey and white.
- One human gesture: the hand-drawn circle (`PencilMark`). It means "chosen".
  It is never used decoratively.
- Timecode is the voice: every time, duration and count is shown in Geist Mono
  with tabular numerals.
- True shapes: media is always shown at its real aspect ratio (9:16, 16:9). Never
  crop a vertical clip into a square or a landscape box.

Test: crop the logo out of any screenshot. It must still read as Clip Engine.

## The range (three registers)
Every route root declares one: `data-register="quiet" | "working" | "loud"`.

- quiet: review and browsing (Home, Library, Feeds, project pick list).
  Dense, dim, low contrast for everything except what is chosen.
- working: shaping (trim, captions, style, fact-check, Settings). Precise,
  tool-like; paper surfaces for words and claims.
- loud: the payoff (a rendered clip ready to post). Footage full-bleed, display
  type, the mark draws in. This is the only register allowed to shout.

The tokens are shared. The registers change density, type scale and how much of
the screen the footage gets, never the palette.

## Hard rules (enforced by `npm run lint:design`)
- No hues in UI chrome. No gradients except `.ce-hatch`. No shadows, glows,
  blur, glass.
- Neutral greys only (R = G = B), and only through `--ce-*` tokens.
- Radius ≤ 12px, except avatars.
- One primary button per view.
- ink-3 text never sits on surface-2 or lighter.

## Who decides what
- Artists (Armaan + design): the point of view, the mark, the loud moment, copy voice.
- Builders (engineering): components, tokens, lint rules, tests.
- When a review finds a mistake, the fix is a rule or a test, not just a patch.
