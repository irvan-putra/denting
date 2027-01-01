#!/usr/bin/env python3
"""Fail when a browser run's gap count rises above the floor this repository has recorded.

The figure per file is the thing to read: V8 records coverage only for the functions a page
entered, so a total is not comparable across changes. What is comparable is a file against itself:
if the page enters a function and leaves one of its ranges at zero, that is a gap.

How many gaps are allowed is a record, not a demand for zero (Irvan, 31 December 2026: a gate
holds the best a repository has recorded and may only rise). tools/browser-coverage-floor.json
carries the fewest ordinary gaps this repository has ever recorded, and:

- a run with more gaps than the floor fails, and prints both numbers;
- a run with fewer lowers the floor, and this gate writes the new number, so the record moves
  with the run that earned it rather than with someone remembering to edit a file;
- a run at exactly the floor passes.

The floor counts ordinary gaps only. A range the browser provably cannot reach is listed in
tools/browser-coverage-limits.json with the reason and the call path that proves it, and that
file's rule still holds exactly as it did: a gap that is not listed counts against the floor, and
an entry is deleted the moment its range becomes reachable - so a listed range that is covered now
fails the gate rather than passing as a credit.

Every run prints the floor and this run's count: two numbers that only appear in a file someone
has to open are two numbers nobody compares.

A missing report is a failure rather than "not measured yet", and it is not evidence that a limit
became reachable - telling a reader to delete a valid entry is worse than saying nothing.

    python3 tools/browser-coverage-gate.py coverage-browser.json [more reports...]
"""
import json
import os
import pathlib
import sys

# The two files the rule reads, overridable so the gate's own tests can hand them a floor and a
# list instead of the repository's.
LIMITS = pathlib.Path(
    os.environ.get("BROWSER_COVERAGE_LIMITS") or pathlib.Path(__file__).with_name("browser-coverage-limits.json")
)
FLOOR = pathlib.Path(
    os.environ.get("BROWSER_COVERAGE_FLOOR") or pathlib.Path(__file__).with_name("browser-coverage-floor.json")
)


def load_limits():
    if not LIMITS.exists():
        return {}
    data = json.loads(LIMITS.read_text())
    listed = {}
    for entry in data.get("limits", []):
        # An entry may name one range or several: the module-scope shapes all
        # share one reason, and one entry keeps that reason in one place.
        for r in entry.get("ranges") or [{"startOffset": entry["startOffset"], "endOffset": entry["endOffset"]}]:
            listed[(entry["file"], r["startOffset"], r["endOffset"])] = entry
    return listed


def load_floor():
    """The fewest ordinary gaps recorded, or None when the record is not there to hold."""
    if not FLOOR.exists():
        return None
    data = json.loads(FLOOR.read_text())
    floor = data.get("floor")
    return floor if isinstance(floor, int) and floor >= 0 else None


def write_floor(floor, was):
    """Lower the record to this run's count, keeping the file's own account of what it is."""
    data = json.loads(FLOOR.read_text())
    data["floor"] = floor
    data["recorded"] = f"{was} gap(s) until a run measured {floor}; this file may only fall"
    FLOOR.write_text(json.dumps(data, indent=2) + "\n")


def name_of(entry):
    return entry.get("file") or entry.get("url") or "(unnamed)"


def main(paths):
    if not paths:
        print("browser coverage gate: no report named, so nothing was measured")
        return 1

    limits = load_limits()
    seen = set()
    credited = 0
    ordinary = 0
    failures = 0
    total_files = 0
    reports_read = 0
    for raw in paths:
        path = pathlib.Path(raw)
        if not path.exists():
            print(f"browser coverage gate: {path} is missing; the run that writes it did not")
            failures += 1
            continue
        report = json.loads(path.read_text())
        files = report.get("files") or []
        if not files:
            print(f"browser coverage gate: {path} names no files, so it measured nothing")
            failures += 1
            continue
        total_files += len(files)
        reports_read += 1
        print(f"{path}:")
        for entry in files:
            print(f"  {name_of(entry)} {entry['covered']}/{entry['total']}")
            for gap in entry.get("gaps", []):
                key = (name_of(entry), gap["startOffset"], gap["endOffset"])
                seen.add(key)
                if key in limits:
                    credited += 1
                    print(f"    known limit at {gap['startOffset']}-{gap['endOffset']}: {limits[key]['why']}")
                else:
                    ordinary += 1
                    decided = gap.get("why")
                    print(
                        f"    GAP at {gap['startOffset']}-{gap['endOffset']}: not listed in the limits file"
                        + (f" - {decided}" if decided else "")
                    )

    for key, entry in (limits.items() if reports_read else []):
        if key not in seen:
            print(
                f"browser coverage gate: the limits file names {key[0]} {key[1]}-{key[2]}, "
                "which is covered or gone now; delete that entry"
            )
            failures += 1

    # Both numbers every run, so a limits list that outgrows the ordinary gaps is
    # visible in the run itself rather than in a later reading of the file.
    print(
        f"browser coverage gate: {credited} range(s) credited as limits, "
        f"{ordinary} ordinary gap(s) remain"
    )

    floor = load_floor()
    if floor is None:
        print(
            f"browser coverage gate: {FLOOR} is missing or names no floor; the floor is the best "
            "this repository has recorded, so there is nothing to hold the count against"
        )
        failures += 1
    elif reports_read:
        print(f"browser coverage gate: floor {floor} gap(s), this run {ordinary} gap(s)")
        if ordinary > floor:
            print(
                f"browser coverage gate: {ordinary} gap(s) is {ordinary - floor} more than the floor of "
                f"{floor}; the count may only fall"
            )
            failures += 1
        elif ordinary < floor and failures == 0:
            write_floor(ordinary, floor)
            print(
                f"browser coverage gate: the floor falls from {floor} to {ordinary} gap(s), "
                f"written to {FLOOR}"
            )
            floor = ordinary
        elif ordinary < floor:
            print(
                f"browser coverage gate: {ordinary} gap(s) is under the floor of {floor}, but this run "
                "failed on the lines above, so it is not the run that moves the record"
            )

    if failures:
        held = "no floor recorded" if floor is None else f"a floor of {floor}"
        print(f"browser coverage gate: {failures} failure(s) above, with {ordinary} ordinary gap(s) against {held}")
        return 1
    print(
        f"browser coverage gate: {total_files} files, every range covered except the "
        f"{credited} written limit range(s), with {ordinary} ordinary gap(s) inside the floor of {floor}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
