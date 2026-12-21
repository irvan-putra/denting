# Your first song in denting

A written walkthrough of the guide inside the app. The same steps run
there when you press "guide me through a first song"; this page is for
reading before you start, or for following on a second screen.

Open the app: <https://vanipy.com/denting/>

![The guide open in denting, at the "say it your way" step](first-song-guide.png)

## The loop

1. **Say what the music is for.** In "what is this music for?", write the
   occasion in your own words. denting remembers it for every later
   request, so a direction like "make it grander" has something to mean.
2. **Start from the example.** Press "Load Balonku example" for a real
   children's singalong melody (supplied pitches, assumed rhythm), so
   there is music to work on. You can import any `.mid` of your own
   instead.
3. **Hear it.** Press Play. The preview is a plain synth; the exported
   `.mid` carries the real instrument numbers. Drag the timeline under
   the buttons to jump to a spot instead of replaying from the start.
4. **Say it your way.** Leave the two beats boxes empty so no spot is
   aimed, type "make it faster" and press Direct. Press Play before and
   after: the whole piece clearly speeds up. "make it softer" works too;
   it changes note loudness, which is subtler to hear.
5. **Aim at one moment.** Set the aim to beats 65 to 69, ask
   "insert fanfare at beat 65" and press Direct. Only the aimed stretch
   changes; the edit engine checks that everything outside it is
   identical afterwards.
6. **Read "does it hold together?".** It flags mechanical issues in the
   notes, such as every note having the same loudness. It is a
   checklist, not a judgment of taste.
7. **Bring an assistant in, by hand.** Type your request in the request
   box first, then press "Copy brief for an assistant". Paste the brief
   to an assistant you already use, paste its JSON plan into the box
   here, press "Check plan" and read the preview, then "Apply plan". If
   the plan says "none", the assistant never got your request: say the
   edit in words and paste its new plan back. Nothing changes before you
   apply.
8. **Take it with you.** Three ways out. "Export .mid" is the music
   file, which opens in any music software and stays the source of
   truth. "Export handover notes (text)" is a summary a musician can
   read: purpose, structure, the moments that matter. "Print sheet
   notes" draws the score of the current piece; save it as a PDF from
   the browser's print dialog. The score is a reading picture, snapped
   to a grid and without loudness.
9. **Change your mind freely.** Every state is kept under "earlier
   states", and you can return to any of them.

## The assistant bridge, exactly as it is

No AI is built into denting. The bridge is a copy and paste loop:
denting writes a short brief of your piece (its purpose, parts, length,
the exact edit vocabulary) together with the request you typed, you
paste it to an assistant you already use, and you paste the assistant's
plan back. "Check plan" previews what the plan would do without touching
the music, and calls out a plan that says "none" (the assistant did not
get your request). "Apply plan" runs it. The app itself sends nothing
anywhere: pasting the brief to your assistant is you sharing that
summary, by hand, and it is the only sharing the bridge does.

A plan can only use the same edits as typed commands: transpose, louder,
softer, faster, slower, set the tempo, aimed at a part and a beat range.
Composing a new piece from a description is not possible this way.

## What denting cannot do yet

It cannot hold a conversation, and it cannot compose a new piece from a
description. Both stay on the [planned list](../README.md#planned-not-built-yet)
until they are real.

## Good to know

- **Where it runs:** entirely in your browser; your work stays on your
  device unless you export it.
- **The file that matters:** the `.mid` is the source of truth; the
  on-page score is a reading picture snapped to a grid.
- **Built on:** Christoforus Yoga Haryanto's spec (CC BY-SA 4.0), with
  his two Balonku arrangements hosted with permission.
- **License:** AGPL-3.0 for denting's code; documentation passages that
  paraphrase the spec are CC BY-SA 4.0, as
  [docs/spec/ATTRIBUTION.md](spec/ATTRIBUTION.md) sets out.

Checked against the app at draft v0.4.19 on 21 Dec 2026. The screenshot
is the real app, taken on 20 Nov 2026; the guide step it shows reads the
same in the current guide.
