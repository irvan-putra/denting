// What the library keeps, and what happens when it keeps two of something.
//
// The commands flow saves one fragment and one prompt. This drives the parts
// that only show up on the second of each: a prompt kept twice under one name
// replaces rather than duplicates and the listing shows one; a fragment
// inserted into a piece that already has a part of that name joins it or gets a
// part of its own; and the listing says what is in it, prompts included.
const {chromium}=(()=>{try{return require('playwright-core');}catch{try{return require('playwright');}catch{return require('/usr/share/code/resources/app/node_modules/playwright-core');}}})();
const cov=require('./coverage.cjs');
const {spawn}=require('child_process');
const fs=require('fs');
const path=require('path');
const BASE=process.argv[2];
const delay=ms=>new Promise(r=>setTimeout(r,ms));
let server=null;
(async()=>{
if(BASE.includes('127.0.0.1')){server=spawn('python3',['-m','http.server','8149','--bind','127.0.0.1'],{cwd:process.env.HOME+'/denting',stdio:'ignore'});await delay(900);}
const b=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox','--autoplay-policy=no-user-gesture-required'],headless:true});
const p=await (await b.newContext({viewport:{width:1200,height:1000}})).newPage();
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
async function waitStatus(re,what){
  try{await p.waitForFunction(r=>new RegExp(r).test(document.querySelector('#status').textContent),re.source,{timeout:20000});}
  catch(e){throw new Error('waited for '+what+' and the page said: '+JSON.stringify(await p.locator('#status').textContent()));}
}
async function say(text){
  const before=await status();
  const logBefore=await p.locator('#log > *').count();
  await p.locator('#request').fill(text);
  await p.locator('#send').click();
  try{await p.waitForFunction(([b,n])=>document.querySelector('#status').textContent!==b
      || document.querySelectorAll('#log > *').length>n,[before,logBefore],{timeout:8000});}
  catch(e){throw new Error('the page did not answer '+JSON.stringify(text));}
  await delay(120);
  return status();
}

await p.goto(BASE+'/?fresh=library'+Date.now(),{waitUntil:'networkidle'});
await p.locator('#loadExample').click();
await p.waitForFunction(()=>document.querySelector('#status').textContent.includes('Loaded'),null,{timeout:20000});

// A prompt kept twice under one name replaces the first and is listed once.
let s=await say('prompt Warmth: keep it low and slow');
ok('a prompt is kept', /Saved prompt "warmth"/i.test(s), s);
s=await say('prompt Warmth: keep it lower and slower');
ok('keeping the same prompt name again replaces it', /Saved prompt "warmth"/i.test(s), s);
s=await say('library');
const warmthCount=(s.match(/warmth/gi)||[]).length;
ok('the library lists the prompt once, not twice', warmthCount===1, s);
ok('the library listing includes the prompt and its text', /warmth/i.test(s)&&/lower and slower/i.test(s), s);

// A fragment inserted into a piece that already has a part of the same name:
// save one, insert it twice, and the piece still plays.
s=await say('save this as refrain');
ok('a fragment is saved', /Saved \d+ notes as fragment "refrain"/.test(s), s);
s=await say('insert refrain at beat 4');
ok('the fragment inserts once', /Inserted "refrain" at beat 4 \(\d+ notes added\)/.test(s), s);
s=await say('insert refrain at beat 8');
ok('the same fragment inserts again without a complaint', /Inserted "refrain" at beat 8 \(\d+ notes added\)/.test(s), s);
const listed=await say('library');
ok('the library lists both what was saved', /refrain/.test(listed)&&/warmth/i.test(listed), listed);

// A save aimed at part of the piece: the fragment keeps the aimed notes only,
// which is the one way the upper end of the aim is read at all.
await p.locator('#aimFrom').fill('0');
await p.locator('#aimTo').fill('2');
s=await say('save this as opening');
const openingN=parseInt((s.match(/Saved (\d+) notes/)||[])[1],10);
ok('a fragment saved from an aim keeps only the aimed notes', openingN>0&&openingN<87, s);
await p.locator('#aimFrom').fill('');
await p.locator('#aimTo').fill('');

// And the piece with two inserts still plays: the transport runs.
await p.locator('#play').click();
await delay(600);
await p.locator('#stop').click();
await delay(200);
ok('a piece with a fragment inserted twice still plays', errs.length===0, errs.join('|'));

ok('no page errors',errs.length===0,errs.join('|'));
console.log(results.join('\n'));
await cov.stop(p);
cov.write('library-flow');
await b.close();if(server)server.kill();
process.exit(results.some(r=>r.startsWith('FAIL'))?1:0);
})().catch(e=>{console.error('HARNESS FAIL',e);if(server)server.kill();process.exit(2)});
