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
  for (const entry of entries) {
    if (!entry.url || !entry.url.startsWith('http')) continue;
    if (!new URL(entry.url).pathname.endsWith('.js')) continue;
    let covered = 0;
    let total = 0;
    for (const fn of entry.functions) {
      for (const range of fn.ranges) {
        total += 1;
        if (range.count > 0) covered += 1;
      }
    }
    const previous = totals.get(entry.url) || { covered: 0, total: 0 };
    totals.set(entry.url, {
      covered: Math.max(previous.covered, covered),
      total: Math.max(previous.total, total),
    });
  }
}

function write(name) {
  const files = [...totals.entries()].map(([url, counts]) => ({ url, ...counts }));
  const covered = files.reduce((n, f) => n + f.covered, 0);
  const total = files.reduce((n, f) => n + f.total, 0);
  const out =
    process.env.COVERAGE_OUT || path.join(__dirname, '..', '..', `coverage-browser-${name}.json`);
  fs.writeFileSync(out, JSON.stringify({ files }, null, 1));
  console.log(`browser coverage (${name}): ${files.length} scripts, ranges ${covered}/${total}`);
  for (const f of files) console.log(`  ${new URL(f.url).pathname} ${f.covered}/${f.total}`);
}

module.exports = { start, stop, write };
