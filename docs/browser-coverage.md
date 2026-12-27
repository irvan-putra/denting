# The browser coverage figure

The gate at the end of `browser-coverage.yml` reads `coverage-browser-merged.json`, which is the
union of the ranges every flow reached. A range counts as covered when any flow covered it.

## The figure is only comparable within one browser build and one driver build

The ranges come from the browser's own coverage API, and **a different browser, or a different
playwright driving it, compiles the same source into a different number of ranges**. Both matter,
and the second one was mistaken for the first here. At commit `4b76dad`, with the same twelve
scripts and the same source, `saved-state` measured

- 1088 of 2560 ranges driven by `playwright-core` 1.59.0-alpha-2026-02-20 - the copy bundled with an
  editor, picked up because that clone had no `node_modules` - against Chrome 159.0.8154.58;
- 972 of 2394 ranges driven by the lockfile's `playwright-core` 1.66.1, against the same Chrome
  159.0.8154.58 on the same box;
- 972 of 2394 ranges on the CI runner, whose Chrome was 158.0.8127.88.

So the 166-range difference first read as a browser difference was the driver: one Chrome, two
playwright versions, two totals. The browser is a second axis - the runner's 158 is its own
measurement - but it was not what moved this one.

Therefore:

- **Do not compare a figure from one browser or driver against a figure from another.** A head
  measured on one pair and a head measured on another are two measurements, not a regression.
- **Every run prints both.** The job prints `"$CHROME_BIN" --version` and the resolved
  `playwright-core` path and version, because a clone without `node_modules` silently measures with
  whatever copy it finds. Quote the figures with both.
- The same rule holds in the sibling repositories that run these flows, each of which prints its
  own browser: `daya`, `munyuk`, `simak`, `tengok`, `tindak` and `sanggup` drive the runner image's
  Chrome and print `google-chrome --version`, while `tangkai` installs its own Chromium through
  playwright and prints the playwright version and the resolved Chromium path instead.

## What a figure may be used for

A single number against the same browser build on the same machine is a real measurement of how
much of the shipped code a journey reaches. Anything wider than that - a delta across machines, a
comparison to a figure quoted in an issue from another week - needs the browser named as well, or
it is not a measurement of anything.
