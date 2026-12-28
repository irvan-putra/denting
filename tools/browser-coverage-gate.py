#!/usr/bin/env python3
"""Fail unless a browser run covered every range it reported.

The figure per file is the thing to read: V8 records coverage only for the functions a page
entered, so a total is not comparable across changes. What is comparable is a file against itself:
if the page enters a function and leaves one of its ranges at zero, that is a gap, and this gate
refuses it. No exclusions, no threshold below the whole report, and a missing report is a failure
rather than "not measured yet".

    python3 tools/browser-coverage-gate.py coverage-browser.json [more reports...]

A report names its files as `file` (the page's own paths) or `url` (what the browser asked for);
either is read, because the flows that collect from playwright write the URL and the ones that
drive Chrome over CDP write the path.

A range the browser provably cannot reach is listed in tools/browser-coverage-limits.json with
the reason and the call path that proves it. The rule that file states, and this gate enforces:
a gap that is not listed is a failure, and an entry is deleted the moment its range becomes
reachable - so a listed range that is now covered fails too.

That last judgement needs a report to judge against. When no report was read, the gate says so and
stops there: a missing report is not evidence that a limit became reachable, and telling a reader to
delete a valid entry is worse than saying nothing.
"""
import json
import os
import pathlib
import sys

# The file the rule reads, overridable so the gate's own tests can hand it a list instead of the
# repository's.
LIMITS = pathlib.Path(
    os.environ.get("BROWSER_COVERAGE_LIMITS") or pathlib.Path(__file__).with_name("browser-coverage-limits.json")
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
                    failures += 1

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
    if failures:
        print(f"browser coverage gate: {failures} gap(s); every range has to be covered")
        return 1
    print(
        f"browser coverage gate: {total_files} files, every range covered except the "
        f"{credited} written limit range(s)"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
