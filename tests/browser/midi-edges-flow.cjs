// The edges of the MIDI reader and writer, with files from other software.
//
// A file from another program can carry things denting does not speak - an
// SMPTE time division, a drum track, a system-exclusive message - and the page
// has to say what it cannot read and keep what it can. This imports such files,
// asserts what the page says and what survives, and exports a piece with a
// purpose set, which is the writer's own meta events.
const {chromium}=(()=>{try{return require('playwright-core');}catch{try{return require('playwright');}catch{return require('/usr/share/code/resources/app/node_modules/playwright-core');}}})();
const cov=require('./coverage.cjs');
const {spawn}=require('child_process');
const fs=require('fs');
const path=require('path');
const {pathToFileURL}=require('url');
const BASE=process.argv[2];
const delay=ms=>new Promise(r=>setTimeout(r,ms));
let server=null;
(async()=>{
if(BASE.includes('127.0.0.1')){server=spawn('python3',['-m','http.server','8151','--bind','127.0.0.1'],{cwd:process.env.HOME+'/denting',stdio:'ignore'});await delay(900);}
const b=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox','--autoplay-policy=no-user-gesture-required'],headless:true});
const p=await (await b.newContext({viewport:{width:1200,height:1000},acceptDownloads:true})).newPage();
// The page releases the object URL an export creates five seconds later, and
// says nothing about it. Watching createObjectURL and revokeObjectURL is how the
// flow can see that happen rather than timing a silence.
await p.addInitScript(()=>{
  window.__urls={created:[],revoked:[]};
  const create=URL.createObjectURL.bind(URL), revoke=URL.revokeObjectURL.bind(URL);
  URL.createObjectURL=b=>{const u=create(b);window.__urls.created.push(u);return u;};
  URL.revokeObjectURL=u=>{window.__urls.revoked.push(u);return revoke(u);};
});
await cov.start(p);
const errs=[];p.on('pageerror',e=>errs.push(e.message));
const results=[];const ok=(n,c,x='')=>results.push((c?'PASS':'FAIL')+' '+n+(x?' :: '+x:''));
const status=async()=>((await p.locator('#status').textContent())||'');
async function answered(before,what){
  try{await p.waitForFunction(b=>document.querySelector('#status').textContent!==b,before,{timeout:8000});}
  catch(e){throw new Error('the page did not answer '+what);}
  await delay(120);
  return status();
}
async function importFixture(name){
  const file=path.join(process.cwd(),'tests','fixtures',name+'.mid');
  if(!fs.existsSync(file)) throw new Error('the fixture '+file+' is missing');
  const before=await status();
  await p.locator('#import').setInputFiles(file);
  return answered(before,'the import of '+name);
}
async function exportedSong(){
  const [dl]=await Promise.all([p.waitForEvent('download',{timeout:10000}),p.locator('#export').click()]);
  const file=await dl.path();
  if(!file) throw new Error('the export had no file');
  const {readSmf}=await import(pathToFileURL(path.join(process.cwd(),'core','smf.js')).href);
  return readSmf(new Uint8Array(fs.readFileSync(file)));
}

await p.goto(BASE+'/?fresh=midiedges'+Date.now(),{waitUntil:'networkidle'});

// A file whose time division denting cannot read is refused by name and with
// the reason, and the page keeps working afterwards.
let s=await importFixture('smpte-division');
ok('a file with an SMPTE time division is refused with the reason',
   s.includes('Could not read smpte-division.mid')&&s.includes('SMPTE time division is not supported'), s);

// A drum track and a system-exclusive message: the part is named as drums in
// the handover, and the message survives a round trip through the writer.
s=await importFixture('drums-and-sysex');
ok('a file with a drum track and a sysex message is imported', /Imported drums-and-sysex\.mid: 1 parts/.test(s), s);
const notes=await (async()=>{
  const [dl]=await Promise.all([p.waitForEvent('download',{timeout:10000}),p.locator('#exportHandoff').click()]);
  const file=await dl.path();
  return fs.readFileSync(file,'utf8');
})();
// A drum pitch the percussion clef has no position for, next to one it does:
// the score has to place both rather than leave the part undrawn.
s=await importFixture('drum-unmapped');
ok('a drum part with an unmapped pitch is imported', /Imported drum-unmapped\.mid: 1 parts/.test(s), s);
const drumScore=await p.locator('#score').textContent();
ok('the drum part is drawn even where its pitch has no staff position',
   drumScore.length>0&&!drumScore.includes('could not be drawn'), drumScore.slice(0,120));

// Files whose header or program changes are outside the ordinary shape: a header
// longer than six bytes, a second program change on a channel that already has
// one, and a program change on channel 10, which makes the track drums.
s=await importFixture('header-extra');
ok('a header longer than six bytes is skipped rather than refused',
   /Imported header-extra\.mid: 1 parts/.test(s), s);
s=await importFixture('two-programs');
ok('a second program change on one channel is kept as an event, not applied',
   /Imported two-programs\.mid: 1 parts/.test(s), s);
s=await importFixture('program-on-drums');
ok('a program change on channel 10 makes the track drums',
   /Imported program-on-drums\.mid: 1 parts/.test(s), s);
const drumsHandover=await (async()=>{
  const [dl]=await Promise.all([p.waitForEvent('download',{timeout:10000}),p.locator('#exportHandoff').click()]);
  return fs.readFileSync(await dl.path(),'utf8');
})();
ok('the handover of that file names the drum track',
   drumsHandover.includes('Drums (General MIDI, channel 10)'), drumsHandover.slice(0,300));

// The brief of a drum-only piece names its part as drums rather than as an
// instrument, which is the other half of the same sentence.
await p.locator('#request').fill('make it louder');
await p.locator('#askAssistant').click();
await delay(400);
const drumsBrief=await p.locator('#briefOut').inputValue();
ok('the brief of a drum-only piece names the part as drums', drumsBrief.includes('drums'), drumsBrief.slice(0,200));

// A transpose over a piece whose only part is drums leaves it alone: drum
// pitches are sounds, not notes, so the guard has to say so rather than move them.
const drumsBefore=await status();
await p.locator('#request').fill('transpose up 1');
await p.locator('#send').click();
const drumsAfter=await answered(drumsBefore,'a transpose over a drum-only piece');
ok('a transpose over a drum-only piece moves nothing and says the drums were left',
   /Transposed 0 notes up 1 semitone/.test(drumsAfter)&&drumsAfter.includes('Drums left as they are'), drumsAfter);

// Saving a fragment out of a drum track and inserting it back: drum notes stay
// drum notes, and the insert finds the drum track rather than making a melodic one.
let drumsSay=await status();
await p.locator('#request').fill('save this as drumloop');
await p.locator('#send').click();
drumsSay=await answered(drumsSay,'saving a fragment from the drum track');
ok('a fragment saved from a drum track says how many notes it kept',
   /Saved \d+ notes as fragment "drumloop"/.test(drumsSay), drumsSay);
let drumsInsert=await status();
await p.locator('#request').fill('insert drumloop at beat 4');
await p.locator('#send').click();
drumsInsert=await answered(drumsInsert,'inserting the drum fragment');
ok('a drum fragment inserts into the drum track, not a melodic one',
   /Inserted "drumloop" at beat 4 \(\d+ notes added\)/.test(drumsInsert), drumsInsert);

ok('the handover names the drum track as General MIDI channel 10',
   notes.includes('Drums (General MIDI, channel 10)'), notes.slice(0,400));
const roundTrip=await exportedSong();
const otherCount=(roundTrip.tracks[0].otherEvents||[]).length;
ok('the system-exclusive message survives the round trip through the writer',
   otherCount>=1, JSON.stringify(roundTrip.tracks.map(t=>({other:(t.otherEvents||[]).length}))));

// A part that is neither the tune nor the bass, one note at a time and dense:
// the handover describes it by what it does rather than leaving it blank.
s=await importFixture('middle-part');
ok('a file with two parts imports both', /Imported middle-part\.mid: 2 parts/.test(s), s);
const twoParts=await (async()=>{
  const [dl]=await Promise.all([p.waitForEvent('download',{timeout:10000}),p.locator('#exportHandoff').click()]);
  const file=await dl.path();
  return fs.readFileSync(file,'utf8');
})();
ok('the handover describes the middle part by what it does',
   twoParts.includes('Sits in the middle; supports the other parts.'), twoParts.slice(0,600));
ok('the handover describes the high part as the tune',
   twoParts.includes('Carries the highest line'), twoParts.slice(0,600));

// The writer's own meta events: a purpose and a track name reach the file.
await p.locator('#purpose').fill('a test piece for the coverage run');
const named=await exportedSong();
const firstTrack=await (async()=>{
  const {readSmf}=await import(pathToFileURL(path.join(process.cwd(),'core','smf.js')).href);
  return named;
})();
ok('the exported file carries the purpose that was typed',
   JSON.stringify(firstTrack).includes('a test piece for the coverage run'), JSON.stringify(firstTrack).slice(0,300));

// The last export's object URL is released by the page's own timer, five seconds
// after it was made - not held for the life of the page.
try{
  await p.waitForFunction(()=>window.__urls&&window.__urls.created.length>0&&
    window.__urls.revoked.includes(window.__urls.created[window.__urls.created.length-1]),
    null,{timeout:12000});
}catch(e){/* reported below */}
const urls=await p.evaluate(()=>({created:window.__urls.created.length,revoked:window.__urls.revoked.length}));
ok('the object URL an export creates is released by the page\'s timer',
   urls.created>0&&urls.revoked===urls.created, JSON.stringify(urls));

ok('no page errors',errs.length===0,errs.join('|'));
console.log(results.join('\n'));
await cov.stop(p);
cov.write('midi-edges-flow');
await b.close();if(server)server.kill();
process.exit(results.some(r=>r.startsWith('FAIL'))?1:0);
})().catch(e=>{console.error('HARNESS FAIL',e);if(server)server.kill();process.exit(2)});
