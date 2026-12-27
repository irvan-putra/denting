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

async function start(page) {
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
  const previous = totals.get(pathname) || new Map();
  for (const fn of entry.functions) {
    for (const range of fn.ranges) {
      const key = range.startOffset + '-' + range.endOffset;
      previous.set(key, Math.max(previous.get(key) || 0, range.count));
    }
  }
  totals.set(pathname, previous);
}

function write(name) {
  const files = [...totals.entries()].map(([pathname, ranges]) => {
    let covered = 0;
    for (const count of ranges.values()) if (count > 0) covered += 1;
    return {
      file: pathname,
      covered,
      total: ranges.size,
      ranges: [...ranges.entries()].map(([key, count]) => {
        const [startOffset, endOffset] = key.split('-').map(Number);
        return { startOffset, endOffset, count };
      }),
    };
  });
  const covered = files.reduce((n, f) => n + f.covered, 0);
  const total = files.reduce((n, f) => n + f.total, 0);
  const out =
    process.env.COVERAGE_OUT || path.join(__dirname, '..', '..', `coverage-browser-${name}.json`);
  fs.writeFileSync(out, JSON.stringify({ files }, null, 1));
  console.log(`browser coverage (${name}): ${files.length} scripts, ranges ${covered}/${total}`);
  for (const f of files) console.log(`  ${f.file} ${f.covered}/${f.total}`);
}

module.exports = { start, stop, write };
