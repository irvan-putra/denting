// Revisions, print, the guide, and playing the piece.
//
// The editing flows ask for changes; this one goes back over them. A piece with
// no changes yet says so, a change appears in the revision list, and returning
// to an earlier state says what it did and keeps the state you left. Print and
// the guide are clicked for what they do to the page, and playing the piece is
// started and stopped so the audio path runs.
const {chromium}=(()=>{try{return require('playwright-core');}catch{try{return require('playwright');}catch{return require('/usr/share/code/resources/app/node_modules/playwright-core');}}})();
const cov=require('./coverage.cjs');
const {spawn}=require('child_process');
const BASE=process.argv[2];
const delay=ms=>new Promise(r=>setTimeout(r,ms));
let server=null;
(async()=>{
if(BASE.includes('127.0.0.1')){server=spawn('python3',['-m','http.server','8146','--bind','127.0.0.1'],{cwd:process.env.HOME+'/denting',stdio:'ignore'});await delay(900);}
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

await p.goto(BASE+'/?fresh=revisions'+Date.now(),{waitUntil:'networkidle'});

// Nothing has been changed yet, and the page says so.
const emptyRevisions=await p.locator('#revisions').textContent();
ok('a piece with no changes yet says every change begins with a request',
   emptyRevisions.includes('Every change begins with your request'), emptyRevisions.slice(0,120));

await p.locator('#loadExample').click();
await p.waitForFunction(()=>document.querySelector('#status').textContent.includes('Loaded'),null,{timeout:20000});

// A change shows up in the revision list, and going back to it works.
let s=await say('transpose up 2');
ok('a change is made', /Transposed \d+ notes up 2 semitones/.test(s), s);
const listed=await p.locator('#revisions .turn').count();
ok('the change is listed as a revision', listed>=1, 'turns: '+listed);
const firstRev=await p.locator('#revisions .turn .req').first().textContent();
ok('the revision names the request that made it', firstRev.includes('transpose up 2'), firstRev);

let beforeReturn=await status();
await p.locator('#revisions button[data-rev]').first().click();
s=await answered(beforeReturn,'returning to an earlier revision');
ok('returning to an earlier state says what it did', s.includes('Returned to that earlier state'), s);
const afterReturn=await p.locator('#revisions .turn').count();
ok('the state you left is kept in the list', afterReturn>listed, listed+' -> '+afterReturn);

// Print does not throw, and neither does the second print button.
await p.locator('#printBtn').click();
await delay(200);
await p.locator('#printBtn2').click();
await delay(200);
ok('printing does not raise a page error', errs.length===0, errs.join('|'));

// Playing starts and stops; the audio path runs on a piece with notes.
let beforePlay=await status();
await p.locator('#play').click();
await delay(600);
await p.locator('#stop').click();
await delay(300);
ok('playing and stopping the piece does not raise a page error', errs.length===0, errs.join('|'));

// The guide opens.
let beforeGuide=await status();
await p.locator('#guideBtn').click();
await delay(400);
const guideVisible=await p.locator('#guidePanel').isVisible();
ok('the guide opens from its button', guideVisible, 'visible: '+guideVisible);

ok('no page errors',errs.length===0,errs.join('|'));
console.log(results.join('\n'));
await cov.stop(p);
cov.write('revisions-flow');
await b.close();if(server)server.kill();
process.exit(results.some(r=>r.startsWith('FAIL'))?1:0);
})().catch(e=>{console.error('HARNESS FAIL',e);if(server)server.kill();process.exit(2)});
