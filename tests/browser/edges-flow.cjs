// The edges of the boxes and of the saved state.
//
// Three things the other flows never do: press Enter instead of the button,
// press Check plan with nothing pasted, and open the page with a saved state
// that is not readable.
const {chromium}=(()=>{try{return require('playwright-core');}catch{try{return require('playwright');}catch{return require('/usr/share/code/resources/app/node_modules/playwright-core');}}})();
const cov=require('./coverage.cjs');
const {spawn}=require('child_process');
const BASE=process.argv[2];
const delay=ms=>new Promise(r=>setTimeout(r,ms));
let server=null;
(async()=>{
if(BASE.includes('127.0.0.1')){server=spawn('python3',['-m','http.server','8147','--bind','127.0.0.1'],{cwd:process.env.HOME+'/denting',stdio:'ignore'});await delay(900);}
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

await p.goto(BASE+'/?fresh=edges'+Date.now(),{waitUntil:'networkidle'});
await p.locator('#loadExample').click();
await p.waitForFunction(()=>document.querySelector('#status').textContent.includes('Loaded'),null,{timeout:20000});

// Check plan with nothing pasted says so and does not enable Apply.
let before=await status();
await p.locator('#planInput').fill('');
await p.locator('#checkPlan').click();
let s=await answered(before,'Check plan with nothing pasted');
ok('checking an empty plan asks for a plan first', s.includes('Paste a plan first.'), s);
ok('an empty plan leaves Apply off', await p.locator('#applyPlanBtn').isDisabled());

// Enter in the request box sends the sentence, the same as the button.
before=await status();
await p.locator('#request').fill('transpose up 2');
await p.locator('#request').press('Enter');
s=await answered(before,'Enter in the request box');
ok('pressing Enter sends the request', /Transposed \d+ notes up 2 semitones/.test(s), s);
ok('the request box is cleared after sending', (await p.locator('#request').inputValue())==='');

// A saved state that cannot be read must not stop the page working.
await p.evaluate(()=>localStorage.setItem('denting.v1', 'this is not json'));
const beforeReload=await status();
await p.reload({waitUntil:'networkidle'});
await delay(600);
const afterReload=await status();
ok('a saved state that cannot be read still opens the page', afterReload.length>0&&errs.length===0, afterReload.slice(0,80));
const stillWorks=await (async()=>{
  const b2=await status();
  await p.locator('#request').fill('make it faster');
  await p.locator('#send').click();
  return answered(b2,'a request after the bad saved state');
})();
ok('the page still takes a request after an unreadable saved state', /Tempo set to \d+ bpm/.test(stillWorks), stillWorks);

ok('no page errors',errs.length===0,errs.join('|'));
console.log(results.join('\n'));
await cov.stop(p);
cov.write('edges-flow');
await b.close();if(server)server.kill();
process.exit(results.some(r=>r.startsWith('FAIL'))?1:0);
})().catch(e=>{console.error('HARNESS FAIL',e);if(server)server.kill();process.exit(2)});
