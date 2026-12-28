// ABC in: the tune a person pastes, and the .abc file they open.
//
// The reader in core/abc-import.js was written and tested and nothing on the
// page called it. This drives it the way a person meets it - paste the text,
// open the file, be refused with the reason - and then edits the imported
// piece, so an import that arrives as a special mode instead of as a piece
// fails here rather than reading green.
const {chromium}=(()=>{try{return require('playwright-core');}catch{try{return require('playwright');}catch{return require('/usr/share/code/resources/app/node_modules/playwright-core');}}})();
const cov=require('./coverage.cjs');
const {spawn}=require('child_process');
const fs=require('fs');
const path=require('path');
const BASE=process.argv[2];
const delay=ms=>new Promise(r=>setTimeout(r,ms));
let server=null;
(async()=>{
if(BASE.includes('127.0.0.1')){server=spawn('python3',['-m','http.server','8152','--bind','127.0.0.1'],{cwd:process.env.HOME+'/denting',stdio:'ignore'});await delay(900);}
const b=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox','--autoplay-policy=no-user-gesture-required'],headless:true});
const p=await (await b.newContext({viewport:{width:1200,height:1000}})).newPage();
await cov.start(p);
const errs=[];p.on('pageerror',e=>errs.push(e.message));
const results=[];const ok=(n,c,x='')=>results.push((c?'PASS':'FAIL')+' '+n+(x?' :: '+x:''));
const text=s=>p.locator(s).textContent();
// Every answer is read from a status line cleared first, so a read that lands
// early throws instead of asserting on the last answer - and two imports of
// tunes with the same count cannot be mistaken for one another.
async function clearStatus(){await p.evaluate(()=>{document.getElementById('status').textContent='';});}
async function answered(what){
  try{await p.waitForFunction(()=>document.querySelector('#status').textContent!=='',null,{timeout:10000});}
  catch(e){throw new Error('the page did not answer '+(what||''));}
  await delay(150);
  return (await p.locator('#status').textContent())||'';
}
async function paste(abc){
  await clearStatus();
  await p.locator('#abcInput').fill(abc);
  await p.locator('#readAbc').click();
  return answered('a pasted tune');
}
async function say(words){
  await clearStatus();
  await p.locator('#request').fill(words);
  await p.locator('#send').click();
  return answered(words);
}
const fixture=path.resolve('tests/fixtures/two-voices.abc');
const tune=fs.readFileSync(fixture,'utf8');

await p.goto(BASE+'/?fresh=abc'+Date.now(),{waitUntil:'networkidle'});

// The paste route: a two-voice tune with a metre, a tempo, a chord and a rest.
let s=await paste(tune);
ok('a pasted tune is imported with its parts, notes and tempo',
   s.includes('Imported the pasted ABC: 2 parts, 24 notes at 104 bpm'), s);
const overview=await text('#overview');
ok('the imported tune is the piece, not a separate mode',
   overview.includes('melody') && overview.includes('drums') && overview.includes('at 104 bpm'),
   overview);
const parts=await p.locator('#aimTrack option').evaluateAll(o=>o.map(x=>x.textContent));
ok('the imported parts are the parts an aim can name', parts.join(',')==='all,melody,drums', parts.join(','));
ok('the import is the first entry in the earlier states',
   (await text('#revisions')).includes('import the pasted ABC'), await text('#revisions'));
const score=await text('#score');
ok('the imported tune is drawn as a score', score.length>0 && !score.includes('could not be drawn'),
   score.slice(0,80));

// A normal piece: it takes a typed edit, and it plays.
s=await say('transpose up 2');
ok('the imported piece takes a typed edit', /Transposed \d+ notes up 2 semitones/.test(s), s);
await p.locator('#play').click();
await delay(300);
ok('the imported piece plays', ((await p.locator('#status').textContent())||'').includes('Playing a plain-synth preview'),
   (await p.locator('#status').textContent())||'');
await p.locator('#stop').click();

// A tune the reader cannot read whole is refused with the reason, and the
// piece stays exactly as it was.
const kept=(await text('#overview'))||'';
s=await paste('X: 1\nT: broken\nM: 4/4\nL: 1/4\nK: C\nC D H F |\n');
ok('a tune with a wrong note is refused by name',
   s.includes('That ABC did not read as a tune: unsupported token: H. The piece is unchanged.'), s);
ok('a refused tune leaves the piece as it was', ((await text('#overview'))||'')===kept,
   (await text('#overview'))||'');

// A text that reads but holds no notes is refused too.
s=await paste('X:1\nT:silent\nM:4/4\nL:1/4\nK:C\n');
ok('a tune with no notes says so', s.includes('That ABC has no notes in it. The piece is unchanged.'), s);

// An empty box says what to do rather than importing nothing.
s=await paste('   ');
ok('an empty box asks for a tune', s.includes('There is no ABC text to read'), s);

// The file route is the same road, through the button that opens the picker.
await clearStatus();
const chooser=p.waitForEvent('filechooser');
await p.locator('#abcFileBtn').click();
const picked=await chooser;
await picked.setFiles(fixture);
s=await answered('an opened .abc file');
ok('an opened .abc file is imported under its own name',
   s.includes('Imported two-voices.abc: 2 parts, 24 notes at 104 bpm'), s);

// A file that is not a tune is refused, not crashed on: a .mid opened in the
// ABC box is bytes the reader cannot read.
await clearStatus();
const beforeBad=(await text('#overview'))||'';
await p.locator('#abcFile').setInputFiles(path.resolve('tests/fixtures/long-piece.mid'));
s=await answered('a .mid opened as ABC');
ok('a file that is not ABC is refused with a reason',
   s.includes('did not read as a tune') && s.includes('The piece is unchanged'), s);
ok('a refused file leaves the piece as it was', ((await text('#overview'))||'')===beforeBad,
   (await text('#overview'))||'');

// Cancelling the file picker is not a failed import.
const before=(await p.locator('#status').textContent())||'';
await p.locator('#abcFile').setInputFiles([]);
await delay(500);
ok('cancelling the picker changes nothing', ((await p.locator('#status').textContent())||'')===before,
   (await p.locator('#status').textContent())||'');

// A piece saved before the library existed carries no library list. Importing
// into it has to seed the library again rather than arrive with none.
// The second visit is its own run of the same scripts: collect what this one
// did before the reload, then measure the next one from its own start.
await cov.mark(p);
await p.evaluate(()=>{
  const rec=JSON.parse(localStorage.getItem('denting.song.v1'));
  const piece=JSON.parse(rec.state);
  delete piece.libraryRefs;
  rec.state=JSON.stringify(piece);
  localStorage.setItem('denting.song.v1',JSON.stringify(rec));
});
await p.goto(BASE+'/',{waitUntil:'networkidle'});
await cov.mark(p);
s=await paste(tune);
ok('importing into a piece saved before the library existed still imports',
   s.includes('Imported the pasted ABC: 2 parts, 24 notes at 104 bpm'), s);
const lib=await say('library');
ok('and the library comes back with the seeds in it', lib.includes('fragment'), lib);

ok('no page errors',errs.length===0,errs.join('|'));
console.log(results.join('\n'));
await cov.stop(p);
cov.write('abc-flow');
await b.close();if(server)server.kill();
process.exit(results.some(r=>r.startsWith('FAIL'))?1:0);
})().catch(e=>{console.error('HARNESS FAIL',e);if(server)server.kill();process.exit(2)});
