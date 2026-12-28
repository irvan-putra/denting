// Coverage for the browser flows in this directory.
//
// Each flow already launches Chrome and drives the page; this only switches
// coverage on for that page and writes what it collected, so the page is
// measured by the run that already exists rather than by a second harness.
//
// Usage inside a flow:
//   const cov = require('./coverage.cjs');
//   await cov.start(page);           // right after newPage()
//   ...the flow's own assertions...
//   await cov.stop(page);            // before browser.close()
//   cov.write('player-timeline');    // writes coverage-browser-<name>.json
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const totals = new Map();
// Each navigation of a page is its own run of the same script, and V8 leaves a
// range only for the branch a run did not take: a run that took the other side
// leaves no range at all. Playwright hands back one entry per script URL with
// the navigations already collapsed, so a flow that loads the page more than
// once marks the boundary with mark() - collect what this navigation did,
// start again for the next - and the runs stay apart for the merge to credit.
const runs = new Map();

async function start(page) {
  await page.coverage.startJSCoverage({ resetOnNavigation: false });
}

// Collect what has happened since the last start, and start again. A flow that
// navigates calls this after each load so the runs are kept apart.
async function mark(page) {
  const entries = await page.coverage.stopJSCoverage();
  for (const entry of entries) addEntry(entry);
  await page.coverage.startJSCoverage({ resetOnNavigation: false });
}

async function stop(page) {
  const entries = await page.coverage.stopJSCoverage();
  for (const entry of entries) addEntry(entry);
}

// One entry from V8: keep every range, not just the counts. A report that holds
// only counts cannot be unioned with another flow's - the most it can do is take
// a maximum, which is not the same thing as six journeys covering six sets of
// lines.
function addEntry(entry) {
  if (!entry.url || !entry.url.startsWith('http')) return;
  const pathname = new URL(entry.url).pathname;
  if (!pathname.endsWith('.js')) return;
  const thisRun = [];
  for (const fn of entry.functions) {
    for (const range of fn.ranges) {
      thisRun.push({ startOffset: range.startOffset, endOffset: range.endOffset, count: range.count });
    }
  }
  const runList = runs.get(pathname) || [];
  runList.push(thisRun);
  runs.set(pathname, runList);
  const previous = totals.get(pathname) || new Map();
  for (const fn of entry.functions) {
    for (const range of fn.ranges) {
      const key = range.startOffset + '-' + range.endOffset;
      previous.set(key, Math.max(previous.get(key) || 0, range.count));
    }
  }
  totals.set(pathname, previous);
}

// The commit the report was collected at. The merge reads the working tree's
// source to decide a branch, so it has to be the same source the flows ran
// against; a report that does not say which commit it came from cannot be
// merged honestly.
function commitOf() {
  try {
    return require('node:child_process')
      .execSync('git rev-parse HEAD', { cwd: path.join(__dirname, '..', '..') })
      .toString()
      .trim();
  } catch (e) {
    return null;
  }
}

function buildReport() {
  // One entry per navigation, so the merge can see what each run took.
  const files = [];
  for (const [pathname, navs] of runs) {
    for (const ranges of navs) {
      let covered = 0;
      for (const r of ranges) if (r.count > 0) covered += 1;
      files.push({ file: pathname, covered, total: ranges.length, ranges });
    }
  }
  return { files, commit: commitOf() };
}

function write(name) {
  const report = buildReport();
  const files = report.files;
  const covered = files.reduce((n, f) => n + f.covered, 0);
  const total = files.reduce((n, f) => n + f.total, 0);
  const out =
    process.env.COVERAGE_OUT || path.join(__dirname, '..', '..', `coverage-browser-${name}.json`);
  fs.writeFileSync(out, JSON.stringify(report, null, 1));
  console.log(`browser coverage (${name}): ${files.length} scripts, ranges ${covered}/${total}`);
  for (const f of files) console.log(`  ${f.file} ${f.covered}/${f.total}`);
}

module.exports = { start, stop, mark, write };
