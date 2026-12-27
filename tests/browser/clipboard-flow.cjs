// When the browser refuses the clipboard.
//
// Copying the brief is the one place the page depends on a permission it does
// not control. A person who has denied clipboard access still gets the brief -
// in the box under the button - and a sentence telling them to copy it by hand.
// This forces that refusal and asserts both, then lets the clipboard work again
// and asserts the ordinary path, so the fallback is not merely present in the
// source.
const {chromium}=(()=>{try{return require('playwright-core');}catch{try{return require('playwright');}catch{return require('/usr/share/code/resources/app/node_modules/playwright-core');}}})();
const cov=require('./coverage.cjs');
const {spawn}=require('child_process');
const BASE=process.argv[2];
const delay=ms=>new Promise(r=>setTimeout(r,ms));
let server=null;
(async()=>{
if(BASE.includes('127.0.0.1')){server=spawn('python3',['-m','http.server','8150','--bind','127.0.0.1'],{cwd:process.env.HOME+'/denting',stdio:'ignore'});await delay(900);}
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

await p.goto(BASE+'/?fresh=clipboard'+Date.now(),{waitUntil:'networkidle'});
await p.locator('#loadExample').click();
await p.waitForFunction(()=>document.querySelector('#status').textContent.includes('Loaded'),null,{timeout:20000});

// The clipboard refuses: the brief still arrives in the box, and the page says
// to copy it by hand.
await p.evaluate(()=>{
  navigator.clipboard.writeText=()=>Promise.reject(new Error('denied'));
});
await p.locator('#request').fill('make it faster');
let before=await status();
await p.locator('#askAssistant').click();
let s=await answered(before,'the brief with the clipboard refused');
ok('a refused clipboard says to copy the brief by hand', s.includes('Clipboard was blocked')&&s.includes('copy it manually'), s);
const brief=(await p.locator('#briefOut').inputValue())||'';
ok('the brief is still in the box when the clipboard refuses', brief.includes('My request: make it faster'), brief.slice(0,80));

// The clipboard works: the ordinary path.
await p.evaluate(()=>{
  navigator.clipboard.writeText=()=>Promise.resolve();
});
before=await status();
await p.locator('#askAssistant').click();
s=await answered(before,'the brief with the clipboard working');
ok('a working clipboard says the brief was copied', s.includes('Brief copied'), s);

ok('no page errors',errs.length===0,errs.join('|'));
console.log(results.join('\n'));
await cov.stop(p);
cov.write('clipboard-flow');
await b.close();if(server)server.kill();
process.exit(results.some(r=>r.startsWith('FAIL'))?1:0);
})().catch(e=>{console.error('HARNESS FAIL',e);if(server)server.kill();process.exit(2)});
