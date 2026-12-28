#!/bin/sh
# Run the tests under coverage, and fail under 100%.
#
#     sh ci/coverage.sh
#
# tests/run.js is a small hand-written runner rather than node:test, so Node's
# built-in coverage flags do not apply: c8 measures the V8 counters around it.
# --all --src core makes c8 list every file under core/, imported by a test or
# not, so a new file with no test fails the gate instead of hiding.
#
# 100 is the whole rule: statements, branches, functions and lines, with
# nothing excluded. A line no test reaches is rewritten so a test reaches it,
# mocked, or deleted when it is dead code - never named as an exception.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"

exec ./node_modules/.bin/c8 \
    --all \
    --src core \
    --reporter=text \
    --reporter=json-summary \
    --check-coverage \
    --statements 100 \
    --branches 100 \
    --functions 100 \
    --lines 100 \
    node tests/run.js
