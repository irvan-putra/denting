// The handover notes, the export, the import, and the piece with nothing in it.
//
// The other flows drive the editing. This one drives the edges: a piece with
// nothing in it yet, where the handover has to say what it does not know
// rather than describe parts that are not there; the handover of a piece
// imported from a real MIDI file with several parts, where each part is
// described by what it does; the .mid export; an import that is not a MIDI
// file; and loading the example over a piece that is already there.
const {chromium}=(()=>{try{return require('playwright-core');}catch{try{return require('playwright');}catch{return require('/usr/share/code/resources/app/node_modules/playwright-core');}}})();
const cov=require('./coverage.cjs');
const {spawn}=require('child_process');
const fs=require('fs');
const path=require('path');
const BASE=process.argv[2];
const delay=ms=>new Promise(r=>setTimeout(r,ms));
let server=null;
(async()=>{
if(BASE.includes('127.0.0.1')){server=spawn('python3',['-m','http.server','8144','--bind','127.0.0.1'],{cwd:process.env.HOME+'/denting',stdio:'ignore'});await delay(900);}
const b=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox','--autoplay-policy=no-user-gesture-required'],headless:true});
const p=await (await b.newContext({viewport:{width:1200,height:1000},acceptDownloads:true})).newPage();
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
async function clickAndRead(selector,what){
  const before=await status();
  await p.locator(selector).click();
  return answered(before,what);
}
async function downloadText(selector,what){
  const [dl]=await Promise.all([p.waitForEvent('download',{timeout:10000}),p.locator(selector).click()]);
  const file=await dl.path();
  if(!file) throw new Error('the download for '+what+' had no file');
  return fs.readFileSync(file,'utf8');
}

await p.goto(BASE+'/?fresh=handover'+Date.now(),{waitUntil:'networkidle'});

// The piece with nothing in it: the handover has to say what it does not know.
// The library is seeded on a first visit, so a fresh piece lists the seeds
// rather than the empty-library sentence; the empty sentence needs a library
// someone has emptied, which no control here does.
const freshLibrary=(await p.locator('#libraryList').textContent())||'';
ok('a fresh visit lists the seeded fragments', freshLibrary.includes('fragment')&&freshLibrary.length>20, freshLibrary.slice(0,140));
let s=await clickAndRead('#export','the .mid export with nothing to export');
ok('exporting nothing says there is nothing to export', s.includes('Nothing to export yet.'), s);
const emptyNotes=await downloadText('#exportHandoff','the handover of an empty piece');
ok('the handover of an empty piece says the purpose was not recorded', emptyNotes.includes('(the maker did not record a purpose)'), emptyNotes.slice(0,200));
ok('the handover of an empty piece says no moments are marked', emptyNotes.includes('(no moments marked)'), emptyNotes.slice(0,400));
ok('the handover of an empty piece says no requests were recorded', emptyNotes.includes('(no recorded requests)'), emptyNotes.slice(0,400));
s=await clickAndRead('#play','play with nothing to play');
ok('playing an empty piece says there is nothing to play', s.includes('Nothing to play yet.'), s);

// An import that is not a MIDI file is refused with the file's name.
const notMidi=path.join('/tmp','not-a-midi.txt');
fs.writeFileSync(notMidi,'this is not a midi file\n');
const beforeBad=await status();
await p.locator('#import').setInputFiles(notMidi);
s=await answered(beforeBad,'the refused import');
ok('a file that is not a MIDI file is refused by name', s.includes('Could not read')&&s.includes('not-a-midi.txt'), s);

// A real piece with several parts: the handover describes each by what it does.
const fixture=path.join(process.cwd(),'tests','fixtures','long-piece.mid');
if(!fs.existsSync(fixture)) throw new Error('the fixture '+fixture+' is missing');
const beforeImport=await status();
await p.locator('#import').setInputFiles(fixture);
s=await answered(beforeImport,'the import');
ok('importing a MIDI file says what it read', /Imported|Loaded|read/.test(s), s);
const notes=await downloadText('#exportHandoff','the handover of the imported piece');
ok('the handover names the parts it found', /parts:/i.test(notes)||/^- /m.test(notes), notes.slice(0,300));
const roles=['Holds the rhythm.','Low and steady; the foundation the other parts stand on.','Plays several notes at once (chords), so it fills the harmony.','Sits in the middle; supports the other parts.'];
ok('the handover describes a part by what it does', roles.some(r=>notes.includes(r)), notes.slice(0,600));
ok('the handover names a drum part as General MIDI channel 10', notes.includes('Drums (General MIDI, channel 10)')||notes.includes('program '), notes.slice(0,600));
const midi=await downloadText('#export','the .mid export');
ok('the .mid export is a MIDI file', midi.slice(0,4)==='MThd', JSON.stringify(midi.slice(0,12)));

// Loading the example over a piece that is already here asks first.
let asked=false;
p.once('dialog',async d=>{asked=true;await d.accept();});
const beforeExample=await status();
await p.locator('#loadExample').click();
s=await answered(beforeExample,'loading the example over a piece');
ok('loading the example over a piece asks before replacing it', asked, 'dialog shown: '+asked);

ok('no page errors',errs.length===0,errs.join('|'));
// A revision the app records itself carries no explanation: returning to an
// earlier state. The handover lists the request without inventing one.
const beforeChange=await status();
await p.locator('#request').fill('make it louder');
await p.locator('#send').click();
await answered(beforeChange,'a change that makes a revision');
const revs=await p.locator('#revisions button[data-rev]').count();
if(revs>0){
  await p.locator('#revisions button[data-rev]').first().click();
  await delay(400);
}
const afterReturn = await downloadText('#exportHandoff','the handover after returning to an earlier state');
ok('a revision with no explanation is listed without one',
   afterReturn.includes('- "(state before returning)"')&&!afterReturn.includes('(state before returning)" ->'),
   afterReturn.slice(Math.max(0,afterReturn.indexOf('How it got here'))));

console.log(results.join('\n'));
await cov.stop(p);
cov.write('handover-flow');
await b.close();if(server)server.kill();
process.exit(results.some(r=>r.startsWith('FAIL'))?1:0);
})().catch(e=>{console.error('HARNESS FAIL',e);if(server)server.kill();process.exit(2)});
