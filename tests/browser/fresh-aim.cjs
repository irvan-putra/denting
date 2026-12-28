// playwright-core from the repo's own install, falling back to the editor's
// bundled copy for a machine that has no local install.
const {chromium}=(()=>{try{return require('playwright-core');}catch{try{return require('playwright');}catch{return require('/usr/share/code/resources/app/node_modules/playwright-core');}}})();
const cov=require('./coverage.cjs');
const {spawn}=require('child_process');
const path=require('path');
const BASE=process.argv[2];
const delay=ms=>new Promise(r=>setTimeout(r,ms));
let server=null;
(async()=>{
if(BASE.includes('127.0.0.1')){server=spawn('python3',['-m','http.server','8131','--bind','127.0.0.1'],{cwd:process.env.HOME+'/denting',stdio:'ignore'});await delay(900);}
const b=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox'],headless:true});
const p=await (await b.newContext({viewport:{width:1200,height:1000}})).newPage();
await cov.start(p);
const errs=[];p.on('pageerror',e=>errs.push(e.message));
const results=[];const ok=(n,c,x='')=>results.push((c?'PASS':'FAIL')+' '+n+(x?' :: '+x:''));
await p.goto(BASE+'/?fresh=aim'+Date.now(),{waitUntil:'networkidle'});
ok('fresh aim boxes empty',(await p.locator('#aimFrom').inputValue())===''&&(await p.locator('#aimTo').inputValue())==='');
await p.locator('#loadExample').click();
await p.waitForFunction(()=>document.querySelector('#status').textContent.includes('Loaded Balonku'),null,{timeout:20000});
ok('aim boxes stay empty after example load',(await p.locator('#aimFrom').inputValue())===''&&(await p.locator('#aimTo').inputValue())==='');
await p.locator('#request').fill('make it softer');await p.locator('#send').click();await delay(400);
ok('fresh whole-piece softer touches all 87 notes',(await p.locator('#status').textContent()).includes('87 notes'),await p.locator('#status').textContent());
await p.locator('#aimFrom').fill('65');await p.locator('#aimTo').fill('69');
await p.locator('#request').fill('make it louder');await p.locator('#send').click();await delay(400);
ok('explicit aim still scopes the edit',(await p.locator('#status').textContent()).includes('4 notes'),await p.locator('#status').textContent());
// The aim track select is the other half of the aim: a person can point the
// request at one part instead of the whole piece. Balonku is a single part, so
// the four-part piece is imported to have another part to aim at.
await p.locator('#import').setInputFiles(path.resolve('tests/fixtures/long-piece.mid'));
await p.waitForFunction(()=>document.querySelectorAll('#aimTrack option').length>4,null,{timeout:20000});
const trackOpts=await p.locator('#aimTrack option').evaluateAll(o=>o.map(x=>x.value));
ok('aim track select lists the parts plus all',trackOpts.length>1&&trackOpts[0]==='all',trackOpts.join(','));
await p.locator('#request').fill('make it louder');await p.locator('#send').click();await delay(400);
const whole=await p.locator('#status').textContent();
const wholeN=parseInt((whole.match(/(\d+) notes/)||[])[1],10);
await p.locator('#aimTrack').selectOption(trackOpts[trackOpts.length-1]);
await p.locator('#request').fill('make it louder');await p.locator('#send').click();await delay(400);
const partText=await p.locator('#status').textContent();
const partN=parseInt((partText.match(/(\d+) notes/)||[])[1],10);
ok('a chosen part scopes the edit to that part',partN>0&&partN<wholeN,whole+' -> '+partText);
ok('no page errors',errs.length===0,errs.join('|'));
console.log(results.join('\n'));
await cov.stop(p);
cov.write('fresh-aim');
await b.close();if(server)server.kill();
process.exit(results.some(r=>r.startsWith('FAIL'))?1:0);
})().catch(e=>{console.error('HARNESS FAIL',e);if(server)server.kill();process.exit(2)});
