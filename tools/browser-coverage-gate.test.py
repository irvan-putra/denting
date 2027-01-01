#!/usr/bin/env python3
"""The gate's own rules, tested like code.

The rules are easy to get wrong in the same direction - a gap refused without saying why, a limit
judged against a report that was never read, a floor that moves without a measurement - so they are
pinned here rather than trusted to a careful reading.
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


def run(report, limits, name="coverage-browser.json", floor=0, floor_file=True, tolerance=0,
        rec_source=None, source="s1"):
    """Run the gate over a report, a limits list and a floor, all written fresh for the case."""
    work = pathlib.Path(tempfile.mkdtemp())
    path = work / name
    if report is not None:
        path.write_text(json.dumps(report))
    limits_path = work / "limits.json"
    limits_path.write_text(json.dumps({"limits": limits}))
    floor_path = work / "floor.json"
    if floor_file:
        counts = [floor] if not tolerance else [floor, floor + tolerance]
        floor_path.write_text(json.dumps({"measures": {"ordinary_gaps": {
            "floor": floor, "tolerance": tolerance, "counts": counts, "totals": [1] * len(counts),
            "source": rec_source,
            "tolerance_source": rec_source if tolerance else None,
            "tolerance_pair": (f"from {floor} and {floor + tolerance} at source {rec_source}, totals 1 and 1"
                               if tolerance else "no pair measured a gap yet")}},
            "about": "a case", "rule": "a case"}))
    env = dict(os.environ, BROWSER_COVERAGE_LIMITS=str(limits_path), BROWSER_COVERAGE_FLOOR=str(floor_path),
               BROWSER_COVERAGE_SOURCE=source)
    done = subprocess.run(
        [sys.executable, str(GATE), str(path)], capture_output=True, text=True, env=env
    )
    return done.returncode, done.stdout + done.stderr, floor_path


def file_entry(gaps, covered=1, total=2):
    return {
        "file": "/web/app.js",
        "covered": covered,
        "total": total,
        "gaps": gaps,
        "ranges": [{"startOffset": 0, "endOffset": 100, "count": 1}],
    }


def gap(start=10, end=20, why="the function around it never ran"):
    return {"startOffset": start, "endOffset": end, "why": why}


# A gap is refused for a reason the merge decided, and that reason is what tells a reader whether
# it is a real gap or a rule that refused too much. The floor is 0 here, so one gap is over it.
def a_gap_prints_its_decision():
    code, out, _ = run({"files": [file_entry([gap()])]}, [])
    assert code == 1, f"a gap over the floor has to fail the gate: {code} {out}"
    assert "GAP at 10-20" in out, out
    assert "the function around it never ran" in out, f"the decision is not printed: {out}"


# A gap the merge did not explain is still counted, and no reason is invented for it.
def a_gap_without_a_reason_is_still_refused():
    code, out, _ = run({"files": [file_entry([{"startOffset": 10, "endOffset": 20}])]}, [])
    assert code == 1, f"{code} {out}"
    assert "GAP at 10-20" in out, out
    assert " - " not in out.split("GAP at 10-20")[1].split("\n")[0], f"a reason was invented: {out}"


# A listed range that is covered now is a failure: an entry cannot outlive its reason.
def a_listed_limit_that_is_covered_now_fails():
    code, out, _ = run(
        {"files": [{"file": "/web/app.js", "covered": 2, "total": 2, "gaps": [], "ranges": []}]},
        [{"file": "/web/app.js", "startOffset": 10, "endOffset": 20, "why": "never reachable"}],
    )
    assert code == 1, f"{code} {out}"
    assert "delete that entry" in out, out


# A missing report fails on its own. It is not evidence that a limit became reachable, so the gate
# must not tell a reader to delete a valid entry because it could not see a report.
def a_missing_report_does_not_judge_the_limits_file():
    code, out, _ = run(
        None,
        [{"file": "/web/app.js", "startOffset": 10, "endOffset": 20, "why": "never reachable"}],
    )
    assert code == 1, f"a missing report has to fail: {code} {out}"
    assert "is missing" in out, out
    assert "delete that entry" not in out, f"a valid limit was called stale: {out}"


# The two numbers print on every run, so a limits list that outgrows the ordinary gaps is visible
# in the run itself rather than in a later reading of the file.
def the_two_numbers_print_every_run():
    code, out, _ = run({"files": [file_entry([gap(), gap(30, 40)])]},
                       [{"file": "/web/app.js", "startOffset": 10, "endOffset": 20, "why": "never reachable"}])
    assert code == 1, f"{code} {out}"
    assert "1 range(s) credited as limits, 1 ordinary gap(s) remain" in out, out


# One entry can cover several ranges, which is how the module-scope shapes share one reason.
def one_entry_can_cover_several_ranges():
    code, out, _ = run(
        {"files": [file_entry([gap(), gap(30, 40)])]},
        [{"file": "/web/app.js", "ranges": [{"startOffset": 10, "endOffset": 20},
                                            {"startOffset": 30, "endOffset": 40}], "why": "module scope"}],
    )
    assert code == 0, f"{code} {out}"
    assert "2 range(s) credited as limits, 0 ordinary gap(s) remain" in out, out


# The floor is a count, not a demand for zero: a run at the floor passes, and it prints the floor
# and the count side by side so nobody has to guess which number is which.
def a_run_at_the_floor_passes():
    code, out, floor_path = run({"files": [file_entry([gap(), gap(30, 40)])]}, [], floor=2)
    assert code == 0, f"a run at the floor has to pass: {code} {out}"
    assert "ordinary_gaps floor 2, tolerance 0 of 2 (0.0%)" in out, out
    assert json.loads(floor_path.read_text())["measures"]["ordinary_gaps"]["floor"] == 2, "a run at the floor moved the record"


# One more gap than the floor is the failure the floor exists for, and the line says both numbers.
def one_more_gap_than_the_floor_fails():
    code, out, floor_path = run({"files": [file_entry([gap(), gap(30, 40), gap(50, 60)])]}, [], floor=2)
    assert code == 1, f"a run above the floor has to fail: {code} {out}"
    assert "ordinary_gaps floor 2, tolerance 0 of 3 (0.0%)" in out, out
    assert "ordinary_gaps is 1 over the floor of 2 plus a tolerance of 0" in out, out
    assert json.loads(floor_path.read_text())["measures"]["ordinary_gaps"]["floor"] == 2, "a failing run moved the record"


# Fewer gaps than the floor lowers it, and the gate writes the new number itself: a record nobody
# writes is a record that never moves.
def a_run_under_the_floor_lowers_it():
    code, out, floor_path = run({"files": [file_entry([gap()])]}, [], floor=5)
    assert code == 0, f"a run under the floor has to pass: {code} {out}"
    assert "the record is written - ordinary_gaps floor 1" in out, out
    written = json.loads(floor_path.read_text())
    assert written["measures"]["ordinary_gaps"]["floor"] == 1, f"the floor was not written: {written}"
    assert written["about"] == "a case", "the file's own account of itself was lost"


# A run that failed on another line is not the run that moves the record, even with fewer gaps: a
# measurement taken next to a broken run is not the best this repository has recorded.
def a_failed_run_does_not_lower_the_floor():
    code, out, floor_path = run(
        {"files": [file_entry([gap()])]},
        [{"file": "/web/app.js", "startOffset": 90, "endOffset": 99, "why": "never reachable"}],
        floor=5,
    )
    assert code == 1, f"{code} {out}"
    assert "not the run that moves the record" in out, out
    assert json.loads(floor_path.read_text())["measures"]["ordinary_gaps"]["floor"] == 5, "a failed run moved the record"


# A floor that is not there is a failure, not a free pass: the count has nothing to be held to, and
# a gate that cannot say what it holds is not a gate.
def a_missing_floor_fails():
    code, out, _ = run({"files": [file_entry([])]}, [], floor_file=False)
    assert code == 1, f"a missing floor has to fail: {code} {out}"
    assert "names no floor" in out, out


check("a gap prints the decision that refused it", a_gap_prints_its_decision)
check("a gap with no recorded reason is still refused", a_gap_without_a_reason_is_still_refused)
check("a listed limit that is covered now fails", a_listed_limit_that_is_covered_now_fails)
check("a missing report does not judge the limits file", a_missing_report_does_not_judge_the_limits_file)
check("the two numbers print every run", the_two_numbers_print_every_run)
check("one entry can cover several ranges", one_entry_can_cover_several_ranges)
check("a run at the floor passes", a_run_at_the_floor_passes)
check("one more gap than the floor fails", one_more_gap_than_the_floor_fails)
check("a run under the floor lowers it", a_run_under_the_floor_lowers_it)
check("a failed run does not lower the floor", a_failed_run_does_not_lower_the_floor)
# A run one over the floor passes inside a measured tolerance, and the pair that set it prints.
def a_run_inside_the_tolerance_passes():
    code, out, floor_path = run({"files": [file_entry([gap(), gap(30, 40), gap(50, 60)])]}, [],
                                floor=2, tolerance=1, rec_source="s1")
    assert code == 0, f"a run inside the tolerance has to pass: {code} {out}"
    assert "ordinary_gaps floor 2, tolerance 1 of 3 (33.3%)" in out, out
    assert "(from 2 and 3 at source s1" in out, out


# One more than floor plus tolerance still fails, at a source the tolerance did not come from.
def one_more_than_floor_plus_tolerance_fails():
    code, out, _ = run({"files": [file_entry([gap(), gap(30, 40), gap(50, 60), gap(70, 80)])]}, [],
                       floor=2, tolerance=1, rec_source="s1", source="s2")
    assert code == 1, f"a run over floor plus tolerance has to fail: {code} {out}"
    assert "ordinary_gaps is 1 over the floor of 2 plus a tolerance of 1" in out, out
    assert "a different source than this run's s2" in out, out


check("a missing floor fails", a_missing_floor_fails)
check("a run inside the tolerance passes", a_run_inside_the_tolerance_passes)
check("one more than floor plus tolerance fails", one_more_than_floor_plus_tolerance_fails)

print(f"browser-coverage-gate: {checks} checks passed")
