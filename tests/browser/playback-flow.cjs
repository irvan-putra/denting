// Playing the piece, stopping it, and seeking before you play.
//
// The other flows press play and stop once. This one drives the transport: the
// playhead moves while it plays, stopping twice is not an error, seeking with
// the playhead slider starts playback from there, and seeking to the very end
// starts from the beginning instead of playing nothing.
const {chromium}=(()=>{try{return require('playwright-core');}catch{try{return require('playwright');}catch{return require('/usr/share/code/resources/app/node_modules/playwright-core');}}})();
const cov=require('./coverage.cjs');
const {spawn}=require('child_process');
const BASE=process.argv[2];
const delay=ms=>new Promise(r=>setTimeout(r,ms));
let server=null;
(async()=>{
if(BASE.includes('127.0.0.1')){server=spawn('python3',['-m','http.server','8148','--bind','127.0.0.1'],{cwd:process.env.HOME+'/denting',stdio:'ignore'});await delay(900);}
const b=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox','--autoplay-policy=no-user-gesture-required'],headless:true});
const p=await (await b.newContext({viewport:{width:1200,height:1000}})).newPage();
await cov.start(p);
const errs=[];p.on('pageerror',e=>errs.push(e.message));
const results=[];const ok=(n,c,x='')=>results.push((c?'PASS':'FAIL')+' '+n+(x?' :: '+x:''));
const status=async()=>((await p.locator('#status').textContent())||'');

await p.goto(BASE+'/?fresh=playback'+Date.now(),{waitUntil:'networkidle'});
await p.locator('#loadExample').click();
await p.waitForFunction(()=>document.querySelector('#status').textContent.includes('Loaded'),null,{timeout:20000});

// Play: the playhead moves off zero while the piece is playing.
const before=(await p.locator('#playhead').inputValue())||'0';
await p.locator('#play').click();
await delay(900);
const during=(await p.locator('#playhead').inputValue())||'0';
ok('the playhead moves while the piece plays', parseFloat(during)>parseFloat(before), before+' -> '+during);

// Stop, then stop again with nothing playing.
await p.locator('#stop').click();
await delay(200);
await p.locator('#stop').click();
await delay(200);
ok('stopping twice raises no page error', errs.length===0, errs.join('|'));

// Seek with the slider, then play from there.
await p.locator('#playhead').evaluate((el)=>{
  el.value='40';
  el.dispatchEvent(new Event('input',{bubbles:true}));
});
const seeked=parseFloat(await p.locator('#playhead').inputValue());
ok('the playhead slider moves the position', seeked>0, String(seeked));
await p.locator('#play').click();
await delay(700);
const afterSeek=parseFloat((await p.locator('#playhead').inputValue())||'0');
ok('playing after a seek starts near where it was set', afterSeek>=seeked, seeked+' -> '+afterSeek);
await p.locator('#stop').click();
await delay(200);

// Seek to the very end and play: it starts from the beginning rather than
// playing nothing.
await p.locator('#playhead').evaluate((el)=>{
  el.value=el.max;
  el.dispatchEvent(new Event('input',{bubbles:true}));
});
await p.locator('#play').click();
await delay(600);
const afterEnd=parseFloat((await p.locator('#playhead').inputValue())||'0');
ok('seeking to the end plays from the beginning', afterEnd<parseFloat(await p.locator('#playhead').getAttribute('max')||'999'), String(afterEnd));
await p.locator('#stop').click();
await delay(200);

// A piece that plays to its end stops itself and puts the playhead back at the
// start, rather than running past the end or leaving the transport stuck. The
// slider counts tenths of a second, so four tenths before the end is 0.4s.
const maxTenths=parseInt(await p.locator('#playhead').getAttribute('max')||'0',10);
await p.locator('#playhead').evaluate((el,to)=>{
  el.value=to;
  el.dispatchEvent(new Event('input',{bubbles:true}));
}, maxTenths-4);
await p.locator('#play').click();
await delay(1500);
const endPos=parseInt((await p.locator('#playhead').inputValue())||'0',10);
ok('a piece that plays to its end stops and rewinds', endPos===0, 'playhead at '+endPos+' tenths of '+maxTenths);

// Loading the example over a piece and then saying no leaves the piece alone.
let asked=false;
p.once('dialog',async d=>{asked=true;await d.dismiss();});
const beforeDecline=await status();
await p.locator('#loadExample').click();
await delay(500);
ok('declining the replace leaves the piece as it was', asked&&(await status())===beforeDecline, 'asked: '+asked);

ok('no page errors',errs.length===0,errs.join('|'));
console.log(results.join('\n'));
await cov.stop(p);
cov.write('playback-flow');
await b.close();if(server)server.kill();
process.exit(results.some(r=>r.startsWith('FAIL'))?1:0);
})().catch(e=>{console.error('HARNESS FAIL',e);if(server)server.kill();process.exit(2)});
