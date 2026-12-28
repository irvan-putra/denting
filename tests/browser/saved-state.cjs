// The page's memory of you: what it shows on a first visit, what it restores on
// the next one, the revision list, the saved library, and the one failure a
// person can actually see - the score picture that cannot be drawn.
//
// None of the other flows reloads the page or starts with state already in
// localStorage, which is why these paths were unentered: they only exist for
// the second visit.
const {chromium}=(()=>{try{return require('playwright-core');}catch{try{return require('playwright');}catch{return require('/usr/share/code/resources/app/node_modules/playwright-core');}}})();
const cov=require('./coverage.cjs');
const {spawn}=require('child_process');
const BASE=process.argv[2];
const delay=ms=>new Promise(r=>setTimeout(r,ms));
let server=null;
(async()=>{
if(BASE.includes('127.0.0.1')){server=spawn('python3',['-m','http.server','8142','--bind','127.0.0.1'],{cwd:process.env.HOME+'/denting',stdio:'ignore'});await delay(900);}
const b=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox','--autoplay-policy=no-user-gesture-required'],headless:true});
const p=await (await b.newContext({viewport:{width:1200,height:1000}})).newPage();
await cov.start(p);
const errs=[];p.on('pageerror',e=>errs.push(e.message));
const results=[];const ok=(n,c,x='')=>results.push((c?'PASS':'FAIL')+' '+n+(x?' :: '+x:''));
const text=async sel=>((await p.locator(sel).textContent())||'').trim();
async function say(t){await p.locator('#request').fill(t);await p.locator('#send').click();await delay(300);return text('#status');}

// A first visit: nothing kept, and it says so.
await p.goto(BASE+'/?fresh=saved'+Date.now(),{waitUntil:'networkidle'});
await cov.mark(p);
ok('a first visit says it is ready', (await text('#status')).includes('Ready'), await text('#status'));
ok('a first visit starts with the seeded fragments in the library',
   (await text('#libraryList')).includes('fragment'), await text('#libraryList'));
ok('an empty revision list explains itself',
   (await text('#revisions')).includes('Every change begins with your request'), await text('#revisions'));

// Work, then keep something in the library so the next visit has one.
await p.locator('#loadExample').click();
await p.waitForFunction(()=>document.querySelector('#status').textContent.includes('Loaded'),null,{timeout:20000});
await say('louder');
const revsBefore=await p.locator('#revisions button[data-rev]').count();
ok('a change adds a revision to the list', revsBefore>0, revsBefore+' button(s)');
await say('save this as keepme');
ok('the library now lists the fragment', (await text('#libraryList')).includes('keepme'), await text('#libraryList'));

// The score picture failing is a sentence a person can see, so it is driven:
// the renderer is made to throw, then the page redraws.
await p.evaluate(()=>{window.ABCJS={renderAbc(){throw new Error('cannot draw');}};});
await say('softer');
ok('a score that cannot be drawn says so',
   (await text('#score')).includes('The score picture could not be drawn'), await text('#score'));
// Collected before the next load, for the same reason as the import click: the
// catch is entered in this segment, and only a session that has not been
// restarted can show it.
await cov.mark(p);

// The second visit: the same origin, no fresh parameter, state already saved.
await p.goto(BASE+'/',{waitUntil:'networkidle'});
await cov.mark(p);
ok('a second visit says the piece from last time is still here',
   (await text('#status')).includes('still here'), await text('#status'));
const revCount=await p.locator('#revisions button[data-rev]').count();
ok('the revisions came back too', revCount>0, revCount+' button(s)');
await p.locator('#revisions button[data-rev]').first().click();
await delay(400);
ok('restoring a revision answers in the status line', (await text('#status')).length>0, await text('#status'));
await cov.mark(p);

// A saved piece that cannot be read is not fatal: the page starts a fresh
// piece rather than failing to load.
await p.evaluate(() => localStorage.setItem('denting.song.v1', '{not json'));
await p.goto(BASE + '/', {waitUntil:'networkidle'});
await cov.mark(p);
ok('a saved piece that cannot be read starts fresh instead of failing',
   (await text('#status')).includes('Ready'), await text('#status'));

// A saved piece with no revision list keeps the piece and says the list is
// empty rather than failing on the missing field.
await p.locator('#loadExample').click();
await p.waitForFunction(()=>document.querySelector('#status').textContent.includes('Loaded'),null,{timeout:20000});
await say('louder');
await p.evaluate(() => {
  const raw = localStorage.getItem('denting.song.v1');
  const kept = JSON.parse(raw);
  delete kept.revisions;
  localStorage.setItem('denting.song.v1', JSON.stringify(kept));
});
await p.goto(BASE + '/', {waitUntil:'networkidle'});
await cov.mark(p);
ok('a saved piece with no revision list still comes back',
   (await text('#status')).includes('still here'), await text('#status'));
ok('and its revision list explains itself instead of failing',
   (await text('#revisions')).includes('Every change begins with your request'), await text('#revisions'));

// The import button opens the file chooser; the hidden input is what actually
// takes the file, so a click that stopped opening the chooser would be silent.
const chooser = p.waitForEvent('filechooser', {timeout:5000});
await p.locator('#importBtn').click();
const picked = await chooser;
ok('the import button opens a file chooser', picked !== null, 'a file chooser opened');
// Collected here, while the script instance that ran the handler is still the
// one being measured: a session restarted after this point reports the page
// without the ranges the handler lives in.
await cov.mark(p);

// A saved piece written before the meter, the tempo and the library existed:
// the score still draws on the defaults, and the library says it is empty
// rather than failing on the missing field.
await p.evaluate(() => {
  // The record keeps the piece as a JSON string inside the record, which is what
  // snapshot() returns; editing the record's own fields would change nothing.
  const rec = JSON.parse(localStorage.getItem('denting.song.v1'));
  const piece = JSON.parse(rec.state);
  delete piece.libraryRefs;
  piece.timeSignatures = [];
  piece.tempoMap = [];
  rec.state = JSON.stringify(piece);
  localStorage.setItem('denting.song.v1', JSON.stringify(rec));
});
await p.goto(BASE + '/', {waitUntil:'networkidle'});
await cov.mark(p);
ok('a saved piece with no meter and no tempo still comes back',
   (await text('#status')).includes('still here'), await text('#status'));
ok('and a piece with no tempo still draws instead of leaving a blank page',
   (await text('#overview')).includes('bpm'), (await text('#overview')).slice(0, 80));
ok('and its score is drawn on the defaults',
   (await text('#score')).length > 0 && !(await text('#score')).includes('could not be drawn'),
   (await text('#score')).slice(0, 80));
const libAfter = await say('library');
ok('and the library says it is empty rather than failing', libAfter.includes('The library is empty'), libAfter);
// The same piece, with no library list at all: inserting into it and keeping a
// prompt both have to work from an empty list rather than failing on the field.
const insertNoLib = await say('insert anything at beat 4');
ok('inserting into a piece with no library refuses by name rather than failing',
   insertNoLib.includes('no fragment named "anything"'), insertNoLib);
const promptNoLib = await say('prompt Warmth: keep it low and slow');
ok('keeping a prompt on a piece with no library creates the list',
   /Saved prompt "warmth"/.test(promptNoLib), promptNoLib);

// A saved piece whose notes carry values a player could not play: the load
// path clamps them the way the importer does, so the page draws the piece
// instead of exporting notes that vanish or throwing on a delta it cannot
// encode.
await p.evaluate(() => {
  const rec = JSON.parse(localStorage.getItem('denting.song.v1'));
  const piece = JSON.parse(rec.state);
  piece.tracks[0].notes[0] = { tick: -1, duration: 0, pitch: 200, velocity: 0 };
  piece.tracks[0].notes[1] = { tick: 'soon', duration: null, pitch: 'high', velocity: undefined };
  rec.state = JSON.stringify(piece);
  localStorage.setItem('denting.song.v1', JSON.stringify(rec));
});
await p.goto(BASE + '/', {waitUntil:'networkidle'});
await cov.mark(p);
ok('a saved piece whose notes are unplayable still loads and draws',
   (await text('#status')).includes('still here') && (await text('#overview')).includes('bpm'),
   (await text('#status')) + ' | ' + (await text('#overview')).slice(0, 60));

ok('no page errors',errs.length===0,errs.join('|'));
console.log(results.join('\n'));
await cov.stop(p);
cov.write('saved-state');
await b.close();if(server)server.kill();
process.exit(results.some(r=>r.startsWith('FAIL'))?1:0);
})().catch(e=>{console.error('HARNESS FAIL',e);if(server)server.kill();process.exit(2)});
