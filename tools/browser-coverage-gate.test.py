#!/usr/bin/env python3
"""The gate's own rules, tested like code.

The rules are easy to get wrong in the same direction - a gap refused without saying why, a limit
judged against a report that was never read - so they are pinned here rather than trusted to a
careful reading.
"""
import json
import os
import pathlib
import subprocess
import sys
import tempfile

GATE = pathlib.Path(__file__).with_name("browser-coverage-gate.py")
checks = 0


def check(name, fn):
    fn()
    global checks
    checks += 1
    print(f"PASS {name}")


def run(report, limits, name="coverage-browser.json"):
    """Run the gate over a report and a limits list, both written fresh for the case."""
    work = pathlib.Path(tempfile.mkdtemp())
    path = work / name
    if report is not None:
        path.write_text(json.dumps(report))
    limits_path = work / "limits.json"
    limits_path.write_text(json.dumps({"limits": limits}))
    env = dict(os.environ, BROWSER_COVERAGE_LIMITS=str(limits_path))
    done = subprocess.run(
        [sys.executable, str(GATE), str(path)], capture_output=True, text=True, env=env
    )
    return done.returncode, done.stdout + done.stderr


def file_entry(gaps, covered=1, total=2):
    return {
        "file": "/web/app.js",
        "covered": covered,
        "total": total,
        "gaps": gaps,
        "ranges": [{"startOffset": 0, "endOffset": 100, "count": 1}],
    }


# A gap is refused for a reason the merge decided, and that reason is what tells a reader whether
# it is a real gap or a rule that refused too much.
def a_gap_prints_its_decision():
    code, out = run(
        {"files": [file_entry([{"startOffset": 10, "endOffset": 20, "why": "the function around it never ran"}])]},
        [],
    )
    assert code == 1, f"a gap has to fail the gate: {code} {out}"
    assert "GAP at 10-20" in out, out
    assert "the function around it never ran" in out, f"the decision is not printed: {out}"


# A gap the merge did not explain is still refused, and no reason is invented for it.
def a_gap_without_a_reason_is_still_refused():
    code, out = run({"files": [file_entry([{"startOffset": 10, "endOffset": 20}])]}, [])
    assert code == 1, f"{code} {out}"
    assert "GAP at 10-20" in out, out
    assert " - " not in out.split("GAP at 10-20")[1].split("\n")[0], f"a reason was invented: {out}"


# A listed range that is covered now is a failure: an entry cannot outlive its reason.
def a_listed_limit_that_is_covered_now_fails():
    code, out = run(
        {"files": [{"file": "/web/app.js", "covered": 2, "total": 2, "gaps": [], "ranges": []}]},
        [{"file": "/web/app.js", "startOffset": 10, "endOffset": 20, "why": "never reachable"}],
    )
    assert code == 1, f"{code} {out}"
    assert "delete that entry" in out, out



# A missing report fails on its own. It is not evidence that a limit became reachable, so the gate
# must not tell a reader to delete a valid entry because it could not see a report.
def a_missing_report_does_not_judge_the_limits_file():
    code, out = run(
        None,
        [{"file": "/web/app.js", "startOffset": 10, "endOffset": 20, "why": "never reachable"}],
    )
    assert code == 1, f"a missing report has to fail: {code} {out}"
    assert "is missing" in out, out
    assert "delete that entry" not in out, f"a valid limit was called stale: {out}"


# The two numbers print on every run, so a limits list that outgrows the ordinary gaps is visible
# in the run itself rather than in a later reading of the file.
def the_two_numbers_print_every_run():
    code, out = run(
        {"files": [file_entry([{"startOffset": 10, "endOffset": 20}, {"startOffset": 30, "endOffset": 40}])]},
        [{"file": "/web/app.js", "startOffset": 10, "endOffset": 20, "why": "never reachable"}],
    )
    assert code == 1, f"{code} {out}"
    assert "1 range(s) credited as limits, 1 ordinary gap(s) remain" in out, out


# One entry can cover several ranges, which is how the module-scope shapes share one reason.
def one_entry_can_cover_several_ranges():
    code, out = run(
        {"files": [file_entry([{"startOffset": 10, "endOffset": 20}, {"startOffset": 30, "endOffset": 40}])]},
        [{"file": "/web/app.js", "ranges": [{"startOffset": 10, "endOffset": 20},
                                            {"startOffset": 30, "endOffset": 40}], "why": "module scope"}],
    )
    assert code == 0, f"{code} {out}"
    assert "2 range(s) credited as limits, 0 ordinary gap(s) remain" in out, out


check("a gap prints the decision that refused it", a_gap_prints_its_decision)
check("a gap with no recorded reason is still refused", a_gap_without_a_reason_is_still_refused)
check("a listed limit that is covered now fails", a_listed_limit_that_is_covered_now_fails)
check("a missing report does not judge the limits file", a_missing_report_does_not_judge_the_limits_file)
check("the two numbers print every run", the_two_numbers_print_every_run)
check("one entry can cover several ranges", one_entry_can_cover_several_ranges)

print(f"browser-coverage-gate: {checks} checks passed")
