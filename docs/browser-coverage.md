# The browser coverage figure

The gate at the end of `browser-coverage.yml` reads `coverage-browser-merged.json`, which is the
union of the ranges every flow reached. A range counts as covered when any flow covered it.

## How many gaps are allowed

A gap is a range inside a function a journey entered that the flows left at zero. The gate does not
demand that there be none: it holds the fewest this repository has ever recorded, which is the
`floor` in `tools/browser-coverage-floor.json`, and the count may only fall (Irvan, 31 December
2026: a gate holds the best a repository has recorded and may only rise).

- A run with more gaps than the floor fails, and prints both numbers.
- A run with fewer lowers the floor. The gate writes the new number and the workflow's last step
  commits it, so the record moves with the run that earned it rather than with someone remembering
  to edit a file.
- A run at the floor passes.

Every run prints the floor, the tolerance and this run's count together, so nobody has to open a
file to know which number is which. A run that failed on another line does not move the floor: it
prints that it is not the run that moves the record.

Each count is judged at its floor plus a tolerance, and the tolerance is derived rather than
picked: it is the widest spread ever seen between two runs of one source, where the source is a
hash of the blobs the run measured. It applies at every source, because the jitter is the
instrument's and not the code's - V8 compiles one more nested block lazily in one run than the
other - and it widens only from a pair of runs at one source, never from a run being judged. Every
run prints what it excuses as a number and a share: `tolerance 1 of 5 (20.0%)`. With no pair
recorded yet the tolerance is zero and the line says so.

The floor counts ordinary gaps only. A range no browser can reach is not a gap: it is listed in
`tools/browser-coverage-limits.json` with the reason and the call path that proves the code still
runs, and that file's rule is unchanged - a gap that is not listed counts, and an entry whose range
becomes reachable fails the run until it is deleted. So the floor cannot be met by widening the
limits file without a proof, and it cannot be met by deleting a gap's reason.

The five gaps the floor was set at are filed as work, one issue each, rather than sitting here as a
red nobody owns.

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
