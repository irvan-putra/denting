// Merge the six flows' reports into one figure.
//
// Each flow drives one journey and covers the lines that journey touches. Six
// reports that keep only counts cannot be added up or unioned - the most they
// allow is a maximum - so the reports keep every range and this merges them by
// path: a range covered by any flow counts as covered.
//
// Vendor code is kept out of the gated figure and reported beside it. A gate
// that demands every range of a minified third-party bundle is measuring the
// vendor's completeness, not ours; the split stays in the report so the number
// does not vanish.
//
//   node tests/browser/merge-coverage.cjs coverage-browser-a.json ...
'use strict';

const fs = require('node:fs');
const path = require('node:path');

function isVendor(pathname) {
  return pathname.indexOf('/vendor/') !== -1;
}

// Union of the ranges of one file across reports. A range keyed by its offsets
// is covered if any report covered it; a merge that took a maximum count per
// range would report the same totals but would be answering a different
// question, so the count is kept as the maximum of the counts and the coverage
// as the union of what was covered.
function mergeFile(entries) {
  const ranges = new Map();
  for (const entry of entries) {
    if (!Array.isArray(entry.ranges)) {
      throw new Error(
        `the report for ${entry.file || entry.url} keeps counts only; a merge needs the ranges`
      );
    }
    for (const range of entry.ranges) {
      const key = range.startOffset + '-' + range.endOffset;
      ranges.set(key, Math.max(ranges.get(key) || 0, range.count));
    }
  }
  // Two compiles of the same file draw their range boundaries differently: one
  // report can end a range earlier than another and so call a wider range
  // uncovered while the narrower one was entered. A zero range therefore counts
  // as covered when another report entered a range that starts at the same
  // offset and ends at or beyond the zero range's end.
  //
  // The end condition is not decoration. A start alone says execution began at
  // that byte, not that it reached the end of this range: on the plan branches
  // one flow entered 39 bytes of a 485-byte range and the start-only rule called
  // the whole range covered. That is the one direction that turns a real gap
  // green, so it is refused. Matching whole spans or any overlap would be worse
  // than useless in the other direction - a file's root range is entered once
  // and spans every byte, so an overlap rule marks every gap covered.
  const enteredEndByStart = new Map();
  for (const [key, count] of ranges) {
    if (count <= 0) continue;
    const [start, end] = key.split('-').map(Number);
    const seen = enteredEndByStart.get(start);
    if (seen === undefined || end > seen) enteredEndByStart.set(start, end);
  }
  // A ternary leaves a range only for the branch that was NOT taken: the branch
  // that ran has no range of its own and is covered by the enclosing range. So a
  // branch one flow took arrives as a zero from another flow that took the other
  // side, and a merge by key would keep that zero forever. Absence of the range
  // in a report is the evidence that the branch ran there, and it is only
  // evidence when that same report entered a range enclosing the branch - a
  // report that never reached the enclosing code has not taken either side and
  // its silence says nothing.
  const takenInSomeReport = (start, end) => {
    for (const entry of entries) {
      let enclosingEntered = false;
      for (const range of entry.ranges) {
        if (range.startOffset === start && range.endOffset === end) {
          enclosingEntered = false;
          break;
        }
        if (
          range.count > 0 &&
          range.startOffset <= start &&
          range.endOffset >= end
        ) {
          enclosingEntered = true;
        }
      }
      if (enclosingEntered) return true;
    }
    return false;
  };

  let covered = 0;
  const gaps = [];
  for (const [key, count] of ranges) {
    if (count > 0) {
      covered += 1;
      continue;
    }
    const [start, end] = key.split('-').map(Number);
    const enteredEnd = enteredEndByStart.get(start);
    if (enteredEnd !== undefined && enteredEnd >= end) {
      covered += 1;
      continue;
    }
    if (takenInSomeReport(start, end)) {
      covered += 1;
      continue;
    }
    gaps.push({ startOffset: start, endOffset: end });
  }
  return {
    file: entries[0].file || entries[0].url,
    covered,
    total: ranges.size,
    gaps: gaps.sort((a, b) => a.startOffset - b.startOffset),
    ranges: [...ranges.entries()].map(([key, count]) => {
      const [startOffset, endOffset] = key.split('-').map(Number);
      return { startOffset, endOffset, count };
    }),
  };
}

function mergeReports(reports) {
  const byPath = new Map();
  for (const report of reports) {
    for (const entry of report.files || []) {
      const raw = entry.file || entry.url;
      if (!raw) throw new Error('a report entry names no file');
      const pathname = raw.startsWith('http') ? new URL(raw).pathname : raw;
      const list = byPath.get(pathname) || [];
      list.push({ ...entry, file: pathname });
      byPath.set(pathname, list);
    }
  }
  const own = [];
  const vendor = [];
  for (const [pathname, entries] of byPath) {
    const merged = mergeFile(entries);
    if (isVendor(pathname)) vendor.push(merged);
    else own.push(merged);
  }
  const sort = (a, b) => a.file.localeCompare(b.file);
  return { files: own.sort(sort), vendor: vendor.sort(sort) };
}

function totalsOf(files) {
  return files.reduce(
    (acc, f) => ({ covered: acc.covered + f.covered, total: acc.total + f.total }),
    { covered: 0, total: 0 }
  );
}

// A report names the commit it was collected at. The merge reads the source of
// this checkout to decide branches, so a report from another commit would be
// decided against source it never ran - quietly wrong, which is the one thing
// this gate exists to prevent.
function checkCommits(reports, head) {
  const wrong = [];
  for (const report of reports) {
    const commit = report.commit;
    if (!commit || commit !== head) wrong.push({ commit: commit || '(none)', at: head });
  }
  return wrong;
}

function headCommit() {
  try {
    return require('node:child_process')
      .execSync('git rev-parse HEAD', { cwd: path.join(__dirname, '..', '..') })
      .toString()
      .trim();
  } catch (e) {
    return null;
  }
}

function main(argv) {
  if (argv.length === 0) {
    console.error('merge-coverage: no reports named, so nothing was merged');
    return 1;
  }
  const reports = argv.map((file) => JSON.parse(fs.readFileSync(file, 'utf8')));
  const head = headCommit();
  const wrong = checkCommits(reports, head);
  if (wrong.length) {
    console.error(
      `merge-coverage: ${wrong.length} of ${reports.length} reports were not collected at this ` +
        `commit (${head || 'unknown'}); merging them would decide their branches against source ` +
        'they never ran. Re-run the flows in this checkout.'
    );
    for (const w of wrong) console.error(`  collected at ${w.commit}`);
    return 1;
  }
  const merged = mergeReports(reports);
  const own = totalsOf(merged.files);
  const vendor = totalsOf(merged.vendor);
  const out = process.env.COVERAGE_OUT || path.join(__dirname, '..', '..', 'coverage-browser-merged.json');
  fs.writeFileSync(out, JSON.stringify(merged, null, 1));
  console.log(`merged ${argv.length} reports: our code ${own.covered}/${own.total} ranges`);
  for (const f of merged.files) console.log(`  ${f.file} ${f.covered}/${f.total}`);
  console.log(`vendor, reported separately and not gated: ${vendor.covered}/${vendor.total} ranges`);
  for (const f of merged.vendor) console.log(`  ${f.file} ${f.covered}/${f.total}`);
  return 0;
}

if (require.main === module) {
  process.exit(main(process.argv.slice(2)));
}

module.exports = { mergeReports, mergeFile, isVendor, totalsOf, checkCommits };
