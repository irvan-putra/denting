// A tune that arrives as text. The ABC reader is the one way a piece can come
// in without a file, so this drives the box, the refusal when the box is empty,
// a text the reader refuses, and the file beside the box.
const {chromium}=(()=>{try{return require('playwright-core');}catch{try{return require('playwright');}catch{return '/usr/share/code/resources/app/node_modules/playwright-core';}}})();
const cov=require('./coverage.cjs');
const {spawn}=require('child_process');
const path=require('path');
const BASE=process.argv[2];
const delay=ms=>new Promise(r=>setTimeout(r,ms));
let server=null;
(async()=>{
// Its own server, the way every other flow in this job serves the page: without this the flow
// navigated at a port nothing listened on, and failed with ERR_CONNECTION_REFUSED.
if(BASE.includes('127.0.0.1')){server=spawn('python3',['-m','http.server','8152','--bind','127.0.0.1'],{cwd:process.env.HOME+'/denting',stdio:'ignore'});await delay(900);}
const b=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox'],headless:true});
const p=await (await b.newContext({viewport:{width:1200,height:1000}})).newPage();
await cov.start(p);
const errs=[];p.on('pageerror',e=>errs.push(e.message));
const results=[];const ok=(n,c,x='')=>results.push((c?'PASS':'FAIL')+' '+n+(x?' :: '+x:''));
const status=async()=>((await p.locator('#status').textContent())||'');
async function answered(before,what){
  try{await p.waitForFunction(b=>document.querySelector('#status').textContent!==b,before,{timeout:8000});}
  catch(e){throw new Error('the page did not answer '+what);}
  await delay(150);
  return status();
}
await p.goto(BASE+'/?fresh=abc'+Date.now(),{waitUntil:'networkidle'});

// A pasted tune becomes the piece.
let before=await status();
await p.locator('#abcInput').fill('X: 1\nT: a pasted tune\nM: 4/4\nL: 1/4\nQ: 1/4=100\nK: C\nC D E F | G A B c |]\n');
await p.locator('#readAbc').click();
let s=await answered(before,'the pasted ABC');
ok('a pasted tune becomes the piece', /Imported the pasted ABC: 1 parts, 8 notes at 100 bpm/.test(s), s);

// The empty box says what to do instead of reading nothing.
before=await status();
await p.locator('#abcInput').fill('');
await p.locator('#readAbc').click();
s=await answered(before,'the empty box');
ok('an empty box asks for a tune rather than importing nothing', /There is no ABC text to read/.test(s), s);

// A text outside the subset is refused and the piece stays as it was.
const notesBefore=await p.locator('#status').textContent();
before=await status();
await p.locator('#abcInput').fill('X: 1\nT: tuplets\nM: 4/4\nL: 1/4\nK: C\n(3C D E |\n');
await p.locator('#readAbc').click();
s=await answered(before,'the refused text');
ok('a text the reader refuses says why and leaves the piece alone',
   /did not read as a tune|unsupported/.test(s)&&/unchanged/.test(s), s);

// The reader's own branches, one text each: what a tune can carry and what it
// refuses. Each text is the only way to reach its branch, so each one is its own
// assertion rather than a table nobody reads.
const HEAD='X: 1\nT: a tune\nM: 4/4\nL: 1/4\nQ: 1/4=100\nK: C\n';
const cases=[
  ['accidentals and octaves','^C _E =F c\' c, |',/Imported the pasted ABC: 1 parts, 5 notes/],
  ['a tie','C2- C2 |',/Imported the pasted ABC: 1 parts, 1 notes/],
  ['a rest','z2 C2 |',/Imported the pasted ABC: 1 parts, 1 notes/],
  ['a chord','[CEG]2 |',/Imported the pasted ABC: 1 parts, 3 notes/],
  ['a second tune in the same text','C D |\nX: 2\nT: second\nM: 4/4\nL: 1/4\nK: C\nE F |',/multiple tunes per text unsupported/],
  ['a tempo that is not a number','C D |',/unsupported tempo: fast/],
  ['a drum position with no drum behind it','__DRUMS__',/unsupported drum position: \^c/],
  ['a text with no notes','',/That ABC has no notes in it/],
  ['more refusals than the message lists','X4 Y4 Z4 W4 V4 |',/unsupported token: X4.*and \d+ more/],
  ['a pitch past the end of MIDI','C,,,,,,,,,, |',/pitch out of MIDI range/],
  ['a chord left open','[CE |',/unclosed chord: \[CE/],
  ['a zero length','C0 |',/zero length in token: C0/],
  ['a fractional length','C1/2 |',/fractional lengths unsupported: C1\/2/],
  ['a tie across a bar line','C2- | C2 |',/Imported the pasted ABC: 1 parts, 1 notes/],
  ['a unit length changed inside the body','C D |\nL: 1/8\nE F |',/L: change inside body unsupported/],
  ['a refusal longer than the message keeps','CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC |',/unsupported token: C{20,}\.\.\./],
];
for (const [label, body, expect] of cases) {
  const text = label==='a tempo that is not a number'
    ? 'X: 1\nT: t\nM: 4/4\nL: 1/4\nQ: fast\nK: C\nC D |\n'
    : (label==='a drum position with no drum behind it'
      ? 'X: 1\nT: t\nM: 4/4\nL: 1/4\nK: C\nV: 2 clef=perc\n^c ^g |\n'
      : (label==='a text with no notes' ? HEAD : HEAD + body + '\n'));
  await p.locator('#abcInput').fill(text);
  await p.locator('#readAbc').click();
  await delay(300);
  s=await status();
  ok(label+' reads the way the reader says it does', expect.test(s), s);
}

// The file beside the box reads the same way, and names the file it read.
before=await status();
await p.locator('#abcFile').setInputFiles(path.resolve('tests/fixtures/tune.abc'));
s=await answered(before,'the opened .abc file');
ok('an opened .abc file is imported by name', /Imported tune\.abc: 1 parts, 8 notes/.test(s), s);

ok('no page errors',errs.length===0,errs.join('|'));
console.log(results.join('\n'));
await cov.stop(p);
cov.write('abc-flow');
await b.close();if(server)server.kill();
process.exit(results.some(r=>r.startsWith('FAIL'))?1:0);
})().catch(e=>{console.error('HARNESS FAIL',e);if(server)server.kill();process.exit(2)});
