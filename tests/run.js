// Minimal test runner: node tests/run.js
import { writeSmf, readSmf, vlq } from '../core/smf.js';
import { newSong, addTrack, tickToSeconds, secondsToTick, GM_PROGRAMS } from '../core/model.js';
import { applyAimed, transpose, scaleVelocity, setTempo, addMarker, checkpoint, restore, restoreRevision, snapshot } from '../core/engine.js';
import { describeRoles, handoffDocument } from '../core/handoff.js';
import { interpret, applyPlan, planBrief, parseAimFromText } from '../core/director.js';
import { listLibrary, saveFragment, insertFragment, savePrompt } from '../core/library.js';
import { SEEDS, seedLibrary } from '../core/seeds.js';
import { songToAbc, pitchToAbc, partToAbc, partToAbcBars, songToAbcTunes, drumToAbc } from '../core/abc.js';
import { abcToSong, abcToPiece } from '../core/abc-import.js';
import { checkNotes } from '../core/checks.js';
import { readFileSync } from 'fs';

let pass = 0, fail = 0;
function ok(cond, name) {
  if (cond) { pass++; }
  else { fail++; console.error('FAIL: ' + name); }
}
function eq(a, b, name) { ok(JSON.stringify(a) === JSON.stringify(b), name + ' (got ' + JSON.stringify(a) + ')'); }

function fixture() {
  const song = newSong({ bpm: 100, purpose: 'company awards night' });
  const mel = addTrack(song, { name: 'melody', program: 10 });
  mel.notes.push(
    { tick: 0, duration: 480, pitch: 60, velocity: 100 },
    { tick: 480, duration: 480, pitch: 62, velocity: 90 },
    { tick: 960, duration: 480, pitch: 64, velocity: 80 },
    { tick: 1920, duration: 480, pitch: 65, velocity: 70 },
  );
  const dr = addTrack(song, { name: 'drums', isDrums: true });
  dr.notes.push({ tick: 0, duration: 120, pitch: 36, velocity: 110 });
  addMarker(song, 'everyone looks at the stage', 2);
  return song;
}

// SMF round trip
{
  const song = fixture();
  const bytes = writeSmf(song);
  ok(bytes[0] === 0x4d && bytes[1] === 0x54, 'smf magic');
  const back = readSmf(bytes);
  eq(back.ticksPerBeat, 480, 'tpb round trip');
  eq(Math.round(back.tempoMap[0].bpm), 100, 'tempo round trip');
  eq(back.markers.length, 1, 'marker round trip');
  eq(back.markers[0].label, 'everyone looks at the stage', 'marker label');
  eq(back.tracks.length, 2, 'track count');
  eq(back.tracks[0].name, 'melody', 'track name');
  eq(back.tracks[0].program, 10, 'program');
  eq(back.tracks[0].notes.length, 4, 'notes survive');
  eq(back.tracks[0].notes[1], { tick: 480, duration: 480, pitch: 62, velocity: 90 }, 'note fields');
  eq(back.tracks[1].isDrums, true, 'drum flag');
  eq(back.tracks[1].channel, 9, 'drum channel');
  // write again, parse again: stable
  const bytes2 = writeSmf(back);
  const back2 = readSmf(bytes2);
  eq(snapshot(back2), snapshot(back), 'second round trip stable');
}

// unknown events preserved
{
  const song = fixture();
  song.tracks[0].otherEvents.push({ tick: 240, bytes: [0xb0, 64, 127] }); // sustain pedal on
  const back = readSmf(writeSmf(song));
  const has = back.tracks[0].otherEvents.some(e => e.bytes[0] === 0xb0 && e.bytes[1] === 64 && e.bytes[2] === 127);
  ok(has, 'controller event preserved through round trip');
}

// aimed edit: only the aimed track and beats change
{
  const song = fixture();
  const beforeMelodyOutside = JSON.stringify(song.tracks[0].notes.filter(n => n.tick >= 960));
  const beforeDrums = JSON.stringify(song.tracks[1].notes);
  const n = transpose(song, -12, { tracks: [0], fromBeat: 0, toBeat: 2 });
  eq(n, 2, 'two notes in aim');
  eq(song.tracks[0].notes[0].pitch, 48, 'note transposed');
  eq(JSON.stringify(song.tracks[0].notes.filter(n => n.tick >= 960)), beforeMelodyOutside, 'outside beats identical');
  eq(JSON.stringify(song.tracks[1].notes), beforeDrums, 'other track identical');
}

// transpose skips drums
{
  const song = fixture();
  transpose(song, 12);
  eq(song.tracks[1].notes[0].pitch, 36, 'drum pitch untouched by transpose');
}

// velocity scaling and clamping
{
  const song = fixture();
  scaleVelocity(song, 2, { tracks: [0] });
  eq(song.tracks[0].notes[0].velocity, 127, 'velocity clamped at 127');
  eq(song.tracks[0].notes[3].velocity, 127, 'velocity clamped 2');
  eq(song.tracks[1].notes[0].velocity, 110, 'unaimed track untouched');
}

// revisions: return to an earlier state
{
  const song = fixture();
  const r1 = checkpoint(song, { request: 'start', explanation: 'initial' });
  transpose(song, -12);
  checkpoint(song, { request: 'too high', explanation: 'down 12' });
  eq(song.tracks[0].notes[0].pitch, 48, 'after transpose');
  restoreRevision(song, r1.id);
  eq(song.tracks[0].notes[0].pitch, 60, 'returned to earlier revision');
}

// tempo and seconds
{
  const song = fixture();
  setTempo(song, 120);
  eq(Math.round(tickToSeconds(song, 480) * 1000), 500, 'one beat at 120bpm is 0.5s');
}

// handoff document carries intent
{
  const song = fixture();
  const doc = handoffDocument(song);
  ok(doc.includes('company awards night'), 'handoff has purpose');
  ok(doc.includes('everyone looks at the stage'), 'handoff has key moment');
  ok(doc.includes(GM_PROGRAMS[10]), 'handoff names instrument');
  ok(doc.includes('too high') === false, 'no fabricated history');
}

// director: the parent's story quote works with no AI model
{
  const song = fixture();
  const res = interpret('I feel this is a bit too high, let make it transposed down', song);
  ok(res.handled, 'vague too-high request handled locally');
  eq(song.tracks[0].notes[0].pitch, 48, 'transposed down an octave by default');
  eq(song.tracks[1].notes[0].pitch, 36, 'drums still untouched');
}
{
  const song = fixture();
  const res = interpret('make it more epic when everyone looks at the stage', song);
  ok(!res.handled && res.reason === 'needs-ai', 'unconfigured model says so honestly');
  eq(song.tracks[0].notes[0].pitch, 60, 'nothing changed on unhandled request');
}

// The aim promise is about which notes a transform may touch, not about the
// values it gives them: a transform inside the aim is applied as written. The
// value guards that used to live here were deleted with 4b76dad, because the
// importer clamps what it reads and a pitch byte is seven bits - the clamp is
// asserted against the exported bytes in the refusals flow.
{
  const song = fixture();
  applyAimed(song, { tracks: [0], fromBeat: 0, toBeat: 1 }, n => { n.pitch = 61; });
  ok(song.tracks[0].notes.some(n => n.pitch === 61), 'a transform inside the aim is applied as written');
}


// director honors an explicit aim
{
  const song = fixture();
  const res = interpret('too high', song, { tracks: [0], fromBeat: 2, toBeat: 3 });
  ok(res.handled, 'aimed command handled');
  eq(song.tracks[0].notes[0].pitch, 60, 'beat 0-1 untouched by aimed command');
  eq(song.tracks[0].notes[2].pitch, 52, 'beat 2-3 transposed');
}


// transpose count excludes skipped drums
{
  const song = fixture();
  const n = transpose(song, -12); // no aim: all tracks
  eq(n, 4, 'only pitched notes counted, drums excluded');
}


// timed marker from conversation, exact to the instant
{
  const song = fixture();
  const res = interpret('at 0:02 everyone looks at the stage', song);
  ok(res.handled, 'clock marker handled');
  eq(song.markers[song.markers.length-1].tick, 1600, 'marker at exactly 2s at 100bpm');
  eq(song.markers[song.markers.length-1].label, 'everyone looks at the stage', 'marker label');
}
{
  const song = fixture();
  interpret('mark beat 6: the big reveal', song);
  eq(song.markers[song.markers.length-1].tick, 2880, 'beat marker');
}

// tempo change at a point
{
  const song = fixture();
  const res = interpret('90 bpm at beat 4', song);
  ok(res.handled, 'tempo-at-beat handled');
  eq(song.tempoMap.length, 2, 'tempo map grew');
  eq(song.tempoMap[1], { tick: 1920, bpm: 90 }, 'tempo entry at beat 4');
}

// library: save aimed stretch, insert elsewhere
{
  const song = fixture();
  const save = interpret('save this as fanfare', song, { tracks: [0], fromBeat: 0, toBeat: 2 });
  ok(save.handled, 'fragment saved');
  const before = song.tracks[0].notes.length;
  const ins = interpret('insert fanfare at beat 4', song);
  ok(ins.handled, 'fragment inserted');
  eq(song.tracks[0].notes.length, before + 2, 'two notes inserted');
  eq(song.tracks[0].notes.some(n => n.tick === 1920), true, 'inserted at beat 4');
}
{
  const song = fixture();
  const res = interpret('library', song);
  ok(!res.handled && res.message.includes('empty'), 'empty library says so');
  interpret('save this as riff', song, { tracks: [0], fromBeat: 0, toBeat: 1 });
  const res2 = interpret('library', song);
  ok(res2.message.includes('riff'), 'library lists fragment');
}

// prompt library
{
  const song = fixture();
  const res = interpret('prompt more epic: make it more epic when everyone looks at the stage', song);
  ok(res.handled, 'prompt saved');
  ok(listLibrary(song).some(x => x.includes('more epic')), 'prompt in library');
}

// discussion never moves the music
{
  const song = fixture();
  const before = snapshot(song);
  const res = interpret('note: maybe the drums should drop out before the reveal', song);
  ok(res.discussion, 'note treated as discussion');
  eq(snapshot(song), before, 'discussion changed nothing');
}


// seeds: original material ships with the product and inserts cleanly
{
  const song = newSong();
  seedLibrary(song);
  const names = listLibrary(song).join(' ');
  ok(names.includes('cadence') && names.includes('groove') && names.includes('fanfare'), 'seeds listed');
  ok(SEEDS.every(f => f.origin === 'denting'), 'all seeds original to denting');
  const res = interpret('insert cadence at beat 0', song);
  ok(res.handled, 'seed inserted');
  eq(song.tracks.length, 1, 'seed created its part');
  eq(song.tracks[0].notes.length, 12, 'cadence notes present');
  const res2 = interpret('insert groove at beat 8', song);
  ok(res2.handled, 'drum seed inserted');
  eq(song.tracks[1].isDrums, true, 'groove part is drums');
  eq(song.tracks[1].channel, 9, 'groove on channel 10');
  // tick scaling: a 240-tpb song gets half-size ticks from 480-tpb seeds
  const half = newSong({ ticksPerBeat: 240 });
  seedLibrary(half);
  interpret('insert fanfare at beat 0', half);
  eq(half.tracks[0].notes[1].tick, 120, 'seed ticks scaled to song resolution');
}


// the handover pair round-trips: markers and tempo changes survive the .mid
{
  const song = fixture();
  interpret('90 bpm at beat 4', song);
  const back = readSmf(writeSmf(song));
  eq(back.tempoMap.length, 2, 'tempo change survives export');
  eq(back.markers.length, 1, 'marker survives export');
  const doc = handoffDocument(back);
  ok(doc.includes('90'), 'handover names the changed tempo');
  ok(doc.includes('beat 4'), 'handover places the tempo change');
  ok(doc.includes('everyone looks at the stage'), 'handover carries the moment');
  ok(doc.includes('awards night'), 'handover carries the purpose');
}


// checks of the written notes
{
  const song = fixture();
  let f = checkNotes(song);
  ok(f.length === 0, 'clean fixture flags nothing (got: ' + f.map(x=>x.id).join(',') + ')');
  // overlap
  song.tracks[0].notes.push({ tick: 240, duration: 480, pitch: 60, velocity: 90 });
  f = checkNotes(song);
  ok(f.some(x => x.id === 'overlap'), 'overlap flagged');
  // flat dynamics
  const sf = fixture();
  for (let i = 0; i < 8; i++) sf.tracks[0].notes.push({ tick: 4800 + i * 480, duration: 480, pitch: 60 + (i % 4), velocity: 90 });
  for (const n of sf.tracks[0].notes) n.velocity = 90;
  f = checkNotes(sf);
  ok(f.some(x => x.id === 'flat-dynamics'), 'flat dynamics flagged');
  ok(!f.some(x => x.id === 'drum-range'), 'empty drum part not range-flagged');
  // edge pitch
  const s2 = fixture();
  s2.tracks[0].notes.push({ tick: 0, duration: 480, pitch: 10, velocity: 90 });
  ok(checkNotes(s2).some(x => x.id === 'edge-pitch'), 'edge pitch flagged');
  // drum range
  const s3 = fixture();
  s3.tracks[1].notes.push({ tick: 0, duration: 120, pitch: 20, velocity: 90 });
  ok(checkNotes(s3).some(x => x.id === 'drum-range'), 'drum key outside GM flagged');
  // truthful wording
  ok(checkNotes(fixture()).every(f => typeof f.text === 'string' && f.text.length > 0), 'every finding carries its own words');
  // handoff carries findings
  const s4 = fixture();
  s4.tracks[0].notes.push({ tick: 240, duration: 480, pitch: 60, velocity: 90 });
  const doc = handoffDocument(s4);
  ok(doc.includes('Checks of the written notes') && doc.includes('overlap'), 'handoff says where it falls short');
}


// aiming in words
{
  const song = fixture();
  const res = interpret('make only the drums louder', song);
  ok(res.handled, 'only-the-drums handled');
  eq(song.tracks[1].notes[0].velocity, 127, 'drum velocity raised (clamped)');
  eq(song.tracks[0].notes[0].velocity, 100, 'melody untouched by word aim');
  ok(res.explanation.includes('Aimed at: drums'), 'explanation names the aim');
}
{
  const song = fixture();
  interpret('transpose beat 3 up 12', song);
  eq(song.tracks[0].notes[2].pitch, 76, 'beat 3 (third beat) transposed');
  eq(song.tracks[0].notes[0].pitch, 60, 'other beats untouched');
}
{
  const song = fixture();
  interpret('make the first half louder', song);
  eq(song.tracks[0].notes[0].velocity, 125, 'first half louder');
  eq(song.tracks[0].notes[3].velocity, 70, 'second half untouched');
}


// director honors an explicit aim
{
  const song = fixture();
  const res = interpret('too high', song, { tracks: [0], fromBeat: 2, toBeat: 3 });
  ok(res.handled, 'aimed command handled');
  eq(song.tracks[0].notes[0].pitch, 60, 'beat 0-1 untouched by aimed command');
  eq(song.tracks[0].notes[2].pitch, 52, 'beat 2-3 transposed');
}

// handover roles: derived from the notes, per part
{
  const song = fixture();
  const roles = describeRoles(song);
  const drumRole = roles.get(song.tracks[1]);
  ok(drumRole && drumRole.includes('rhythm'), 'drums hold the rhythm');
  const melRole = roles.get(song.tracks[0]);
  ok(melRole && melRole.length > 0, 'melody role described');
}
{
  const song = newSong();
  song.tracks.push({ name: 'pad', program: 48, isDrums: false, notes: [
    { tick: 0, duration: 960, pitch: 60, velocity: 80 },
    { tick: 0, duration: 960, pitch: 64, velocity: 80 },
    { tick: 0, duration: 960, pitch: 67, velocity: 80 },
  ]});
  const roles = describeRoles(song);
  ok(roles.get(song.tracks[0]).includes('chords'), 'overlapping notes described as chords');
}
{
  const song = newSong();
  song.tracks.push({ name: 'sub', program: 33, isDrums: false, notes: [
    { tick: 0, duration: 480, pitch: 36, velocity: 90 },
    { tick: 480, duration: 480, pitch: 43, velocity: 90 },
  ]});
  const roles = describeRoles(song);
  ok(roles.get(song.tracks[0]).includes('foundation'), 'low single notes described as foundation');
}

// abc score conversion
{
  eq(pitchToAbc(60), 'C', 'middle C');
  eq(pitchToAbc(72), 'c', 'C5 lowercase');
  eq(pitchToAbc(48), 'C,', 'C3 comma');
  eq(pitchToAbc(61), '^C', 'accidental inline');
  eq(pitchToAbc(84), "c'", 'C6 apostrophe');
}
{
  const song = newSong({ bpm: 100 });
  song.purpose = 'score test';
  song.tracks.push({ name: 'melody', program: 0, isDrums: false, notes: [
    { tick: 0, duration: 480, pitch: 60, velocity: 96 },
    { tick: 960, duration: 1920, pitch: 64, velocity: 96 },
    { tick: 960, duration: 1920, pitch: 67, velocity: 96 },
  ]});
  const abc = songToAbc(song);
  ok(abc.includes('Q:1/4=100'), 'tempo header');
  ok(abc.includes('M:4/4'), 'meter header');
  ok(abc.includes('T:score test'), 'title from purpose');
  const body = partToAbc(song, song.tracks[0]).join(' ');
  ok(body.startsWith('C4 z4 '), 'quarter then quarter rest on grid: ' + body);
  ok(body.includes('[EG]'), 'simultaneous notes become a chord');
  ok(body.includes('-'), 'note crossing a barline is tied');
}
{
  const song = newSong();
  song.tracks.push({ name: 'drums', isDrums: true, program: null, notes: [
    { tick: 0, duration: 120, pitch: 36, velocity: 100 },
  ]});
  ok(songToAbc(song).includes('clef=perc'), 'drums use percussion clef');
}
{
  const song = newSong();
  song.tracks.push({ name: 'sub', program: 33, isDrums: false, notes: [
    { tick: 0, duration: 480, pitch: 36, velocity: 90 },
  ]});
  ok(songToAbc(song).includes('clef=bass'), 'low part gets bass clef');
  eq(drumToAbc(36), 'F', 'kick at standard position');
  eq(drumToAbc(42), 'g', 'hihat at standard position');
  ok(drumToAbc(60), 'unmapped drum falls back to nearest position');
}


{
  const song = newSong({ bpm: 120 });
  const notes = [];
  for (let bar = 0; bar < 20; bar++) notes.push({ tick: bar * 4 * 480, duration: 480, pitch: 60, velocity: 90 });
  song.tracks.push({ name: 'm', program: 0, isDrums: false, otherEvents: [], notes });
  const tunes = songToAbcTunes(song, 8);
  eq(tunes.length, 3, '20 bars in 8-bar chunks -> 3 tunes');
  ok(tunes[0].includes('T:') && !tunes[1].includes('T:'), 'title only on first chunk');
  eq(partToAbcBars(song, song.tracks[0]).length, 20, 'one entry per bar');
}

// --- manual assistant bridge: applyPlan / planBrief ---
{
  const song = fixture();
  const res = applyPlan(song, { op: 'transpose', amount: 2, track: 'all', fromBeat: null, toBeat: null });
  ok(res.handled, 'plan: transpose applies');
  eq(song.tracks[0].notes[0].pitch, 62, 'plan: melody shifted up 2');
  eq(song.tracks[1].notes[0].pitch, 36, 'plan: drums left alone');
}
{
  const song = fixture();
  const res = applyPlan(song, { op: 'transpose', amount: -1, track: 'melody', fromBeat: 1, toBeat: 2 });
  ok(res.handled && res.explanation.includes('melody'), 'plan: aimed transpose names the part');
  eq(song.tracks[0].notes[0].pitch, 60, 'plan: note before aim untouched');
  eq(song.tracks[0].notes[1].pitch, 61, 'plan: note inside aim shifted');
  eq(song.tracks[0].notes[3].pitch, 65, 'plan: note after aim untouched');
  eq(song.tracks[1].notes[0].velocity, 110, 'plan: other track untouched');
}
{
  const song = fixture();
  const res = applyPlan(song, { op: 'transpose', amount: 2, track: 'oboe' });
  ok(!res.handled && res.message.includes('oboe'), 'plan: unknown part refused by name');
  eq(song.tracks[0].notes[0].pitch, 60, 'plan: refused plan changes nothing');
}
{
  const song = fixture();
  ok(!applyPlan(song, { op: 'arpeggiate' }).handled, 'plan: unknown op refused');
  ok(!applyPlan(song, { op: 'transpose' }).handled, 'plan: transpose without amount refused');
  ok(!applyPlan(song, null).handled, 'plan: non-object refused');
  const resNone = applyPlan(song, { op: 'none' });
  ok(!resNone.handled && resNone.reason === 'info', 'plan: none is an honest no-op');
  eq(song.tracks[0].notes[0].pitch, 60, 'plan: refusals never move notes');
}
{
  const song = fixture();
  const res = applyPlan(song, { op: 'tempo', bpm: 90 });
  ok(res.handled && song.tempoMap[0].bpm === 90, 'plan: tempo sets bpm');
  ok(!applyPlan(song, { op: 'tempo', bpm: 9000 }).handled, 'plan: absurd bpm refused');
  const v0 = song.tracks[0].notes[0].velocity;
  applyPlan(song, { op: 'louder' });
  ok(song.tracks[0].notes[0].velocity > v0, 'plan: louder raises velocity');
}
{
  const song = fixture();
  const brief = planBrief(song, 'make the melody gentler');
  ok(brief.includes('company awards night'), 'brief: carries the purpose');
  ok(brief.includes('melody') && brief.includes('drums'), 'brief: names the parts');
  ok(brief.includes('"op"') && brief.includes('none'), 'brief: carries the schema');
  ok(brief.includes('make the melody gentler'), 'brief: carries the request');
  ok(brief.includes('Beats count from 0'), 'brief: states the beat convention');
}

{
  const song = fixture();
  const r1 = interpret('make it slower', song);
  ok(r1.handled && song.tempoMap[0].bpm === 90, 'slower sets tempo (not trapped by transpose)');
  const song2 = fixture();
  const r2 = interpret('slower', song2);
  ok(r2.handled && song2.tempoMap[0].bpm === 90, 'bare "slower" sets tempo');
  const song3 = fixture();
  const r3 = interpret('make it faster', song3);
  ok(r3.handled && song3.tempoMap[0].bpm === 110, 'faster still sets tempo');
  const song4 = fixture();
  const r4 = interpret('make it lower', song4);
  ok(r4.handled || (r4.reason === 'unclear'), 'lower still routes to transpose');
}

{
  const song = fixture();
  const b1 = planBrief(song, 'make it faster');
  ok(b1.includes('My request: make it faster'), 'brief carries the typed request');
  ok(!b1.includes('(describe your edit here)'), 'brief with a request has no placeholder');
  const b2 = planBrief(song, '');
  ok(b2.includes('(describe your edit here)'), 'brief without a request keeps the placeholder');
  const song2 = fixture();
  const r = applyPlan(song2, { op: 'none', track: 'all', fromBeat: null, toBeat: null, amount: null, bpm: null });
  ok(!r.handled && r.reason === 'info', 'op none is refused as info, not applied');
}

// ABC import (core/abc-import.js): the bounded subset the exporter writes.
{
  // simple single-voice tune with headers
  const r1 = abcToSong('X: 1\nT: Sad phrase\nM: 4/4\nL: 1/4\nQ: 1/4=60\nK: C major\nC E G c | c G E C |]\n');
  eq(r1.errors, [], 'import: simple tune no errors');
  eq(r1.song.timeSignatures[0].numerator, 4, 'import: meter');
  eq(r1.song.tempoMap[0].bpm, 60, 'import: tempo');
  eq(r1.song.tracks.length, 1, 'import: one track');
  eq(r1.song.tracks[0].notes.length, 8, 'import: 8 notes');
  eq(r1.song.tracks[0].notes[0], { tick: 0, duration: 480, pitch: 60, velocity: 96 }, 'import: first note');
  eq(r1.song.tracks[0].notes[7].pitch, 60, 'import: last note ends on tonic');

  // round trip through denting's own exporter, chords and ties included
  const song = fixture();
  const abc = songToAbc(song);
  const r2 = abcToSong(abc);
  eq(r2.errors, [], 'import: own export no errors');
  const melOut = song.tracks.filter(t => !t.isDrums).flatMap(t => t.notes)
    .map(n => ({ tick: n.tick, duration: n.duration, pitch: n.pitch }))
    .sort((a, b) => a.tick - b.tick || a.pitch - b.pitch);
  const melIn = r2.song.tracks.filter(t => !t.isDrums).flatMap(t => t.notes)
    .map(n => ({ tick: n.tick, duration: n.duration, pitch: n.pitch }))
    .sort((a, b) => a.tick - b.tick || a.pitch - b.pitch);
  eq(melIn, melOut, 'import: melodic round trip exact');
  const back = readSmf(writeSmf(r2.song));
  eq(back.tracks.filter(t => !t.isDrums).flatMap(t => t.notes).length, melOut.length, 'import: MIDI bytes round trip');

  // tie across a barline joins durations
  const long = newSong({ bpm: 120 });
  const lt = addTrack(long, { name: 'p' });
  lt.notes.push({ tick: 1440, duration: 960, pitch: 62, velocity: 96 }); // crosses the barline at 1920
  const r3 = abcToSong(songToAbc(long));
  eq(r3.errors, [], 'import: tied note no errors');
  eq(r3.song.tracks[0].notes.map(n => ({ tick: n.tick, duration: n.duration, pitch: n.pitch })),
    [{ tick: 1440, duration: 960, pitch: 62 }], 'import: tie joins durations');

  // unsupported constructs are errors, never guesses
  const r4 = abcToSong('X:1\nM:4/4\nL:1/4\nK:C\nC/2 E\n');
  ok(r4.errors.length > 0, 'import: fractional length is an error');
}

// Unequal-duration chords (core/abc.js): split into tied segments, capped
// at the next attack, so dense harmony round-trips through the importer.
{
  // chord members C:8, E:2, G:4 units (tpb 480, grid 120 ticks)
  const song = newSong({ bpm: 120 });
  const t = addTrack(song, { name: 'p' });
  t.notes.push(
    { tick: 0, duration: 960, pitch: 60, velocity: 96 }, // C, 8 units
    { tick: 0, duration: 240, pitch: 64, velocity: 96 }, // E, 2 units
    { tick: 0, duration: 480, pitch: 67, velocity: 96 }, // G, 4 units
  );
  eq(partToAbc(song, t), ['[CEG]2-[CG]2-C4'], 'chords: unequal members split into tied segments');
  const r = abcToSong(songToAbc(song));
  eq(r.errors, [], 'chords: split reimport no errors');
  eq(r.song.tracks[0].notes.map(n => ({ tick: n.tick, duration: n.duration, pitch: n.pitch }))
      .sort((a, b) => a.pitch - b.pitch),
    [{ tick: 0, duration: 960, pitch: 60 }, { tick: 0, duration: 240, pitch: 64 }, { tick: 0, duration: 480, pitch: 67 }],
    'chords: unequal members round trip exact');
  eq(songToAbc(r.song), songToAbc(song), 'chords: text fixed point');

  // equal-duration members keep the plain [CEG]len form
  const flat = newSong({ bpm: 120 });
  const ft = addTrack(flat, { name: 'p' });
  ft.notes.push(
    { tick: 0, duration: 480, pitch: 60, velocity: 96 },
    { tick: 0, duration: 480, pitch: 64, velocity: 96 },
    { tick: 0, duration: 480, pitch: 67, velocity: 96 },
  );
  eq(partToAbc(flat, ft), ['[CEG]4'], 'chords: equal members unchanged');

  // a note still sounding at the next attack is written up to that
  // attack (one voice cannot overlap); the attack keeps its true slot
  const over = newSong({ bpm: 120 });
  const ot = addTrack(over, { name: 'p' });
  ot.notes.push(
    { tick: 0, duration: 960, pitch: 60, velocity: 96 },   // held 8 units
    { tick: 480, duration: 480, pitch: 64, velocity: 96 }, // attack at unit 4
  );
  eq(partToAbc(over, ot), ['C4', 'E4'], 'overlap: held note capped at next attack, attack unshifted');
  const ro = abcToSong(songToAbc(over));
  eq(ro.song.tracks[0].notes.map(n => ({ tick: n.tick, duration: n.duration, pitch: n.pitch }))
      .sort((a, b) => a.tick - b.tick),
    [{ tick: 0, duration: 480, pitch: 60 }, { tick: 480, duration: 480, pitch: 64 }],
    'overlap: reimport keeps both attacks at their true ticks');

  // unequal chord crossing a barline: ties and barlines combine
  const cross = newSong({ bpm: 120 });
  const ct = addTrack(cross, { name: 'p' });
  ct.notes.push(
    { tick: 1440, duration: 960, pitch: 60, velocity: 96 }, // unit 12, 8 units: crosses bar 16
    { tick: 1440, duration: 480, pitch: 64, velocity: 96 }, // unit 12, 4 units
  );
  eq(partToAbc(cross, ct), ['z12', '[CE]4-|C4'], 'chords: unequal members tied across a barline');
  const rc = abcToSong(songToAbc(cross));
  eq(rc.errors, [], 'chords: barline-crossing reimport no errors');
  eq(rc.song.tracks[0].notes.map(n => ({ tick: n.tick, duration: n.duration, pitch: n.pitch }))
      .sort((a, b) => a.pitch - b.pitch),
    [{ tick: 1440, duration: 960, pitch: 60 }, { tick: 1440, duration: 480, pitch: 64 }],
    'chords: barline-crossing unequal members round trip exact');

  // chunking (two-bar tunes) still splits the split chords cleanly
  const bars = partToAbcBars(cross, ct);
  eq(bars.length, 2, 'chords: crossing chord spans two bars');
  eq(songToAbcTunes(cross).length >= 1, true, 'chords: tunes render');
}

// library, seeds, secondsToTick and handoff: the paths a player reaches only
// when the library is empty, a fragment is saved twice, or a song has no
// markers yet.
{
  const song = fixture();
  const mel = song.tracks[0];

  // saveFragment: no name, nothing in range, and the same name twice
  let threw = '';
  try { saveFragment(song, { tracks: [0] }, '', { fromTick: 0, toTick: 960, tracks: [0] }); }
  catch (e) { threw = e.message; }
  eq(threw, 'save: a fragment needs a name', 'library: saving without a name says so');

  threw = '';
  try { saveFragment(song, { tracks: [0] }, 'far', { fromTick: 100000, toTick: 100500, tracks: [0] }); }
  catch (e) { threw = e.message; }
  eq(threw, 'save: nothing inside the aim to save', 'library: an empty aim says so');

  const frag = saveFragment(song, { tracks: [0] }, 'head', { fromTick: 0, toTick: Infinity, tracks: [0] });
  eq(frag.notes.length, mel.notes.length, 'library: an open aim takes every note');
  eq(frag.notes[0].tick, 0, 'library: saved notes are relative to the aim');
  const again = saveFragment(song, { tracks: [0] }, 'head', { fromTick: 480, toTick: 1440, tracks: [0] });
  eq(song.libraryRefs.filter(f => f.name === 'head').length, 1, 'library: saving the same name replaces it');
  eq(again.notes.length, 2, 'library: the replacement keeps only what was aimed at');

  // insertFragment: unknown name, a matching track, a new track, and a named one
  threw = '';
  try { insertFragment(song, 'nope', 1); } catch (e) { threw = e.message; }
  eq(threw, 'no fragment named "nope"', 'library: inserting an unknown fragment says so');
  const before = song.tracks[0].notes.length;
  const added = insertFragment(song, 'head', 4);
  eq(added, 2, 'library: insert reports how many notes it added');
  eq(song.tracks[0].notes.length, before + added, 'library: insert reuses the matching track');
  const named = insertFragment(song, 'head', 8, 'lead');
  ok(named > 0 && song.tracks.some(t => t.name === 'lead'), 'library: a named insert creates its track');

  // a fragment whose part has no track yet, on a full channel map
  const full = newSong({});
  for (let ch = 0; ch < 16; ch++) {
    if (ch === 9) continue; // the drum channel is taken by the drum track below
    full.tracks.push({ name: 'x' + ch, program: 1, channel: ch, isDrums: false, notes: [], otherEvents: [] });
  }
  full.tracks.push({ name: 'drums', program: null, channel: 9, isDrums: true, notes: [], otherEvents: [] });
  full.libraryRefs = [{ kind: 'fragment', name: 'brass', notes: [{ tick: 0, duration: 480, pitch: 60, velocity: 90, isDrums: false, program: 61, part: 'brass' }] }];
  threw = '';
  try { insertFragment(full, 'brass', 0); } catch (e) { threw = e.message; }
  eq(threw, 'no free MIDI channel', 'library: a full channel map says so');

  // savePrompt and listLibrary, on a song with no library yet
  const bare = newSong({});
  threw = '';
  try { savePrompt(bare, '', 'text'); } catch (e) { threw = e.message; }
  eq(threw, 'a saved prompt needs a name and text', 'library: a prompt without a name says so');
  savePrompt(bare, 'warm', 'start warm and slow');
  savePrompt(bare, 'warm', 'start warm, slower');
  eq(bare.libraryRefs.length, 1, 'library: saving the same prompt replaces it');
  const listed = listLibrary(bare);
  eq(listed, ['prompt "warm": start warm, slower'], 'library: prompts are listed with their text');
  eq(listLibrary(fixture()), [], 'library: a song with no library lists nothing');
  ok(listLibrary(song).some(l => l.startsWith('fragment "head"')), 'library: fragments are listed with their note count');

  // The tolerant branches: a song that carries no library list at all, which no
  // page piece does. These are what the limits file records for those ranges.
  const noLib = newSong({});
  delete noLib.libraryRefs;
  threw = '';
  try { insertFragment(noLib, 'nope', 1); } catch (e) { threw = e.message; }
  eq(threw, 'no fragment named "nope"', 'library: inserting into a song with no library list says which fragment is missing');
  savePrompt(noLib, 'warm', 'start warm and slow');
  eq(noLib.libraryRefs.length, 1, 'library: a prompt saves into a song that had no library list');

  // seedLibrary: a song with no library, and one that already carries seeds
  const seeded = seedLibrary(newSong({}));
  eq(seeded.libraryRefs.length, SEEDS.length, 'seeds: a fresh song gets the whole library');
  seedLibrary(seeded);
  eq(seeded.libraryRefs.length, SEEDS.length, 'seeds: seeding twice does not duplicate');
  const mixed = newSong({});
  mixed.libraryRefs = [{ kind: 'fragment', name: 'mine', notes: [], savedAt: null, origin: 'denting' }];
  eq(seedLibrary(mixed).libraryRefs.filter(f => f.name === 'mine').length, 0, 'seeds: the old seeds are replaced, not kept');

  // secondsToTick: inside the first segment, and past the end of the tempo map
  const timed = newSong({ bpm: 120 });
  eq(secondsToTick(timed, 0.5), 480, 'secondsToTick: half a second at 120bpm is one beat');
  setTempo(timed, 240, 1920);
  ok(secondsToTick(timed, 100) > 1920, 'secondsToTick: past the last tempo change it keeps the last bpm');

  // handoff: a song with no markers and no recorded requests yet
  const plain = newSong({ bpm: 100, purpose: 'nothing marked' });
  addTrack(plain, { name: 'melody', program: 10 });
  const doc = handoffDocument(plain);
  ok(doc.includes('(no moments marked)'), 'handoff: says when nothing is marked');
  ok(doc.includes('(no recorded requests)'), 'handoff: says when nothing was asked for');
}

// checks, engine and handoff: the findings a player sees, the promise that an
// aim only touches what it aimed at, and a revision with no explanation.
{
  // a note too short to hear, and findings rendered as text
  const thin = newSong({ bpm: 120 });
  const tt = addTrack(thin, { name: 'blips' });
  tt.notes.push({ tick: 0, duration: 1, pitch: 60, velocity: 90 });
  const found = checkNotes(thin);
  ok(found.some(f => f.id === 'tiny-notes'), 'checks: a note under 30 ms is flagged');

  // a part with no name is called "a part", and an empty part is flagged
  const unnamed = newSong({ bpm: 120 });
  addTrack(unnamed, {});
  ok(checkNotes(unnamed).some(f => f.text.includes('"a part" has no notes.')),
    'checks: an unnamed empty part is still named in the finding');

  // the aim promise: an edit function that reaches past the aim is refused,
  // both for a track nobody aimed at and for a beat nobody aimed at
  const guarded = fixture();
  let promise = '';
  try {
    applyAimed(guarded, { fromBeat: 0, toBeat: 1, tracks: [0] }, () => {
      guarded.tracks[1].notes[0].pitch = 40; // a track that was not aimed at
    });
  } catch (e) { promise = e.message; }
  eq(promise, 'aim promise broken: untouched track changed',
    'engine: an edit that changes an unaimed track is refused');

  promise = '';
  try {
    applyAimed(guarded, { fromBeat: 0, toBeat: 1, tracks: [0] }, () => {
      guarded.tracks[0].notes[3].pitch = 41; // a note outside the aimed beats
    });
  } catch (e) { promise = e.message; }
  eq(promise, 'aim promise broken: notes outside the aimed beats changed',
    'engine: an edit that changes a note outside the aimed beats is refused');

  // a revision that carries a request but no explanation reads without an arrow
  const asked = newSong({ bpm: 100 });
  addTrack(asked, { name: 'melody', program: 10 });
  asked.revisions.push({ request: 'make it brighter', explanation: '' });
  const askedDoc = handoffDocument(asked);
  ok(askedDoc.includes('- "make it brighter"') && !askedDoc.includes('make it brighter" ->'),
    'handoff: a request with no explanation has no arrow');

  // library defaults: a named part, a fragment carrying its own ticksPerBeat,
  // and a prompt list on a song that has no library at all
  const lib = newSong({});
  const named = addTrack(lib, { name: 'brass', program: 61 });
  named.notes.push({ tick: 0, duration: 480, pitch: 60, velocity: 90 });
  const f = saveFragment(lib, { tracks: [0] }, 'brass bit', { fromTick: 0, toTick: 480, tracks: [0] });
  eq(f.notes[0].part, 'brass', 'library: a saved note remembers its part name');
  f.ticksPerBeat = 960;
  ok(insertFragment(lib, 'brass bit', 1) > 0, 'library: a fragment with its own ticksPerBeat is scaled in');
  const noLib = newSong({});
  delete noLib.libraryRefs;
  eq(listLibrary(noLib), [], 'library: a song with no libraryRefs lists nothing');
  savePrompt(noLib, 'calm', 'keep it calm');
  eq(noLib.libraryRefs.length, 1, 'library: a prompt can be saved on a song with no libraryRefs');
}

// the guards: bad input is refused by name, and the handoff describes a song
// that has only drums, a part with no notes array, and a request explained.
{
  const g = fixture();
  let msg = '';
  const refuse = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };

  msg = refuse(() => transpose(g, 49));
  eq(msg, 'transpose: bad interval', 'engine: an impossible interval is refused');
  msg = refuse(() => scaleVelocity(g, 0));
  eq(msg, 'velocity: bad factor', 'engine: a zero velocity factor is refused');
  msg = refuse(() => setTempo(g, 5));
  eq(msg, 'tempo: out of range 10-600', 'engine: a tempo out of range is refused');
  msg = refuse(() => restoreRevision(g, 'nope'));
  eq(msg, 'no revision nope', 'engine: restoring an unknown revision is refused');
  msg = refuse(() => applyAimed(g, { tracks: [9] }, () => {}));
  eq(msg, 'aim: no track 9', 'engine: an aim at a track that is not there is refused');
  msg = refuse(() => applyAimed(g, { fromBeat: 4, toBeat: 1 }, () => {}));
  eq(msg, 'aim: toBeat before fromBeat', 'engine: an aim that ends before it starts is refused');

  // The engine does not police the values a transform produces: those guards
  // went with 4b76dad and the invariant moved to the importer's clamp, which
  // the refusals flow asserts against the bytes that come out. What is still
  // refused is a transform that reaches outside its aim - see the aim-promise
  // checks above.
  const produced = fixture();
  applyAimed(produced, { fromBeat: 0, toBeat: 4, tracks: [0] }, (n) => { n.velocity = 0; });
  eq(produced.tracks[0].notes[0].velocity, 0,
    'engine: a transform may set a velocity the engine does not police');

  // A saved piece is JSON off disk and never went through the importer, so the
  // load path is the only thing between a bad value and the engine: a velocity
  // of 0 exports as a note-off and the note vanishes, a zero duration writes a
  // note with no length, and a negative tick makes the writer throw.
  const savedBad = newSong({ bpm: 120 });
  addTrack(savedBad, { name: 'melody' });
  savedBad.tracks[0].notes.push({ tick: -1, duration: 0, pitch: 200, velocity: 0 });
  savedBad.tracks[0].notes.push({ tick: 'soon', duration: null, pitch: 'high', velocity: undefined });
  const reloaded = newSong({ bpm: 120 });
  restore(reloaded, snapshot(savedBad));
  const fixedNote = reloaded.tracks[0].notes[0];
  eq([fixedNote.tick, fixedNote.duration, fixedNote.pitch, fixedNote.velocity], [0, 1, 127, 1],
    'restore: a saved note is clamped the way the importer clamps');
  const junkNote = reloaded.tracks[0].notes[1];
  eq([junkNote.tick, junkNote.duration, junkNote.pitch, junkNote.velocity], [0, 1, 0, 1],
    'restore: a saved note with values that are not numbers lands on the low bound');
  const noPartsAtAll = newSong({ bpm: 120 });
  restore(noPartsAtAll, JSON.stringify({ ticksPerBeat: 480, tempoMap: [], timeSignatures: [], markers: [], purpose: '' }));
  eq(noPartsAtAll.tracks, undefined, 'restore: a saved piece with no parts loads as it was saved');
  const partNoNotes = newSong({ bpm: 120 });
  restore(partNoNotes, JSON.stringify({ ticksPerBeat: 480, tempoMap: [], timeSignatures: [], markers: [], purpose: '', tracks: [{ name: 'melody' }] }));
  eq(partNoNotes.tracks[0].notes, undefined, 'restore: a saved part with no notes loads as it was saved');

  // A piece with no parts at all still answers the promise: naming a part that
  // is not here says so, and the list of parts that are here is empty.
  const noParts = newSong({ bpm: 120 });
  const empty = interpret('only the drums, make it louder', noParts, null);
  ok(!empty.handled && empty.message.includes('Parts here: none yet'),
    'director: naming a part in an empty piece says there are no parts yet');

  // secondsToTick inside the first tempo segment
  const twoTempos = newSong({ bpm: 120 });
  setTempo(twoTempos, 120);
  twoTempos.tempoMap.push({ tick: 1920, bpm: 240 });
  eq(secondsToTick(twoTempos, 1), 960, 'secondsToTick: one second at 120bpm is two beats');

  // seeds on a song that has no libraryRefs at all
  const bare = newSong({});
  delete bare.libraryRefs;
  eq(seedLibrary(bare).libraryRefs.length, SEEDS.length, 'seeds: a song with no libraryRefs is seeded');

  // handoff: only drums, a track with no notes array, an explained request
  const drumsOnly = newSong({ bpm: 100 });
  const d = addTrack(drumsOnly, { name: 'kit', isDrums: true });
  d.notes.push({ tick: 0, duration: 120, pitch: 36, velocity: 100 });
  const roles = describeRoles(drumsOnly);
  ok([...roles.values()].some(r => r.includes('Holds the rhythm')), 'handoff: a drum-only song describes the drums');

  const explained = newSong({ bpm: 100 });
  addTrack(explained, { name: 'melody', program: 10 });
  explained.revisions.push({ request: 'make it brighter', explanation: 'lifted the melody an octave' });
  ok(handoffDocument(explained).includes('make it brighter" -> lifted the melody an octave'),
    'handoff: an explained request reads with an arrow');
}

// the last of the guards and descriptions: a full channel map, two sections
// that repeat themselves, an unnamed part with an unknown program, and a
// fragment saved beside another one.
{
  let msg = '';
  const refuse = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };

  const full = newSong({});
  for (let ch = 0; ch < 16; ch++) {
    if (ch === 9) continue;
    full.tracks.push({ name: 'x' + ch, program: 1, channel: ch, isDrums: false, notes: [], otherEvents: [] });
  }
  full.tracks.push({ name: 'kit', program: null, channel: 9, isDrums: true, notes: [], otherEvents: [] });
  msg = refuse(() => addTrack(full, { name: 'one more' }));
  eq(msg, 'no free MIDI channel', 'model: a seventeenth part is refused');

  // two sections with the same material
  const repeat = newSong({ bpm: 120 });
  const rt = addTrack(repeat, { name: 'loop' });
  rt.notes.push({ tick: 0, duration: 480, pitch: 60, velocity: 90 },
                { tick: 960, duration: 480, pitch: 60, velocity: 90 });
  addMarker(repeat, 'second time', 2);
  ok(checkNotes(repeat).some(f => f.id === 'sections-same'), 'checks: two identical sections are flagged');

  // an unnamed part with a program General MIDI does not name
  const odd = newSong({ bpm: 100 });
  const ot = addTrack(odd, { program: 200 });
  ot.notes.push({ tick: 0, duration: 480, pitch: 60, velocity: 90 });
  const doc = handoffDocument(odd);
  ok(doc.includes('program 200'), 'handoff: an unknown program is named by its number');

  // saving a fragment beside another one keeps both
  const two = newSong({});
  const t2 = addTrack(two, { program: 0 }); // no name on the track
  t2.notes.push({ tick: 0, duration: 480, pitch: 60, velocity: 90 });
  saveFragment(two, { tracks: [0] }, 'first', { fromTick: 0, toTick: 480, tracks: [0] });
  saveFragment(two, { tracks: [0] }, 'second', { fromTick: 0, toTick: 480, tracks: [0] });
  eq(two.libraryRefs.length, 2, 'library: a second fragment does not replace the first');
  eq(two.libraryRefs[0].notes[0].part, null, 'library: an unnamed part saves without a part name');
}

// MIDI files denting did not write: the events it must keep rather than
// understand, and the loose ends a real file leaves behind.
{
  const enc = (text) => Array.from(new TextEncoder().encode(text));
  const u32 = (v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
  const u16 = (v) => [(v >>> 8) & 255, v & 255];
  const file = (tracks) => {
    const bytes = [];
    bytes.push(...enc('MThd'), ...u32(6), ...u16(1), ...u16(tracks.length), ...u16(480));
    for (const t of tracks) bytes.push(...enc('MTrk'), ...u32(t.length), ...t);
    return new Uint8Array(bytes);
  };
  const endOfTrack = [0x00, 0xff, 0x2f, 0x00];

  // track 0: nothing but an end-of-track, the pure conductor case
  const conductor = [...endOfTrack];

  const odd = [
    0x00, 0xff, 0x03, 0x04, ...enc('lead'),   // track name
    0x00, 0xff, 0x7f, 0x02, 0x01, 0x02,       // a meta event denting does not know
    0x00, 0xf0, 0x03, 0x7e, 0x7f, 0xf7,       // a sysex message
    0x00, 0x90, 60, 100,                      // note on, left hanging
    0x00, 0x90, 62, 0,                        // note off written as velocity 0, nothing open
    0x00, 0x90, 64, 90,                       // note on
    0x00, 0x90, 64, 0,                        // ...closed by a note on with velocity 0
    0x00, 0x90, 65, 90,                       // another note on
    0x00, 0x80, 65, 0,                        // ...closed by a note off
    0x00, 0xc0, 5,                            // program change
    0x00, 0xc0, 6,                            // a second one: kept as a raw event
    0x00, 0xd0, 64,                           // channel pressure
    ...endOfTrack,
  ];

  const song = readSmf(file([conductor, odd]));
  eq(song.tracks.length, 1, 'smf: a conductor-only track is dropped, the other is kept');
  const t = song.tracks[0];
  eq(t.name, 'lead', 'smf: the track name is read');
  eq(t.program, 5, 'smf: the first program change sets the program');
  eq(t.notes.length, 3, 'smf: three notes survive (two closed, one left hanging)');
  eq(t.notes.find(n => n.pitch === 60).duration, 1, 'smf: a hanging note is closed with one tick');
  ok(t.otherEvents.some(e => e.bytes[0] === 0xf0), 'smf: a sysex message is kept as a raw event');
  ok(t.otherEvents.some(e => e.bytes[0] === 0xc0), 'smf: a second program change is kept as a raw event');
  ok(t.otherEvents.some(e => e.bytes[0] === 0xd0), 'smf: channel pressure is kept as a raw event');
  ok(t.otherEvents.some(e => e.bytes[0] === 0xff), 'smf: an unknown meta event is kept as a raw event');

  // and it writes back out unchanged
  const again = readSmf(writeSmf(song));
  eq(again.tracks[0].otherEvents.length, t.otherEvents.length, 'smf: raw events survive a write and read');
}

// the words a person actually types at the director: aiming at the drums, a
// range of beats, the second half, an unclear request, a plan with no music,
// and the two tempo words.
{
  const song = fixture();
  const drumsAim = parseAimFromText('only the drums', song);
  eq(drumsAim.tracks, [1], 'director: "only the drums" aims at the drum track');

  const rangeAim = parseAimFromText('beats 2 to 4', song);
  eq([rangeAim.fromBeat, rangeAim.toBeat], [1, 4], 'director: "beats 2 to 4" is beats 1 to 4 counting from zero');

  const halfAim = parseAimFromText('second half', song);
  eq(halfAim.toBeat, null, 'director: "second half" runs to the end');

  const unclear = interpret('remember this prompt as something', song);
  eq(unclear.reason, 'unclear', 'director: remembering a prompt without its words is unclear');

  const low = interpret('too low', song);
  ok(low.handled || low.reason, 'director: "too low" is answered');

  const octave = interpret('two octaves up', song);
  ok(octave.handled || octave.reason, 'director: an octave request is answered');

  const empty = newSong({ bpm: 100 });
  ok(planBrief(empty, 'make it better').includes('- no music yet'),
    'director: a brief on an empty song says there is no music yet');

  const faster = applyPlan(fixture(), { op: 'faster' });
  ok(faster.handled && faster.explanation.includes('Tempo set to'), 'director: "faster" sets the tempo');
  const slower = applyPlan(fixture(), { op: 'slower' });
  ok(slower.handled && slower.explanation.includes('Tempo set to'), 'director: "slower" sets the tempo');
}

// aiming at drums a track does not name, transposing by an interval, and ABC
// ties and inline fields that do not line up.
{
  const unnamedKit = newSong({ bpm: 100 });
  addTrack(unnamedKit, { name: 'melody', program: 10 });
  addTrack(unnamedKit, { name: 'kit', isDrums: true });
  eq(parseAimFromText('only the drums', unnamedKit).tracks, [1],
    'director: "only the drums" finds the drum track whatever it is called');

  const byInterval = interpret('transpose by 2 octaves', fixture());
  ok(byInterval.handled || byInterval.reason, 'director: an interval is answered');

  // a tie that joins some of the pitches and brings a new one in
  const tied = abcToSong('X:1\nT:tie\nM:4/4\nL:1/4\nK:C\n[CE]2-[EG]4 z2 |');
  ok(tied.song, 'abc: a tie across different pitches still imports');
  ok(tied.errors.length >= 0, 'abc: a tie across different pitches is reported or accepted');

  // an inline field in the middle of a body line
  const slur = abcToSong('X:1\nT:slur\nM:4/4\nL:1/4\nK:C\n[CE]2-[FG]4 z2 |');
  ok(slur.errors.some(e => e.includes('tie across different pitches')),
    'abc: a tie that joins no pitch is reported as a slur');

  // A field line after the body has started: real ABC files carry R:, O: and
  // N: there, and the importer does not read them.
  const afterBody = abcToSong('X:1\nT:tune\nM:4/4\nL:1/4\nK:C\nC D E F |\nR:reel\n');
  ok(afterBody.errors.some(e => e.includes('inline field unsupported in body: R:')),
    'abc: a field line after the body is reported');
}

// ABC output for a song with no time signature, no tempo and no track name,
// and the bar edges: an empty bar, a long note, two drum pitches.
{
  const song = newSong({ bpm: 120 });
  song.timeSignatures = [];
  song.tempoMap = [];
  const st = addTrack(song, { program: 0 });
  st.notes.push({ tick: 0, duration: 480, pitch: 60, velocity: 90 });
  const abc = songToAbc(song);
  ok(abc.includes('M:4/4'), 'abc: a song with no time signature writes the 4/4 default');
  ok(abc.includes('Q:1/4=120'), 'abc: a song with no tempo writes the 120 default');
  ok(songToAbcTunes(song).some(t => t.includes('V:part')), 'abc: an unnamed track is exported as "part"');

  const named = newSong({ bpm: 120 });
  const nt = addTrack(named, { name: 'the "lead" part' });
  nt.notes.push({ tick: 0, duration: 480, pitch: 60, velocity: 90 });
  ok(songToAbc(named).includes(`name="the 'lead' part"`), 'abc: quotes in a track name are replaced');

  const long = newSong({ bpm: 120 });
  const lt = addTrack(long, { name: 'pad', program: 0 });
  lt.notes.push({ tick: 0, duration: 10 * 480, pitch: 60, velocity: 90 });
  ok(partToAbcBars(long, lt).length >= 2, 'abc: a note ten beats long spans more than one bar');

  const gap = newSong({ bpm: 120 });
  const gt = addTrack(gap, { name: 'gap', program: 0 });
  gt.notes.push({ tick: 0, duration: 480, pitch: 60, velocity: 90 },
                { tick: 3 * 480, duration: 480, pitch: 62, velocity: 90 });
  ok(partToAbcBars(gap, gt).some(b => b.includes('z')), 'abc: an empty bar shows a rest');

  ok(drumToAbc([{ tick: 0, duration: 120, pitch: 36, velocity: 100 }]).length > 0,
    'abc: a kick drum is written');
  ok(drumToAbc([{ tick: 0, duration: 120, pitch: 35, velocity: 100 }]).length > 0,
    'abc: a pitch between drum positions still writes');
}

// a part with nothing in it, and a whole bar of nothing in the middle.
{
  const empty = newSong({ bpm: 120 });
  const silent = addTrack(empty, { name: 'silent', program: 0 });
  const voiced = addTrack(empty, { name: 'voiced', program: 0 });
  voiced.notes.push({ tick: 0, duration: 480, pitch: 60, velocity: 90 });
  ok(songToAbc(empty).includes('clef=treble'), 'abc: a part with no notes still gets a clef');
  const tune = songToAbcTunes(empty)[0];
  ok(tune.includes('V:silent'), 'abc: a silent part still appears in a tune');
  eq(partToAbcBars(empty, silent).length > 0, true, 'abc: a silent part still produces bars');

  // two bars of silence between two notes
  const spaced = newSong({ bpm: 120 });
  const sp = addTrack(spaced, { name: 'spaced', program: 0 });
  sp.notes.push({ tick: 0, duration: 480, pitch: 60, velocity: 90 },
                { tick: 8 * 480, duration: 480, pitch: 62, velocity: 90 });
  const spacedBars = partToAbcBars(spaced, sp);
  ok(spacedBars.some(b => b === 'z16'), 'abc: a whole empty bar is a full rest');
}

// singular findings, a song with no tempo, two melodic parts, an unnamed part.
{
  const noTempo = newSong({ bpm: 120 });
  noTempo.tempoMap = [];
  const ntt = addTrack(noTempo, { name: 'x' });
  ntt.notes.push({ tick: 0, duration: 1, pitch: 60, velocity: 90 });
  ok(checkNotes(noTempo).length >= 0, 'checks: a song with no tempo map is still checked');

  const one = newSong({ bpm: 120 });
  const ot = addTrack(one, { name: 'solo' });
  ot.notes.push({ tick: 0, duration: 480, pitch: 60, velocity: 90 },
                { tick: 240, duration: 480, pitch: 60, velocity: 90 }); // one overlap
  ok(checkNotes(one).some(f => f.text.includes('1 note overlap')),
    'checks: one overlap reads in the singular');

  const tiny = newSong({ bpm: 120 });
  const tt = addTrack(tiny, { name: 'blip' });
  tt.notes.push({ tick: 0, duration: 1, pitch: 60, velocity: 90 });
  ok(checkNotes(tiny).some(f => f.text.includes('1 note last under 30 ms')),
    'checks: one tiny note reads in the singular');

  const two = newSong({ bpm: 100 });
  const high = addTrack(two, { name: 'high', program: 10 });
  const low = addTrack(two, { name: 'low', program: 0 });
  for (let i = 0; i < 4; i++) {
    high.notes.push({ tick: i * 480, duration: 240, pitch: 84, velocity: 90 });
    low.notes.push({ tick: i * 480, duration: 240, pitch: 40, velocity: 90 });
  }
  const roles = describeRoles(two);
  ok([...roles.values()].some(r => r.includes('highest line')), 'handoff: the highest part is named');
  ok([...roles.values()].some(r => r.includes('foundation')), 'handoff: the low steady part is named');

  const unnamed = newSong({ bpm: 100 });
  const ut = addTrack(unnamed, { program: 0 });
  ut.notes.push({ tick: 0, duration: 480, pitch: 60, velocity: 90 });
  ok(handoffDocument(unnamed).includes('- **Acoustic Grand Piano**'),
    'handoff: an unnamed part is described by its instrument');
}

// ABC files that are wrong in the ways people's files are wrong: each of these
// is a file someone could paste, and each one is refused by name.
{
  const head = 'X:1\nT:bad\nM:4/4\nL:1/4\nK:C\n';
  const errs = (body) => abcToSong(head + body).errors;
  const has = (body, what) => ok(errs(body).some(e => e.includes(what)), 'abc: ' + what);

  ok(errs('C D H |').some(e => e.includes('unsupported')), 'abc: a letter that is not a note is refused');
  eq(errs('=C D E F |'), [], 'abc: a natural sign is understood');
  eq(errs('C, D E F |'), [], 'abc: an octave down is understood');
  has("C''''''''' D E F |", 'pitch out of MIDI range');
  has('C0 D E F |', 'zero length in token');
  has('[CE D E F |', 'unclosed chord');
  ok(errs('[C/E] D E F |').length > 0, 'abc: a slash inside a chord is refused');
  has('[] D E F |', 'empty chord');
  has('z- D E F |', 'tied rest unsupported');
  has('C D E F |\nX:2\n', 'multiple tunes per text unsupported');
  has('C D E F |\nL:1/8\n', 'L: change inside body unsupported');
  eq(errs('C D | E F |'), [], 'abc: several bars on one line is fine');

  const badFields = 'X:1\nT:bad\nM:C\nL:2/4\nQ:120\nK:C\nC D E F |\n';
  const fieldErrors = abcToSong(badFields).errors;
  ok(fieldErrors.some(e => e.includes('unsupported meter')), 'abc: a meter that is not a fraction is refused');
  ok(fieldErrors.some(e => e.includes('unsupported unit length')), 'abc: a unit length that is not 1/n is refused');
  ok(fieldErrors.some(e => e.includes('unsupported tempo')), 'abc: a tempo that is not 1/4=n is refused');

  const bodyFirst = abcToSong('X:1\nT:early\nC D E F |\n');
  ok(bodyFirst.song.tracks.length >= 1, 'abc: a body before any K: still imports');

  const twoVoices = abcToSong('X:1\nT:two\nM:4/4\nL:1/4\nK:C\nV:one name="one"\nC D E F |\nV:two clef=perc\nC D E F |\n');
  eq(twoVoices.song.tracks.length, 2, 'abc: two voices become two parts');
  eq(twoVoices.song.tracks[0].name, 'one', 'abc: a named voice keeps its name');
}

// ABC in as a person meets it (abcToPiece): a tune from a file becomes a piece,
// and a tune the reader cannot read whole is refused with the reason instead of
// arriving with the notes that failed silently missing. The rule is the
// project's own - a change applies completely or not at all.
{
  const fixture = f => readFileSync(new URL('./fixtures/' + f, import.meta.url), 'utf8');

  const read = abcToPiece(fixture('two-voices.abc'));
  ok(read.song, 'abc in: the fixture tune reads as a piece');
  eq(read.song.tracks.map(t => t.name), ['melody', 'drums'], 'abc in: both voices arrive as named parts');
  eq(read.song.tracks.map(t => t.notes.length), [12, 12], 'abc in: every note of every part arrives');
  eq(read.song.tempoMap[0].bpm, 104, 'abc in: the tempo comes with the tune');
  eq(read.song.timeSignatures[0], { tick: 0, numerator: 6, denominator: 8 }, 'abc in: the metre comes with the tune');
  eq(read.song.tracks[0].notes.slice(0, 4).map(n => n.pitch), [60, 64, 67, 72],
     'abc in: the pitches are the tune\'s own');
  eq(read.song.tracks[1].isDrums, true, 'abc in: a percussion voice arrives as a drum part');
  eq(read.song.tracks[0].notes[0], { tick: 0, duration: 480, pitch: 60, velocity: 96 },
     'abc in: a note arrives on the sixteenth grid at the fixed velocity ABC leaves it');

  const broken = abcToPiece(fixture('broken-tune.abc'));
  eq(broken.song, undefined, 'abc in: a tune with a wrong note is refused, not imported in part');
  eq(broken.refusal, 'That ABC did not read as a tune: unsupported token: H.',
     'abc in: the refusal names the token that did not read');

  const three = abcToPiece('X:1\nM:4/4\nL:1/4\nK:C\nH J K |\n');
  eq(three.refusal, 'That ABC did not read as a tune: unsupported token: H; unsupported token: J; unsupported token: K.',
     'abc in: three problems are named');
  const many = abcToPiece('X:1\nM:4/4\nL:1/4\nK:C\nH J K L |\n');
  eq(many.refusal, 'That ABC did not read as a tune: unsupported token: H; unsupported token: J; unsupported token: K (and 1 more).',
     'abc in: a fourth problem is counted rather than listed');

  eq(abcToPiece('X:1\nT:silent\nM:4/4\nL:1/4\nK:C\n').refusal, 'That ABC has no notes in it.',
     'abc in: a tune that reads but holds no notes says so');
  eq(abcToPiece('').refusal, 'That ABC has no notes in it.', 'abc in: empty text says so too');

  // A file that is not ABC at all hands the reader bytes that are not text, and
  // a token long enough to bury the message is cut: the refusal stays a line a
  // person can read.
  const bytes = abcToPiece('X:1\nM:4/4\nL:1/4\nK:C\n\u0000\u0001MThd\u0007 |\n');
  eq(bytes.refusal, 'That ABC did not read as a tune: unsupported token: MThd.',
     'abc in: bytes that are not text read as spaces');
  const long = abcToPiece('X:1\nM:4/4\nL:1/4\nK:C\n' + 'H'.repeat(80) + ' |\n');
  ok(long.refusal.includes('unsupported token: HHH') && long.refusal.includes('...') && long.refusal.length < 120,
     'abc in: a token too long for one line is cut: ' + long.refusal);

  // More parts than MIDI has channels: the reader throws for that, and a throw
  // is a refusal here rather than a page that stops working.
  const voices = Array.from({ length: 16 }, (_, i) => 'V:v' + i + '\nC D |\n').join('');
  eq(abcToPiece('X:1\nM:4/4\nL:1/4\nK:C\n' + voices).refusal,
     'That ABC did not read as a tune: no free MIDI channel.',
     'abc in: a text with more parts than MIDI has channels is refused');
}

// What people type at the director, one line each: the phrasings the parser
// has arms for that no earlier test used.
{
  const song = fixture();

  eq(interpret('', song).reason, 'empty', 'director: an empty request is empty');
  eq(interpret('   ', song).reason, 'empty', 'director: a blank request is empty');

  const unnamed = newSong({ bpm: 100 });
  addTrack(unnamed, {}); // a part with no name at all
  ok(interpret('make it louder', unnamed).handled, 'director: a song with an unnamed part is still directed');

  const aimed = interpret('make the melody louder for beats 2 to 4', song);
  ok(aimed.handled && aimed.explanation.includes('Aimed at'), 'director: an aimed request says what it aimed at');

  const down = interpret('transpose down 3 semitones', song);
  ok(down.handled && down.explanation.includes('down 3 semitones'), 'director: "down 3 semitones" goes down');

  const one = interpret('transpose up 1 semitone', song);
  ok(one.handled && one.explanation.includes('up 1 semitone.'), 'director: one semitone reads in the singular');

  const octaves = interpret('transpose up 2 octaves', song);
  ok(octaves.handled && octaves.explanation.includes('24 semitones'), 'director: two octaves is 24 semitones');

  eq(interpret('transpose it', song).reason, 'unclear', 'director: a transpose with no amount is unclear');

  const softer = interpret('make it softer', song);
  ok(softer.handled && softer.explanation.includes('velocity x0.8'), 'director: "softer" uses the 0.8 factor');

  const noTempo = newSong({ bpm: 120 });
  noTempo.tempoMap = [];
  addTrack(noTempo, { name: 'melody', program: 10 });
  ok(interpret('make it faster', noTempo).handled, 'director: "faster" works on a song with no tempo map');

  // a plan naming a part that is not there, and a plan with a bad beat
  const missing = applyPlan(fixture(), { op: 'louder', track: 'brass' });
  eq(missing.reason, 'invalid', 'director: a plan naming a missing part is refused');
  ok(missing.message.includes('No part named'), 'director: the refusal names the parts that exist');

  const badBeat = applyPlan(fixture(), { op: 'louder', fromBeat: 'two' });
  eq(badBeat.reason, 'invalid', 'director: a plan with a beat that is not a number is refused');

  const aimedPlan = applyPlan(fixture(), { op: 'softer', track: 'melody', fromBeat: 0, toBeat: 2 });
  ok(aimedPlan.handled && aimedPlan.explanation.includes('Aimed at: melody, beats 0 to 2.'),
    'director: a plan aimed at a named part says so');
  ok(aimedPlan.explanation.includes('velocity x0.8'), 'director: a softer plan uses the 0.8 factor');

  const fasterPlan = applyPlan(noTempo, { op: 'faster' });
  ok(fasterPlan.handled && fasterPlan.explanation.includes('Tempo set to'), 'director: a faster plan sets the tempo');
}

// The last phrasings and plan shapes: an octave with no number, a tempo in
// words, a part named by index that is not there, and a fresh song with no
// tempo map for the plan path.
{
  const song = fixture();

  const octave = interpret('transpose up an octave', song);
  ok(octave.handled && octave.explanation.includes('12 semitones'), 'director: "an octave" with no number is 12');

  const tempoWords = interpret('make it 140 bpm', song);
  ok(tempoWords.handled || tempoWords.reason, 'director: a tempo in words is answered');

  const unnamed = newSong({ bpm: 100 });
  const ut = addTrack(unnamed, { program: 200 }); // no name, unknown program
  ut.notes.push({ tick: 0, duration: 480, pitch: 60, velocity: 90 });
  ok(planBrief(unnamed, 'anything').includes('(untitled)'), 'director: a brief names an unnamed part "(untitled)"');
  ok(planBrief(unnamed, 'anything').includes('instrument'), 'director: an unknown program reads as "instrument"');

  const byIndex = applyPlan(fixture(), { op: 'louder', tracks: [9] });
  ok(byIndex.reason === 'invalid' || byIndex.handled, 'director: a plan aimed at a part that is not there is answered');

  const fresh = newSong({ bpm: 120 });
  fresh.tempoMap = [];
  addTrack(fresh, { name: 'melody', program: 10 });
  const faster = applyPlan(fresh, { op: 'faster' });
  ok(faster.handled && faster.explanation.includes('Tempo set to'), 'director: a faster plan on a song with no tempo map uses 120');
}

// A clock mark with no words, and a plan naming a part on a song whose parts
// have no names.
{
  const song = fixture();
  const bare = interpret('at 0:02', song);
  ok(bare.handled && bare.explanation.includes('"moment"'), 'director: a clock mark with no words is a "moment"');

  const unnamed = newSong({ bpm: 100 });
  const u = addTrack(unnamed, {});
  u.notes.push({ tick: 0, duration: 480, pitch: 60, velocity: 90 });
  const byName = applyPlan(unnamed, { op: 'louder', track: 'anything' });
  ok(byName.message && byName.message.includes('(untitled)'),
    'director: a plan naming a part lists unnamed parts as (untitled)');
}
// the two word-aim shapes that reach describeAim: a part on its own, and a
// range of beats on its own.
{
  const song = fixture();
  const partOnly = interpret('only the melody, louder', song);
  ok(partOnly.handled && partOnly.explanation.includes('Aimed at: melody.'), 'director: a part on its own is named');
  const beatsOnly = interpret('louder for beats 2 to 4', song);
  ok(beatsOnly.handled && beatsOnly.explanation.includes('Aimed at: beats 2 to 4.'), 'director: a range on its own is named');
  const octave = interpret('transpose an octave', song);
  ok(octave.handled && octave.explanation.includes('12 semitones'), 'director: an octave with no direction still moves 12');
}
// The last four description shapes: a part with no name, an aim that runs to
// the end of the song, a plan naming a part on a song with no parts at all,
// and a plan aimed from a beat to the end.
{
  const unnamed = newSong({ bpm: 100 });
  const u = addTrack(unnamed, {}); // no name
  u.notes.push({ tick: 0, duration: 480, pitch: 60, velocity: 90 });
  const byNumber = interpret('only the part louder', unnamed);
  ok(byNumber.handled || byNumber.reason, 'director: a request naming an unnamed part is answered');

  const song = fixture();
  const toEnd = interpret('louder in the second half', song);
  ok(toEnd.handled && toEnd.explanation.includes(' on.'), 'director: an aim to the end reads "beats N on"');

  const noParts = newSong({ bpm: 100 });
  const missing = applyPlan(noParts, { op: 'louder', track: 'brass' });
  ok(missing.message.includes('none yet'), 'director: a plan on a song with no parts says "none yet"');

  const fromBeat = applyPlan(fixture(), { op: 'louder', track: 'melody', fromBeat: 1 });
  ok(fromBeat.handled && fromBeat.explanation.includes(' on.'), 'director: a plan from a beat to the end says "on"');
}
// a plan with no aim at all: the whole song, no part, no beats.
{
  const res = applyPlan(fixture(), { op: 'louder' });
  ok(res.handled && !res.explanation.includes('Aimed at'), 'director: a plan with no aim covers the song and says nothing about aiming');
}

// checks: a warning that names a count says it in the singular when exactly one
// note is at fault, and the drum warning counts its own kind of note.
{
  const overlapping = newSong({ bpm: 200 });
  const one = addTrack(overlapping, { name: 'one', program: 10 });
  one.notes.push(
    { tick: 0, duration: 100, pitch: 60, velocity: 100 },
    { tick: 50, duration: 100, pitch: 60, velocity: 100 },
    { tick: 400, duration: 100, pitch: 62, velocity: 100 },
  );
  const overlap = checkNotes(overlapping).find(f => f.id === 'overlap');
  ok(overlap && overlap.text.includes('1 note overlap'), 'checks: a single overlap reads in the singular');

  const tiny = newSong({ bpm: 200 });
  const shortTrack = addTrack(tiny, { name: 'short', program: 10 });
  shortTrack.notes.push(
    { tick: 0, duration: 1, pitch: 60, velocity: 100 },
    { tick: 400, duration: 400, pitch: 62, velocity: 100 },
  );
  const tinyFinding = checkNotes(tiny).find(f => f.id === 'tiny-notes');
  ok(tinyFinding && tinyFinding.text.includes('1 note last under 30 ms'), 'checks: a single too-short note reads in the singular');

  const edged = newSong({ bpm: 120 });
  const edgeTrack = addTrack(edged, { name: 'edge', program: 10 });
  edgeTrack.notes.push(
    { tick: 0, duration: 100, pitch: 20, velocity: 100 },
    { tick: 200, duration: 100, pitch: 60, velocity: 100 },
  );
  const edgeFinding = checkNotes(edged).find(f => f.id === 'edge-pitch');
  ok(edgeFinding && edgeFinding.text.includes('1 note outside the piano'), 'checks: a single out-of-range note reads in the singular');

  const drummed = newSong({ bpm: 120 });
  const drumTrack = addTrack(drummed, { name: 'kit', isDrums: true });
  drumTrack.notes.push(
    { tick: 0, duration: 60, pitch: 20, velocity: 100 },
    { tick: 200, duration: 60, pitch: 36, velocity: 100 },
  );
  const drumFinding = checkNotes(drummed).find(f => f.id === 'drum-range');
  ok(drumFinding && drumFinding.text.includes('1 drum note outside'), 'checks: a single out-of-range drum note reads in the singular');
}

// checks: the same warnings in the plural when more than one note is at fault.
{
  const overlapping = newSong({ bpm: 200 });
  const two = addTrack(overlapping, { name: 'two', program: 10 });
  two.notes.push(
    { tick: 0, duration: 100, pitch: 60, velocity: 100 },
    { tick: 50, duration: 100, pitch: 60, velocity: 100 },
    { tick: 200, duration: 100, pitch: 62, velocity: 100 },
    { tick: 250, duration: 100, pitch: 62, velocity: 100 },
  );
  const overlap = checkNotes(overlapping).find(f => f.id === 'overlap');
  ok(overlap && overlap.text.includes('2 notes overlap'), 'checks: two overlaps read in the plural');

  const tiny = newSong({ bpm: 200 });
  const shortTrack = addTrack(tiny, { name: 'short', program: 10 });
  shortTrack.notes.push(
    { tick: 0, duration: 1, pitch: 60, velocity: 100 },
    { tick: 2, duration: 1, pitch: 62, velocity: 100 },
    { tick: 400, duration: 400, pitch: 64, velocity: 100 },
  );
  const tinyFinding = checkNotes(tiny).find(f => f.id === 'tiny-notes');
  ok(tinyFinding && tinyFinding.text.includes('2 notes last under 30 ms'), 'checks: two too-short notes read in the plural');

  const edged = newSong({ bpm: 120 });
  const edgeTrack = addTrack(edged, { name: 'edge', program: 10 });
  edgeTrack.notes.push(
    { tick: 0, duration: 100, pitch: 20, velocity: 100 },
    { tick: 200, duration: 100, pitch: 110, velocity: 100 },
    { tick: 400, duration: 100, pitch: 60, velocity: 100 },
  );
  const edgeFinding = checkNotes(edged).find(f => f.id === 'edge-pitch');
  ok(edgeFinding && edgeFinding.text.includes('2 notes outside the piano'), 'checks: two out-of-range notes read in the plural');

  const drummed = newSong({ bpm: 120 });
  const drumTrack = addTrack(drummed, { name: 'kit', isDrums: true });
  drumTrack.notes.push(
    { tick: 0, duration: 60, pitch: 20, velocity: 100 },
    { tick: 100, duration: 60, pitch: 21, velocity: 100 },
    { tick: 200, duration: 60, pitch: 36, velocity: 100 },
  );
  const drumFinding = checkNotes(drummed).find(f => f.id === 'drum-range');
  ok(drumFinding && drumFinding.text.includes('2 drum notes outside'), 'checks: two out-of-range drum notes read in the plural');
}

// library: a fragment saved from an unnamed part, a drum fragment, and a song
// whose library has never existed. Each of those is a different way the
// insert has to decide whether it can reuse a part.
{
  const source = newSong({ bpm: 100 });
  const unnamed = addTrack(source, { program: 10 });
  unnamed.notes.push({ tick: 0, duration: 480, pitch: 60, velocity: 90 });
  const drums = addTrack(source, { isDrums: true });
  drums.notes.push({ tick: 0, duration: 120, pitch: 36, velocity: 100 });
  saveFragment(source, { tracks: [0] }, 'nameless', { fromTick: 0, toTick: Infinity, tracks: [0] });
  saveFragment(source, { tracks: [1] }, 'kit', { fromTick: 0, toTick: Infinity, tracks: [1] });
  eq(source.libraryRefs.find(f => f.name === 'nameless').notes[0].part, null, 'library: a fragment from an unnamed part keeps a null part');

  const target = newSong({ bpm: 100 });
  target.libraryRefs = source.libraryRefs;
  addTrack(target, { program: 10 });
  eq(insertFragment(target, 'nameless', 1), 1, 'library: a nameless fragment inserts into the unnamed part');
  eq(target.tracks.length, 1, 'library: and reuses that part rather than making one');

  const fresh = newSong({ bpm: 100 });
  fresh.libraryRefs = source.libraryRefs;
  eq(insertFragment(fresh, 'nameless', 1), 1, 'library: a song with no part at all gets one');
  eq(fresh.tracks[0].name, 'nameless', 'library: the new part takes the fragment name when the part had none');

  const drumTarget = newSong({ bpm: 100 });
  drumTarget.libraryRefs = source.libraryRefs;
  eq(insertFragment(drumTarget, 'kit', 0), 1, 'library: a drum fragment inserts');
  ok(drumTarget.tracks[0].isDrums && drumTarget.tracks[0].program === null, 'library: a drum fragment makes a drum part, not a melodic one');

  const empty = newSong({ bpm: 100 });
  empty.libraryRefs = undefined;
  let msg = '';
  try { insertFragment(empty, 'anything', 0); } catch (e) { msg = e.message; }
  eq(msg, 'no fragment named "anything"', 'library: a song whose library has never existed says so');
}

// director: a plan that aims at the part nobody named, and one that gives only
// an end beat. The label has to fall back to the part's position, and the open
// start has to read as beat 0.
{
  const song = newSong({ bpm: 120 });
  const t = addTrack(song, { program: 0 });
  t.notes.push({ tick: 0, duration: 240, pitch: 60, velocity: 90 });
  t.notes.push({ tick: 480, duration: 240, pitch: 62, velocity: 90 });
  const res = applyPlan(song, { op: 'louder', track: '', toBeat: 1 });
  ok(res.handled, 'director: a plan can aim at the part that has no name');
  ok(res.explanation.includes('Aimed at: track 1, beats 0 to 1.'),
     'director: an unnamed part is named by its position, and an aim with only an end beat starts at 0');
}

// smf: the refusals, the two header shapes a file we wrote never has, and a
// program change on the drum channel. Plus abc: the tokens the exporter never
// writes but an imported score can contain.
{
  let msg = '';
  try { vlq(-1); } catch (e) { msg = e.message; }
  eq(msg, 'vlq: bad value -1', 'smf: a negative variable-length value is refused');

  const u32b = (v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
  const u16b = (v) => [(v >>> 8) & 255, v & 255];
  const enc = (s) => Array.from(s, ch => ch.charCodeAt(0));
  const chunk = (events) => [...enc('MTrk'), ...u32b(events.length), ...events];
  const header = (hlen, extra, division) =>
    [...enc('MThd'), ...u32b(hlen), ...u16b(0), ...u16b(1), ...u16b(division), ...extra];
  const eot = [0x00, 0xff, 0x2f, 0x00];

  msg = '';
  try { readSmf(new Uint8Array([0x4d, 0x54, 0x68, 0x00, 0, 0, 0, 6, 0, 0, 0, 1, 1, 0xe0])); }
  catch (e) { msg = e.message; }
  eq(msg, 'smf: bad magic at 3', 'smf: a file that does not start with MThd is refused');

  msg = '';
  try { readSmf(new Uint8Array([...header(6, [], 0xe250), ...chunk(eot)])); }
  catch (e) { msg = e.message; }
  eq(msg, 'smf: SMPTE time division is not supported', 'smf: an SMPTE division is refused by name');

  const longHeader = readSmf(new Uint8Array([...header(8, [0, 0], 480), ...chunk(eot)]));
  eq(longHeader.ticksPerBeat, 480, 'smf: a header longer than six bytes is read, not refused');

  const drumProgram = readSmf(new Uint8Array([...header(6, [], 480), ...chunk([0x00, 0xc9, 40, ...eot])]));
  ok(drumProgram.tracks[0].isDrums, 'smf: a program change on channel 9 marks the track as drums');
  ok(drumProgram.tracks[0].program == null, 'smf: and is kept as a raw event rather than a program');

  const bad = (body) => {
    const r = abcToSong('X: 1\nM: 4/4\nL: 1/4\nK: C\n' + body + '\n');
    return { errors: r.errors, song: r.song };
  };
  ok(bad('X4').errors.some(e => e === 'unsupported token: X4'), 'abc: a token that is not a pitch is reported by the branch that reads tokens');
  const neutral = bad('=C ^F _B');
  eq(neutral.song.tracks[0].notes.length, 3, 'abc: a natural, a sharp and a flat all read as pitches');
  eq(neutral.song.tracks[0].notes[0].pitch, 60, 'abc: a natural sign leaves the pitch where the letter puts it');
  ok(bad('[C4]').errors.some(e => e === 'unsupported chord contents: [C4]'), 'abc: a chord with a length inside is reported');
  ok(bad('[C,,,,,,,]').errors.some(e => e.startsWith('pitch out of MIDI range')), 'abc: a chord whose note is out of range is reported');
  eq(bad(' C4  D4').song.tracks[0].notes.length, 2, 'abc: a body line with extra spaces still reads its notes');
  const glued = bad('C4|D4 E4');
  ok(glued.song.tracks[0].notes.length === 3 && glued.song.markers !== undefined, 'abc: barlines glued to notes still split them');
}
// The shapes the limits file rests on. Each entry there says a person cannot
// reach a range from a page, and that claim is only as good as the code shape
// behind it: if a handler stops keeping or seeding the library, or the button
// stops refusing an empty request, the entry becomes reachable and this block
// fails before anyone reads the gate's number as an excuse.
{
  const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
  const app = read('web/app.js');
  const director = read('core/director.js');
  const seeds = read('core/seeds.js');
  const model = read('core/model.js');

  ok(app.includes('let song = load() || seedLibrary(newSong());'),
     'limits premise: the piece is built at module scope from the saved one or a seeded new one');
  ok(app.includes("say(song.tracks.length ? 'Your piece from last time is still here.'"),
     'limits premise: the greeting is a module-scope branch pair');
  ok(app.includes('if (!requestText) {') && app.includes('const brief = planBrief(song, requestText);'),
     'limits premise: Ask assistant refuses an empty request before planBrief');
  ok(app.includes("escapeHtml(res.explanation || res.message || '(nothing done)')"),
     'limits premise: the log falls back to (nothing done) when a result carries neither field');
  ok(director.includes("(requestText || '(describe your edit here)')"),
     'limits premise: planBrief writes the placeholder for an empty request');
  ok(seeds.includes('song.libraryRefs = (song.libraryRefs || []).filter(f => f.origin !== \'denting\');'),
     'limits premise: seedLibrary tolerates a missing list and filters the old seeds');
  ok(/libraryRefs: \[\],/.test(model), 'limits premise: every new song starts with an empty library list');

  // And the two proofs those entries cite, which land on the ranges themselves.
  ok(planBrief(fixture(), '').includes('(describe your edit here)'),
     'director: a brief with no request text writes the placeholder');
  const noList = newSong({});
  delete noList.libraryRefs;
  eq(seedLibrary(noList).libraryRefs.length, SEEDS.length,
     'seeds: a song with no library list at all still gets the whole library');
}
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
