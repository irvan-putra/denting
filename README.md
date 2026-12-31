# denting

Tell your story with music. You say what should happen, in whatever
words you have; denting turns that into written notes you can hear,
revise and take away as a real `.mid` file, plus handover notes a
professional musician can pick up and finish.

Built to the spec _Tell Your Story With Music: Customer Stories and
Product Spec_ by [Christoforus Yoga Haryanto](https://github.com/cyharyanto)
([cyharyanto.com](https://www.cyharyanto.com)), used under
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The
original document is in [docs/spec/](docs/spec/ATTRIBUTION.md). denting
is the product built on it; the spec's author does not endorse denting.

Status: **early draft (v0.1.0)**.

Try it: <https://vanipy.com/denting/> (GitHub Pages from this repo's `index.html`).

New here? [Your first song in denting](docs/first-song.md) walks the same
steps as the guide inside the app, with what to press and what to expect.

The roadmap is the [Planned, not built yet](#planned-not-built-yet): one line per item, each pointing at its issue.

## What works today

- Import any `.mid` file; controller data it carries is preserved.
- Bring in a tune written as ABC: paste the text or open a `.abc` file, and
  it becomes a piece you edit and play like any other. The subset denting
  writes out reads back exactly; a text it cannot read whole is refused with
  the reason and the piece you had is left alone. ABC carries notes, metre and
  tempo only, so imported parts start at a plain piano and each drum position
  comes back as one fixed drum sound.
- Direct it with everyday words. Local, deterministic, no AI model and
  no cost: "this is a bit too high", "louder", "slower", "transpose up
  2", "90 bpm". A vague request gets a reasonable attempt you can steer
  by listening.
- Aim a request at one part and a stretch of beats. **Everything outside
  the aim stays exactly as it was** - enforced by the edit engine, not
  promised in prose: notes outside the aim are never handed to the
  transform, and are verified identical afterwards.
- Every change begins with your request and says what it understood and
  did. Earlier states are kept; return to any of them.
- Mark the moments that matter straight from conversation: "at 0:42
  everyone looks at the stage" lands a marker on exactly that instant;
  "90 bpm at beat 8" edits the tempo map. Both travel in the `.mid` and
  the handover notes.
- See the written notes as a printable score (quantized to a
  sixteenth-note grid; loudness and fine timing not shown - the .mid
  stays the source of truth)
- Reuse what works: "save this as fanfare" keeps the aimed stretch as a
  named fragment, "insert fanfare at beat 16" combines it back in, and
  "prompt NAME: the words" keeps phrasings that worked. "library" lists
  what you have. Aiming works in words too: "make only the drums
  louder", "transpose beat 3 up 2", "the first half, softer" (beats
  count from 1, the way people count). The product also offers material of its own: four
  original seed fragments (cadence, groove, walking bass, fanfare) ship
  in the library, written as note data for denting so the license stays
  clean.
- Think first: "note: ..." is recorded as discussion and never moves
  the music.
- Honest self-checks: after every change, denting reports checks of the
  written notes - overlaps, notes too short to hear, flat dynamics,
  pitches at instrument edges, drum keys outside the General MIDI
  guarantee, endings that may not land, identical sections. They are
  labeled as checks of the notes, never as judgments of the sound, and
  where the piece falls short the handover notes say so.
- Export the `.mid` and the handover notes (purpose, structure, timing,
  the moments that matter) at any time. The purpose also travels inside
  the `.mid` itself as a plain text event, so intent survives even when
  the notes file is all that gets passed on. Your work is yours; nothing
  leaves your device unless you export it.

## Planned, not built yet

The AI music director itself. The spec requires an AI model to do the
musical work, but which model, which platform and who pays for each
request are open questions (see [docs/decisions.md](docs/decisions.md)).
This draft wires no model and makes no paid request; a request that
needs one says so plainly. The spec author's own implementation, Sonata,
wires one by asking the person to paste an API key and billing every
request to it, which the no-usage-billing constraint in
[docs/decisions.md](docs/decisions.md) rules out here (Kaji note:
[Sonata](https://vanipy.com/kaji/sonata/)). Also planned: composing from
scratch, deeper beat-fine aiming in conversation, and the aim drawn where
it applies, as a band over the score you can drag so the range you hear
is the range you see. Background:
[Drawing dynamic visualizations](https://vanipy.com/kaji/drawing-dynamic-visualizations/).

The one model looked at for that so far, YuE2, is written up in Kaji:
[YuE2: lyrics in, a finished song out](https://vanipy.com/kaji/yue/).

Tracked as issues #1, #2 and #3.

## Develop

After cloning, run `sh ci/install-hooks.sh` once, so the identity check runs
before every commit.

```sh
node tests/run.js   # 169 unit tests
# interop: the export is opened by two independent MIDI implementations
# (Python mido and JS @tonejs/midi), in CI
node tests/export-fixture.js /tmp/f.mid && python3 tests/interop_mido.py /tmp/f.mid   # independent read via mido, no dependencies
```

`core/` is a dependency-free ES-module library (song model, Standard
MIDI File reader/writer, aimed-edit engine, revisions, handover
document, request director). `web/` is the browser app on top of it;
`index.html` at the repo root is the app, served by GitHub Pages.

## License

denting's own code: GNU Affero General Public License v3.0 (see
LICENSE). The spec document keeps its own CC BY-SA 4.0 license; see
docs/spec/ATTRIBUTION.md.

---

## Roadmap

One line per open item, and the line points at the issue that carries it.

- [#1 The AI music director](https://github.com/irvan-putra/denting/issues/1)
- [#2 Composing from scratch and beat-fine aiming](https://github.com/irvan-putra/denting/issues/2)
- [#3 Aim on the drawing: the range you hear is the range you see](https://github.com/irvan-putra/denting/issues/3)

- [#4 Unit tests for the logic the browser tests reach through the page](https://github.com/irvan-putra/denting/issues/4)
- [#5 Collect coverage from the browser flows that already run](https://github.com/irvan-putra/denting/issues/5)
- [#6 Mutation testing: the gate, the weekly run and the first measurement](https://github.com/irvan-putra/denting/issues/6)
- [#7 Coverage gate red on ci and browser coverage, on every head since 2e9e97c8](https://github.com/irvan-putra/denting/issues/7)
- [#8 A caller-supplied aim is used for the plan but never described](https://github.com/irvan-putra/denting/issues/8)
- [#9 A track with no program change is described as "program null" in the handover](https://github.com/irvan-putra/denting/issues/9)
- [#11 Four engine validation tests fail: the refusals they expect no longer fire](https://github.com/irvan-putra/denting/issues/11)
- [#13 Browser coverage: the pinned Chrome build is gone from the known-good list](https://github.com/irvan-putra/denting/issues/13)
- [#15 A promise-by-promise account: each of the spec's sixteen promises, how denting keeps it, and what is not shown yet](https://github.com/irvan-putra/denting/issues/15)
- [#16 the patuh gate pins a commit patuh's history no longer holds](https://github.com/irvan-putra/denting/issues/16)
- [#17 a coverage point prints 100.0 while a count is short](https://github.com/irvan-putra/denting/issues/17)
- [#18 the release gate pin still names a commit patuh no longer holds](https://github.com/irvan-putra/denting/issues/18)
- [#19 The coverage gate should refuse to run without its install instead of resolving a different c8](https://github.com/irvan-putra/denting/issues/19)
- [#6 Mutation testing: the gate, the weekly run and the first measurement](https://github.com/irvan-putra/denting/issues/6)

- [#15 A promise-by-promise account: each of the spec's sixteen promises, how denting keeps it, and what is not shown yet](https://github.com/irvan-putra/denting/issues/15)

Built with AI assistance (Instinct and others). Not everything has been reviewed by Irvan.
