// The merge has one job that is easy to get wrong: six flows cover six sets of
// lines, and the figure has to be the union of them. A merge that took a
// maximum per range would report the same shape of number and answer a
// different question, so the tests below fail if it is ever written that way.
'use strict';

const assert = require('node:assert');
const { mergeReports, isVendor, checkCommits } = require('./merge-coverage.cjs');

function report(entries) {
  return { files: entries };
}

function ranges(pairs) {
  return pairs.map(([startOffset, endOffset, count]) => ({ startOffset, endOffset, count }));
}

let checks = 0;
function check(name, fn) {
  fn();
  checks += 1;
  console.log(`PASS ${name}`);
}

// Two flows, different lines of the same file: the merged figure covers both.
check('two flows covering different ranges of one file union to both', () => {
  const a = report([{ file: '/web/app.js', covered: 1, total: 1, ranges: ranges([[0, 10, 1]]) }]);
  const b = report([{ file: '/web/app.js', covered: 1, total: 1, ranges: ranges([[20, 30, 1]]) }]);
  const merged = mergeReports([a, b]);
  assert.equal(merged.files.length, 1);
  assert.equal(merged.files[0].total, 2, 'both ranges are in the file');
  assert.equal(
    merged.files[0].covered,
    2,
    'a union covers both ranges; a maximum per range would report 1'
  );
});

// A flow that entered the file but not a range must not overwrite a flow that
// covered it: the maximum count per range is right, the maximum of the covered
// totals would not be.
check('an uncovered range in one flow does not hide a covered one in another', () => {
  const a = report([{ file: '/web/app.js', covered: 1, total: 2, ranges: ranges([[0, 10, 1], [10, 20, 0]]) }]);
  const b = report([{ file: '/web/app.js', covered: 1, total: 2, ranges: ranges([[0, 10, 0], [10, 20, 3]]) }]);
  const merged = mergeReports([a, b]);
  assert.equal(merged.files[0].covered, 2);
  assert.equal(merged.files[0].total, 2);
});

// A file only one flow loaded is still in the union, with its own figures.
check('a file only one flow loaded is kept whole', () => {
  const a = report([{ file: '/core/smf.js', covered: 2, total: 3, ranges: ranges([[0, 1, 1], [1, 2, 1], [2, 3, 0]]) }]);
  const merged = mergeReports([a]);
  assert.equal(merged.files.length, 1);
  assert.equal(merged.files[0].covered, 2);
  assert.equal(merged.files[0].total, 3);
});

// Two compiles of one file draw their boundaries differently. A narrow range one
// flow never entered is covered when another flow entered a range that starts at
// the same offset and reaches past its end - the false gap this merge used to
// report over the plan branches.
check('a zero range inside a range another report entered at the same start is not a gap', () => {
  const a = report([{ file: '/core/director.js', covered: 0, total: 1, ranges: ranges([[100, 200, 0]]) }]);
  const b = report([{ file: '/core/director.js', covered: 1, total: 1, ranges: ranges([[100, 300, 4]]) }]);
  const merged = mergeReports([a, b]);
  assert.equal(merged.files[0].total, 2);
  assert.equal(merged.files[0].covered, 2, 'every byte of the zero range was entered');
});

// The other direction, and the one that matters: a start in common says execution
// began at that byte, not that it reached the end. On the plan branches one flow
// entered 39 bytes of a 485-byte range; counting the whole range covered would
// report a gap as covered, which is worse than reporting it at all.
check('a zero range running past the entered end stays a gap', () => {
  const a = report([{ file: '/core/director.js', covered: 0, total: 1, ranges: ranges([[3224, 3709, 0]]) }]);
  const b = report([{ file: '/core/director.js', covered: 1, total: 1, ranges: ranges([[3224, 3263, 4]]) }]);
  const merged = mergeReports([a, b]);
  assert.equal(merged.files[0].total, 2);
  assert.equal(merged.files[0].covered, 1, 'only the entered range counts; the tail was never run');
});

// A zero range whose start no report entered is a gap whatever else the file has.
check('a zero range at an unentered start stays a gap beside a covered range', () => {
  const a = report([{ file: '/core/director.js', covered: 0, total: 1, ranges: ranges([[500, 600, 0]]) }]);
  const b = report([{ file: '/core/director.js', covered: 1, total: 1, ranges: ranges([[100, 300, 4]]) }]);
  const merged = mergeReports([a, b]);
  assert.equal(merged.files[0].covered, 1);
});

// And the opposite: a zero range nothing entered stays a gap.
check('a zero range nothing entered stays a gap', () => {
  const a = report([{ file: '/core/director.js', covered: 0, total: 2, ranges: ranges([[100, 300, 0], [400, 500, 0]]) }]);
  const b = report([{ file: '/core/director.js', covered: 1, total: 1, ranges: ranges([[120, 180, 2]]) }]);
  const merged = mergeReports([a, b]);
  assert.equal(merged.files[0].total, 3);
  assert.equal(merged.files[0].covered, 1, 'both zeros are gaps: nothing was entered at their starts');
});

// Vendor is a category, not a deletion: it is kept in the report and left out
// of the gated figure.
check('vendor code is reported beside the figure, not inside it', () => {
  const a = report([
    { file: '/web/app.js', covered: 1, total: 1, ranges: ranges([[0, 10, 1]]) },
    { file: '/web/vendor/abcjs.js', covered: 1, total: 2, ranges: ranges([[0, 10, 1], [10, 20, 0]]) },
  ]);
  const merged = mergeReports([a]);
  assert.equal(merged.files.length, 1, 'only our code is in the gated figure');
  assert.equal(merged.files[0].file, '/web/app.js');
  assert.equal(merged.vendor.length, 1, 'the vendor file is still reported');
  assert.equal(merged.vendor[0].file, '/web/vendor/abcjs.js');
  assert.ok(isVendor('/web/vendor/abcjs.js'));
  assert.ok(!isVendor('/web/app.js'));
});

// A report that kept only counts cannot be merged, and must say so rather than
// quietly merging the counts as if they were ranges.
check('a report with counts only is refused, not merged', () => {
  const countsOnly = report([{ file: '/web/app.js', covered: 1, total: 1 }]);
  assert.throws(() => mergeReports([countsOnly]), /keeps counts only/);
});

// A ternary leaves a range only for the branch that was NOT taken. The branch
// that was taken leaves no range at all - it is inside the enclosing range - so
// two flows that take different sides of the same ternary each contribute the
// other side at zero, and a merge by key keeps both zeros forever. The report
// has to credit the side a flow took, and the only evidence for it is absence
// of the range in a report whose enclosing range was entered.
check('a branch one flow took is covered even though another flow reports it at zero', () => {
  const a = report([{ file: '/web/app.js', covered: 1, total: 2, ranges: ranges([[0, 100, 1], [10, 20, 0]]) }]);
  const b = report([{ file: '/web/app.js', covered: 1, total: 2, ranges: ranges([[0, 100, 1], [30, 40, 0]]) }]);
  const merged = mergeReports([a, b]);
  assert.equal(merged.files[0].total, 3, 'the enclosing range and both branches');
  assert.equal(
    merged.files[0].covered,
    3,
    'both sides were taken, one by each flow; a merge by key alone reports 1'
  );
});

// The guard on that rule: a report that never entered the enclosing range cannot
// say anything about the branch, so its silence is not evidence of taking it.
check('a flow that never entered the enclosing range does not credit a branch', () => {
  const a = report([{ file: '/web/app.js', covered: 1, total: 2, ranges: ranges([[0, 100, 1], [10, 20, 0]]) }]);
  const b = report([{ file: '/web/app.js', covered: 0, total: 2, ranges: ranges([[0, 100, 0], [30, 40, 0]]) }]);
  const merged = mergeReports([a, b]);
  assert.equal(merged.files[0].covered, 2, 'the enclosing range and the branch flow a took');
  assert.equal(merged.files[0].total, 3);
});

// And a branch every report has at zero was never taken by anyone.
check('a branch no flow took stays a gap', () => {
  const a = report([{ file: '/web/app.js', covered: 1, total: 2, ranges: ranges([[0, 100, 1], [10, 20, 0]]) }]);
  const b = report([{ file: '/web/app.js', covered: 1, total: 2, ranges: ranges([[0, 100, 1], [10, 20, 0]]) }]);
  const merged = mergeReports([a, b]);
  assert.equal(merged.files[0].covered, 1);
  assert.equal(merged.files[0].total, 2);
});

// The merge decides a branch by reading the source of this checkout, so a report
// collected at another commit would be decided against source it never ran.
check('a report from another commit is refused', () => {
  const head = 'a'.repeat(40);
  const same = { commit: head, files: [] };
  const other = { commit: 'b'.repeat(40), files: [] };
  const missing = { files: [] };
  assert.deepEqual(checkCommits([same], head), [], 'a report from this commit is fine');
  assert.equal(checkCommits([same, other], head).length, 1, 'one report from elsewhere is caught');
  assert.equal(checkCommits([missing], head).length, 1, 'a report that does not say is caught');
});

console.log(`merge-coverage: ${checks} checks passed`);
