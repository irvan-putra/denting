# The browser coverage figure

The gate at the end of `browser-coverage.yml` reads `coverage-browser-merged.json`, which is the
union of the ranges every flow reached. A range counts as covered when any flow covered it.

## The figure is only comparable within one browser

The ranges come from the browser's own coverage API, and **a different browser compiles the same
source into a different number of ranges**. This is not a theory: at commit `4b76dad`, with the
same twelve scripts and the same source, `saved-state` measured

- 1088 of 2560 ranges on Chrome 159.0.8154.58 (a development box),
- 972 of 2394 ranges on Chrome 158.0.8127.88 (the CI runner).

Ten of the eleven flows agreed to the range; that one flow's 166 missing ranges moved the merged
figure from 633/792 to 629/789. Nothing about the code differed.

So:

- **Do not compare a figure from one browser against a figure from another.** A head measured on
  Chrome 158 and a head measured on Chrome 159 are two different measurements, not a regression.
- **Every run prints its browser.** The first step after the checkout runs `google-chrome --version`
  and the value is in the job log; the artifact keeps the figures. Quote the two together.
- The same rule holds in the sibling repositories that run these flows, each of which prints its
  own browser: `daya`, `munyuk`, `simak`, `tengok`, `tindak` and `sanggup` drive the runner image's
  Chrome and print `google-chrome --version`, while `tangkai` installs its own Chromium through
  playwright and prints the playwright version and the resolved Chromium path instead.

## What a figure may be used for

A single number against the same browser build on the same machine is a real measurement of how
much of the shipped code a journey reaches. Anything wider than that - a delta across machines, a
comparison to a figure quoted in an issue from another week - needs the browser named as well, or
it is not a measurement of anything.
