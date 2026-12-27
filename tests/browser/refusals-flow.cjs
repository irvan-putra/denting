// The refusals: what the page says when the music cannot be changed.
//
// Every guard in the engine and the library exists for a request a person can
// actually make, so this flow makes them through the page's own controls - an
// aim that ends before it starts, an aim over a stretch with nothing in it, a
// fragment that was never saved, a tempo no piece could have, a transpose that
// would push notes off the keyboard - and asserts both the refusal and that the
// music was left where it was.
const {chromium}=(()=>{try{return require('playwright-core');}catch{try{return require('playwright');}catch{return require('/usr/share/code/resources/app/node_modules/playwright-core');}}})();
const cov=require('./coverage.cjs');
const {spawn}=require('child_process');
const BASE=process.argv[2];
const delay=ms=>new Promise(r=>setTimeout(r,ms));
let server=null;
(async()=>{
if(BASE.includes('127.0.0.1')){server=spawn('python3',['-m','http.server','8145','--bind','127.0.0.1'],{cwd:process.env.HOME+'/denting',stdio:'ignore'});await delay(900);}
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox','--autoplay-policy=no-user-gesture-required'],headless:true});
const p=await (await b.newContext({viewport:{width:1200,height:1000}})).newPage();
await cov.start(p);
const errs=[];p.on('pageerror',e=>errs.push(e.message));
const results=[];const ok=(n,c,x='')=>results.push((c?'PASS':'FAIL')+' '+n+(x?' :: '+x:''));
const status=async()=>((await p.locator('#status').textContent())||'');

// Each sentence is read only once the page says something different, so a read
// that lands early throws instead of asserting on the last answer.
async function say(text){
  const before=await status();
  const logBefore=await p.locator('#log > *').count();
  await p.locator('#request').fill(text);
  await p.locator('#send').click();
  // The same sentence twice in a row answers with the same words, so the wait
  // is for a new answer or a new log entry, whichever comes first.
  try{await p.waitForFunction(([b,n])=>document.querySelector('#status').textContent!==b
      || document.querySelectorAll('#log > *').length>n,[before,logBefore],{timeout:8000});}
  catch(e){throw new Error('the page did not answer '+JSON.stringify(text));}
  await delay(120);
  return status();
}
async function aim(from,to){
  await p.locator('#aimFrom').fill(from);
  await p.locator('#aimTo').fill(to);
}
async function clearAim(){ await aim('',''); }

await p.goto(BASE+'/?fresh=refusals'+Date.now(),{waitUntil:'networkidle'});
await p.locator('#loadExample').click();
await p.waitForFunction(()=>document.querySelector('#status').textContent.includes('Loaded'),null,{timeout:20000});

// An aim that ends before it starts is refused by the engine, and the music
// does not move.
await aim('5','2');
let s=await say('transpose up 2');
ok('an aim that ends before it starts is refused', s.includes('nothing was changed')&&s.includes('aim: toBeat before fromBeat'), s);
await clearAim();

// An aim over a stretch with nothing in it saves nothing and says so.
await aim('900','910');
s=await say('save this as nothing');
ok('saving a stretch with no notes is refused', s.includes('nothing was changed')&&s.includes('nothing inside the aim to save'), s);
await clearAim();

// A stretch with nothing in it moves nothing rather than failing.
await aim('900','910');
s=await say('transpose up 2');
ok('transposing an empty stretch moves nothing', s.includes('Transposed 0 notes up 2 semitones'), s);
await clearAim();

// A fragment that was never saved is named back.
s=await say('insert nothing at beat 4');
ok('inserting a fragment that was never saved is refused by name', s.includes('nothing was changed')&&s.includes('no fragment named "nothing"'), s);

// A tempo no piece could have, and a transpose that would push notes off the
// keyboard, are both refused by the engine rather than clamped.
s=await say('5000 bpm');
ok('a tempo outside 10-600 is refused', s.includes('nothing was changed')&&s.includes('tempo: out of range 10-600'), s);
s=await say('transpose up 120');
ok('an interval larger than the engine accepts is refused', s.includes('nothing was changed')&&s.includes('transpose: bad interval'), s);
// A fragment inserted twice adds its notes both times rather than replacing
// the first insert.
s=await say('save this as twice');
ok('a fragment is saved', /Saved \d+ notes as fragment "twice"/.test(s), s);
s=await say('insert twice at beat 4');
ok('the first insert lands', /Inserted "twice" at beat 4 \(\d+ notes added\)/.test(s), s);
s=await say('insert twice at beat 8');
ok('the second insert lands as well', /Inserted "twice" at beat 8 \(\d+ notes added\)/.test(s), s);
// The piece really grew: a transpose after the inserts moves more notes than
// the 87 the piece had before them.
s=await say('transpose down 2');
const moved=parseInt((s.match(/Transposed (\d+) notes/)||[0,'0'])[1],10);
ok('both inserts added their notes to the piece', moved>87, s);

ok('no page errors',errs.length===0,errs.join('|'));
console.log(results.join('\n'));
await cov.stop(p);
cov.write('refusals-flow');
await b.close();if(server)server.kill();
process.exit(results.some(r=>r.startsWith('FAIL'))?1:0);
})().catch(e=>{console.error('HARNESS FAIL',e);if(server)server.kill();process.exit(2)});
