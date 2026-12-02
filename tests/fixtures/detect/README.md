# Detect fixtures

Real screenshots of two table clients, with the words Windows OCR read on
each (the app's own `ocrWindow` pass), and a hand-measured layout to score
`detectLayout` / `detectFromFrames` against (`score.mjs`).

| dir | what | truth |
|---|---|---|
| `pokerth/` | PokerTH 2.1.9.4, 6 players, 1024x621 client. `single` is one screenshot from a 2026-12-02 game; `watch` is 10 frames of another, a few seconds apart over ~4 hands. | Measured by hand from pixels; that layout played 46 hands right against PokerTH's own hand log. |
| `pokerth10/` | PokerTH 10-handed, $5,000 stacks: 10 frames from the first live Watch & detect run (2026-12-02), including the ones where a bet and a plate line were read as seats. | Seat positions only, in the test. |
| `247/` | 247freepoker.com in Chrome, page area only (1304x825). `single` is one turn; `watch` is 10 frames over ~6 hands. | The verified 247 profile (site-mwxb3kkx), moved up by the 87 px browser bar it was drawn with. |

Frames are stored by `saveFrames` (brotli; first frame whole, the rest as
differences from it), so the tests need no image library. To add a site:
screenshot the client area a few seconds apart over a few hands, run
`ocrWindow` on each, measure the truth by hand, and add a case to
`tests/vision-detect.test.mjs`.
