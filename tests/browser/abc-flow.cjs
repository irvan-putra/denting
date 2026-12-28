// A tune that arrives as text. The ABC reader is the one way a piece can come
// in without a file, so this drives the box, the refusal when the box is empty,
// a text the reader refuses, and the file beside the box.
const {chromium}=(()=>{try{return require('playwright-core');}catch{try{return require('playwright');}catch{return '/usr/share/code/resources/app/node_modules/playwright-core';}}})();
const cov=require('./coverage.cjs');
const path=require('path');
const BASE=process.argv[2];
const delay=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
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

// The file beside the box reads the same way, and names the file it read.
before=await status();
await p.locator('#abcFile').setInputFiles(path.resolve('tests/fixtures/tune.abc'));
s=await answered(before,'the opened .abc file');
ok('an opened .abc file is imported by name', /Imported tune\.abc: 1 parts, 8 notes/.test(s), s);

ok('no page errors',errs.length===0,errs.join('|'));
console.log(results.join('\n'));
await cov.stop(p);
cov.write('abc-flow');
await b.close();
process.exit(results.some(r=>r.startsWith('FAIL'))?1:0);
})().catch(e=>{console.error('HARNESS FAIL',e);process.exit(2)});
