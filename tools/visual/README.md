# Visual regression testing

Visual regression testing answers one question: **did the interface change?**
The answer has to come from looking at rendered pixels, not from asserting on
numbers and not from reading the source. This harness captures the OpenDV
interface as images, compares them against a stored baseline, and reports which
images differ and by how much.

The browser is driven by the **`agent-browser` CLI** (a single Rust-native
process driving one headless Chrome). Playwright is deliberately not used: it
would add a heavy dependency and a second browser stack to the repository for
no gain here, and this host is shared with other agents.

## Running the tests

```bash
# Compare the running application against the stored baselines
node tools/visual/run-visual.mjs

# Compare against the local fixture (a static stand-in for the interface)
node tools/visual/run-visual.mjs --fixture

# The test suite (node:test, no extra dependency)
node --test "tests/visual/*.test.mjs"

# One target only
node tools/visual/run-visual.mjs --target report-canvas
```

The runner exits non-zero when an image differs, when a baseline is missing, or
when a capture fails.

## Regenerating baselines

Baselines are **only** written when `--update` is passed. A normal run never
rewrites them - that is what stops a visual suite from quietly ceasing to test
anything.

```bash
node tools/visual/run-visual.mjs --fixture --update
node tools/visual/run-visual.mjs --update          # against the real app
```

Regenerating is a deliberate act. Review the new baseline image before
committing it; the point of the suite is to make a visual change visible, not
to accept whatever the screen currently shows.

## Where the baselines live

```
visual-regression/
├── baselines/app/<target-id>/<scheme>.png      reference images from the real application
├── baselines/fixture/<target-id>/<scheme>.png  reference images from the static fixture
├── actual/<mode>/<target-id>/<scheme>.png      this run's captures
└── diff/<mode>/<target-id>/<scheme>.png        written only when a comparison fails
```

The fixture and the application produce different images, so their baselines
live in separate subtrees. Sharing one directory would make the application
run compare against fixture images.

Baselines are **not committed**. They are build output that depends on the
exact rendering environment, so they are regenerated per machine and per run.
The `.gitignore` needs this entry:

```
visual-regression/
```

## The determinism contract

A visual baseline is only useful if the same page always produces the same
image. Every capture in this harness pins the following:

| Setting | Value | How it is pinned |
|---|---|---|
| Viewport | 1440 x 900 CSS px | `agent-browser set viewport 1440 900 1` |
| Device scale factor | 1 | third argument of `set viewport` |
| Timezone | UTC | `TZ=UTC` in the browser process environment |
| Locale | en-US | `LANG`/`LC_ALL` plus `--lang`/`--accept-lang` launch args |
| Color scheme | light and dark, both captured | `agent-browser set media light\|dark reduced-motion` |
| Animations and transitions | frozen | reduced-motion emulation plus a stylesheet zeroing every animation and transition duration |
| Webfonts | loaded | `document.fonts.ready` awaited before the screenshot |
| Scrollbars | hidden | agent-browser's headless Chromium hides native scrollbars |

Number and date formatting leak into rendered pixels, which is why the
timezone and the locale are pinned: a capture taken in `Asia/Jakarta` renders
`4,812,430` differently from one taken in `UTC` for the same value.

### Verifying determinism

```bash
node tools/visual/run-visual.mjs --fixture --determinism
```

This captures each target twice in a row and compares the two files byte for
byte. The output reports the SHA-256 of each capture and whether the repeat
was byte-identical.

Measured on this host (Linux, Chrome 158.0.8127.107, 4 cores):

```
DET   report-canvas [light] repeat=byte-identical sha256=e16406763eec
DET   report-canvas [dark] repeat=byte-identical sha256=7548b70a705a
DET   visual-properties [light] repeat=byte-identical sha256=d7bed9a1bb89
DET   visual-properties [dark] repeat=byte-identical sha256=2a6f3b83b7d7
DET   data-panel [light] repeat=byte-identical sha256=8aee575eb227
DET   data-panel [dark] repeat=byte-identical sha256=17dd8737e628
```

The same SHA-256 values are reproduced by a **separate process with its own
browser session**, so the stability is not an artefact of one warm browser.

## Known sources of flakiness

These are the things that make two captures of the same page differ. The
harness neutralises each one; the list is here so a future change that breaks
one of them is recognisable.

| Source | How it is handled |
|---|---|
| CSS animation or transition mid-flight | `reduced-motion` emulation, plus a stylesheet that sets every animation and transition duration and delay to 0 |
| Webfont not yet loaded | `document.fonts.ready` is awaited before the capture |
| Date and number formatting | `TZ=UTC`, `LANG`/`LC_ALL=en_US.UTF-8`, `--lang`/`--accept-lang=en-US` |
| Scrollbar appearing or disappearing | headless Chromium hides native scrollbars; the page is never scrolled before a capture |
| Sub-pixel antialiasing on a different GPU | not neutralised. Captures are stable on this host, and a different rendering host may produce a different baseline. That is why baselines are not committed |
| Random ids in the markup | not neutralised. If the application renders a random id, that element must be masked or made deterministic by the application, not by the harness |

## How a comparison reports a difference

The comparison decodes both PNGs and compares them pixel by pixel. The report
names the target, the scheme, and the size of the difference:

```
FAIL  report-canvas [light] DIFF 370/749760 pixels (0.0493%), worst channel delta 218
      diff image: visual-regression/diff/fixture/report-canvas/light.png
```

The diff image is written with the changed pixels in magenta and everything
else dimmed, so the change is visible rather than merely counted.

A size change is reported separately from a pixel change, because a layout
that moved is a different kind of defect from one that changed colour:

```
FAIL  report-canvas [light] SIZE MISMATCH baseline 880x852 vs actual 880x870
```

## Targets

Targets are declared in `tools/visual/visual.config.json`. Each target names:

- `routes` - the routes to try, in order, until one exposes the marker
- `selectors` - the element to capture; the first one that resolves is used
- `fixtureMarkers` - the element that proves the target is present

| Target | What it covers |
|---|---|
| `report-canvas` | the report canvas with a set of mock visuals, captured as a whole region |
| `visual-properties` | the visual properties panel showing slot bindings |
| `data-panel` | the data and model panel |

### When the application is not ready

If no route exposes a target's marker, the target is **skipped**, not failed:

```
SKIP  report-canvas - no route exposed [data-testid="visual-card"]
```

This matters while the application is still being built. A red test caused by
someone else's unfinished work is noise, and noise is how visual suites get
deleted.

The element the harness looks for is identified by `data-testid`. The
application needs these attributes for the suite to see it:

| Marker | Belongs to |
|---|---|
| `data-testid="report-canvas"` | the report canvas container |
| `data-testid="visual-card"` | one visual on the canvas (the fixture marker) |
| `data-testid="visual-properties"` | the visual properties panel |
| `data-testid="slot-binding"` | one slot binding in that panel (the fixture marker) |
| `data-testid="data-panel"` | the data panel container |
| `data-testid="data-table"` | the table of columns (the fixture marker) |

## The fixture

`tools/visual/fixture/index.html` is a static stand-in for the OpenDV
interface. It is not application behaviour - it is mock data in a static
document - but it lets the harness itself be exercised, and proven, before the
application exists.

It is also the proof that the harness detects a real change. Changing one bar
from `62%` to `55%` in the fixture produces:

```
FAIL  report-canvas [light] DIFF 370/749760 pixels (0.0493%), worst channel delta 218
```

and changing one border colour in the properties panel fails only that target,
leaving the other two green.

## Layout

```
tools/visual/
├── README.md            this file
├── visual.config.json   targets, viewport, locale, timezone, paths
├── harness.mjs          capture contract, PNG decoder, pixel comparison
├── runner.mjs           shared operations used by the CLI and the tests
├── run-visual.mjs       command line entry point
└── fixture/
    └── index.html       static stand-in for the interface

tests/visual/
└── visual-regression.test.mjs   the test suite
```

`harness.mjs` contains a small PNG decoder and encoder because the
agent-browser CLI has neither, and the comparison needs pixel-level access.
