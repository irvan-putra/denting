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
import hashlib
import json
import os
import pathlib
import subprocess
import sys

MEASURES = ("ordinary_gaps",)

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
    """The recorded floor, tolerance and source of the gap count, or None when the record is absent."""
    if not FLOOR.exists():
        return None
    data = json.loads(FLOOR.read_text())
    entry = (data.get("measures") or {}).get("ordinary_gaps")
    if not isinstance(entry, dict) or not isinstance(entry.get("floor"), int):
        return None
    return data


def repo_path(name):
    """The repository path a report names, or None when it is not a file here."""
    path = name.split("#")[0].split("?")[0]
    path = path.split("://")[-1]
    if "://" in name:
        path = path.split("/", 1)[-1] if "/" in path else path
    path = path.lstrip("/")
    return path or None


def source_of(names):
    """A hash of the files this run measured, so two runs can be known to have measured one source."""
    override = os.environ.get("BROWSER_COVERAGE_SOURCE")
    if override:
        return override
    pairs = []
    for name in sorted(set(names)):
        path = repo_path(name)
        if not path or not pathlib.Path(path).is_file():
            continue
        done = subprocess.run(["git", "hash-object", path], capture_output=True, text=True)
        if done.returncode != 0:
            continue
        pairs.append(f"{path}:{done.stdout.strip()}")
    if not pairs:
        return None
    return hashlib.sha256("\n".join(pairs).encode()).hexdigest()


def held(entry, count, source, total_now):
    """The floor, the tolerance and the pair the gap count is judged against.

    The tolerance is the widest spread ever seen between two runs of one source, and it applies at
    every source: the jitter is the instrument's, not the code's - V8 compiles one more nested block
    lazily in one run than the other - so a change that moves the page does not make it a different
    instrument. It widens only from a pair of runs at one source, never from a run judged on its own.
    """
    floor = entry["floor"]
    tolerance = entry.get("tolerance") or 0
    from_source = entry.get("tolerance_source")
    from_pair = entry.get("tolerance_pair")
    counts = list(entry.get("counts") or [])
    seen = list(entry.get("totals") or [])
    if source and entry.get("source") == source and counts:
        spread = max(counts + [count]) - min(counts + [count])
        if spread > tolerance:
            tolerance = spread
            from_source = source
            from_pair = (
                f"from {min(counts + [count])} and {max(counts + [count])} at source {source[:12]}, "
                f"totals {min(seen + [total_now])} and {max(seen + [total_now])}"
            )
        return (floor, tolerance, from_pair or "no pair measured a gap yet", counts + [count],
                seen + [total_now], source, from_source)
    pair = from_pair or "no pair measured a gap yet"
    if source and from_source and from_source != source:
        pair = (f"{pair} - a different source than this run's {source[:12]}, because the jitter is "
                "the instrument's and not the code's")
    return floor, tolerance, pair, [count], [total_now], source, from_source


def write_floor(record, floor, tolerance, counts, totals, source, from_source, from_pair):
    """Write the gap count's record: the floor may only fall, the tolerance only widens on a pair."""
    entry = record["measures"]["ordinary_gaps"]
    entry["floor"] = floor
    entry["tolerance"] = tolerance
    entry["tolerance_source"] = from_source
    entry["tolerance_pair"] = from_pair
    entry["counts"] = counts
    entry["totals"] = totals
    entry["source"] = source
    record["recorded"] = ("the gap count holds the fewest recorded, with the widest same-source gap "
                          "ever seen as its tolerance, applied at every source")
    FLOOR.write_text(json.dumps(record, indent=2) + "\n")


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
    measured = []
    total_ranges = 0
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
            measured.append(name_of(entry))
            total_ranges += entry["total"]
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

    record = load_floor()
    judged = None
    if record is None:
        print(
            f"browser coverage gate: {FLOOR} is missing or names no floor; the floor is the best this "
            "repository has recorded, so there is nothing to hold the count against"
        )
        failures += 1
    elif reports_read:
        source = source_of(measured)
        floor, tolerance, pair, counts, totals, src, from_source = held(
            record["measures"]["ordinary_gaps"], ordinary, source, total_ranges
        )
        judged = (floor, tolerance)
        share = (100.0 * tolerance / ordinary) if ordinary else 0.0
        print(
            f"browser coverage gate: ordinary_gaps floor {floor}, tolerance {tolerance} of "
            f"{ordinary} ({share:.1f}%) ({pair}), this run {ordinary}"
        )
        if ordinary > floor + tolerance:
            print(
                f"browser coverage gate: ordinary_gaps is {ordinary - floor - tolerance} over the floor of "
                f"{floor} plus a tolerance of {tolerance}; the count may only fall"
            )
            failures += 1
        elif failures:
            print(
                "browser coverage gate: the count is inside its floor and tolerance, but this run failed "
                "on the lines above, so it is not the run that moves the record"
            )
        else:
            write_floor(record, min(floor, ordinary), tolerance, counts, totals, src, from_source,
                        from_pair=pair)
            print(
                f"browser coverage gate: the record is written - ordinary_gaps floor "
                f"{record['measures']['ordinary_gaps']['floor']} with a tolerance of "
                f"{record['measures']['ordinary_gaps']['tolerance']}"
            )

    if failures:
        if judged:
            held_text = f"ordinary_gaps floor {judged[0]} plus a tolerance of {judged[1]}"
        elif record:
            entry = record["measures"]["ordinary_gaps"]
            held_text = f"ordinary_gaps floor {entry['floor']} plus a tolerance of {entry.get('tolerance', 0)}"
        else:
            held_text = "no floor recorded"
        print(f"browser coverage gate: {failures} failure(s) above, with {ordinary} ordinary gap(s) against {held_text}")
        return 1
    print(
        f"browser coverage gate: {total_files} files, every range covered except the "
        f"{credited} written limit range(s), with {ordinary} ordinary gap(s) inside the floor of "
        f"{judged[0]} and a tolerance of {judged[1]}"
    )
    return 0

if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
