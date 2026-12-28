// The command vocabulary, typed into the page's own request box.
//
// The guide flow drives the guided steps and the player flow drives the
// timeline; this drives the sentences a person types at any point - a marker,
// a tempo change, saving and inserting a fragment, keeping a prompt, a
// transpose, the library listing, and a note that is discussion rather than an
// edit. Each is asserted on the sentence the page answers with, so a command
// that stops being understood fails here rather than quietly covering less.
const {chromium}=(()=>{try{return require('playwright-core');}catch{try{return require('playwright');}catch{return require('/usr/share/code/resources/app/node_modules/playwright-core');}}})();
const cov=require('./coverage.cjs');
const {spawn}=require('child_process');
const BASE=process.argv[2];
const delay=ms=>new Promise(r=>setTimeout(r,ms));
let server=null;
(async()=>{
if(BASE.includes('127.0.0.1')){server=spawn('python3',['-m','http.server','8141','--bind','127.0.0.1'],{cwd:process.env.HOME+'/denting',stdio:'ignore'});await delay(900);}
const b=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox','--autoplay-policy=no-user-gesture-required'],headless:true});
const p=await (await b.newContext({viewport:{width:1200,height:1000}})).newPage();
await cov.start(p);
const errs=[];p.on('pageerror',e=>errs.push(e.message));
const results=[];const ok=(n,c,x='')=>results.push((c?'PASS':'FAIL')+' '+n+(x?' :: '+x:''));

// Every sentence waits for the page to answer a different thing than it said
// before, so a read that lands before the update throws instead of quietly
// asserting on the previous answer.
async function say(text){
  const before=(await p.locator('#status').textContent())||'';
  await p.locator('#request').fill(text);
  await p.locator('#send').click();
  try{await p.waitForFunction(b=>document.querySelector('#status').textContent!==b,before,{timeout:8000});}
  catch(e){throw new Error('the page did not answer '+JSON.stringify(text));}
  await delay(120);
  return (await p.locator('#status').textContent()) || '';
}

await p.goto(BASE+'/?fresh=commands'+Date.now(),{waitUntil:'networkidle'});
await p.locator('#loadExample').click();
await p.waitForFunction(()=>document.querySelector('#status').textContent.includes('Loaded'),null,{timeout:20000});

// A marker on a beat, and one at a clock time.
let s=await say('mark beat 8: the big reveal');
ok('a marker on a beat is marked', s.includes('Marked "the big reveal" at beat 8'), s);
s=await say('at 0:42 everyone looks at the stage');
ok('a marker at a clock time is marked', s.includes('Marked') && s.includes('beat'), s);

// A moment at a clock time with nothing said about it is still a moment.
s=await say('at 0:42');
ok('a marker with no words is labelled a moment', s.includes('Marked "moment" at 0:42'), s);

// "Remember this phrasing" without the phrasing is answered, not guessed.
s=await say('remember this phrasing as the opening');
ok('remembering a phrasing that was not sent asks for it',
   s.includes('Remember which phrasing?') && s.includes('prompt NAME'), s);

// The library: save the aimed music, insert it, keep a prompt, list it.
s=await say('save this as fanfare');
ok('saving a fragment says how many notes', /Saved \d+ notes as fragment "fanfare"/.test(s), s);
s=await say('insert fanfare at beat 16');
ok('inserting a fragment says how many notes it added', /Inserted "fanfare" at beat 16 \(\d+ notes added\)/.test(s), s);
s=await say('prompt Warmth: keep it low and slow');
ok('keeping a prompt names it', s.toLowerCase().includes('saved prompt "warmth"'), s);
s=await say('library');
ok('the library lists what was kept', s.includes('fanfare') && s.toLowerCase().includes('warmth'), s);

// A tempo at a beat, a transpose, and a thought that is not an edit.
s=await say('90 bpm at beat 8');
ok('a tempo at a beat is set', s.includes('Tempo changes to 90 bpm at beat 8'), s);
s=await say('transpose up 2');
ok('a transpose says how many notes moved', /Transposed \d+ notes up 2 semitones/.test(s), s);
s=await say('note: this is just a thought');
ok('a note is discussion, not an edit', s.includes('Noted, music unchanged'), s);
s=await say('transpose');
ok('an unclear transpose asks for the interval', s.includes('Transpose by how much'), s);

// Aiming in words, and the everyday edits the words steer: a part, a beat
// range, a single beat, a half, and the interval words a transpose accepts.
// Words that name a part are a promise about which music moves. When the part
// is not in this piece the page says so and changes nothing, rather than
// quietly making the whole score louder.
s=await say('only the drums, make it louder');
ok('naming a part that is not here changes nothing and names the parts that are',
   s.includes('There is no "drums" part here') && s.includes('nothing was changed') && s.includes('Parts here:'), s);
s=await say('only the supplied melody, make it louder');
ok('aiming at a part says what the edit was aimed at', /Made \d+ note/.test(s) && s.includes('Aimed at: Supplied melody'), s);
s=await say('beats 2 to 4 louder');
ok('a beat range aims the edit and is named back', s.includes('beats 2 to 4'), s);
s=await say('beat 3 softer');
ok('a single beat aims the edit', /Made \d+ note softer/.test(s) && s.includes('Aimed at: beat 3.'), s);
s=await say('first half louder');
ok('a half aims the edit', /Made \d+ notes louder/.test(s) && s.includes('Aimed at:'), s);

// The interval words: a direction with no number, both directions, and an
// octave, which is the interval named rather than counted.
s=await say('this is too high');
ok('too high transposes down an octave', /Transposed \d+ notes down 12 semitones/.test(s), s);
s=await say('too low');
ok('too low transposes up an octave', /Transposed \d+ notes up 12 semitones/.test(s), s);
s=await say('transpose down an octave');
ok('an octave is twelve semitones down', /Transposed \d+ notes down 12 semitones/.test(s), s);
s=await say('transpose up 2 octaves');
ok('two octaves is twenty-four semitones up', /Transposed \d+ notes up 24 semitones/.test(s), s);

// A direction with a number counts that interval; an interval named rather
// than counted is twelve semitones, and one semitone is singular.
s=await say('transpose down 2 semitones');
ok('a counted interval goes down by the number given',
   /Transposed \d+ notes down 2 semitones/.test(s), s);
s=await say('transpose up an octave');
ok('an octave with no number is one octave', /Transposed \d+ notes up 12 semitones/.test(s), s);
s=await say('from beat 4, transpose up 1 semitone');
ok('a single beat aimed at is named as one beat, and one semitone is singular',
   /Transposed \d+ notes? up 1 semitone\./.test(s) && s.includes('Aimed at: beat 4.'), s);
s=await say('second half louder');
ok('the second half aims from its start to the end, and is named as starting there',
   /Made \d+ notes louder/.test(s) && /Aimed at: beats [\d.]+ on\./.test(s), s);

// Tempo by word rather than number, and the request that needs a model.
s=await say('the tempo is 96 bpm');
ok('a tempo given as a number is that number', s.includes('Tempo set to 96 bpm'), s);
s=await say('make it faster');
ok('faster raises the tempo', /Tempo set to \d+ bpm \(was \d+\)/.test(s), s);
s=await say('make it slower');
ok('slower lowers the tempo', /Tempo set to \d+ bpm \(was \d+\)/.test(s), s);
s=await say('add a string quartet underneath');
ok('a request that needs a model says so plainly', s.includes('needs the AI music director'), s);

// The request box's own edges: a send with nothing typed does nothing at all,
// the keyboard sends as the button does, and asking to check a plan that was
// never pasted is answered rather than silently ignored.
const statusBeforeEmpty=(await p.locator('#status').textContent())||'';
const turnsBefore=await p.locator('#log .turn').count();
await p.locator('#request').fill('');
await p.locator('#send').click();
await delay(400);
ok('a send with nothing typed answers nothing and changes nothing',
   ((await p.locator('#status').textContent())||'')===statusBeforeEmpty &&
   (await p.locator('#log .turn').count())===turnsBefore,
   (await p.locator('#status').textContent())||'');

await p.locator('#request').fill('mark beat 12: from the keyboard');
await p.locator('#request').press('Enter');
try{await p.waitForFunction(b=>document.querySelector('#status').textContent!==b,statusBeforeEmpty,{timeout:8000});}
catch(e){throw new Error('Enter did not send the request');}
await delay(120);
s=(await p.locator('#status').textContent())||'';
ok('Enter in the request box sends it, as the button does', s.includes('Marked "from the keyboard" at beat 12'), s);

const beforeCheck=(await p.locator('#status').textContent())||'';
await p.locator('#planInput').fill('');
await p.locator('#checkPlan').click();
try{await p.waitForFunction(b=>document.querySelector('#status').textContent!==b,beforeCheck,{timeout:8000});}
catch(e){throw new Error('checking an empty plan was not answered');}
await delay(120);
s=(await p.locator('#status').textContent())||'';
ok('checking a plan that was never pasted asks for it', s.includes('Paste a plan first'), s);

// A file input that fires with no file is not an import.
const beforeImport=(await p.locator('#status').textContent())||'';
await p.locator('#import').evaluate(el=>el.dispatchEvent(new Event('change')));
await delay(400);
ok('a file input with no file changes nothing',
   ((await p.locator('#status').textContent())||'')===beforeImport,
   (await p.locator('#status').textContent())||'');

// The guards that stop an edit landing while the example is loading. The page
// disables the controls, so a click cannot reach them - but a dispatched event
// fires the listener anyway, which is exactly the case the guards exist for.
const beforeBusy=(await p.locator('#status').textContent())||'';
await p.route('**/files/balonku/*.mid',async r=>{
  await new Promise(res=>setTimeout(res,1500));
  // The flow un-routes this while the fetch is still in the air, and a route
  // handled by then throws rather than failing the run.
  try{ await r.fulfill({status:404,body:'slow no'}); }catch(e){ /* already continued */ }
});
p.once('dialog',async d=>{await d.accept();});
await p.locator('#loadExample').click();
await p.waitForFunction(()=>document.querySelector('#status').textContent.includes('Loading the Balonku example'),null,{timeout:5000});
await p.locator('#request').evaluate(el=>{el.value='mark beat 3: typed while loading';});
await p.locator('#send').evaluate(el=>el.dispatchEvent(new MouseEvent('click',{bubbles:true})));
try{await p.waitForFunction(b=>document.querySelector('#status').textContent!==b,beforeBusy,{timeout:8000});}
catch(e){throw new Error('a dispatched send while loading was not answered');}
await delay(150);
s=(await p.locator('#status').textContent())||'';
ok('a send dispatched while the example loads is refused, not applied',
   s.includes('Still loading the example; that request was not sent'), s);
const whileBusy=(await p.locator('#status').textContent())||'';
await p.locator('#loadExample').evaluate(el=>el.dispatchEvent(new MouseEvent('click',{bubbles:true})));
await delay(300);
ok('a second load dispatched while loading does nothing',
   ((await p.locator('#status').textContent())||'')===whileBusy,
   (await p.locator('#status').textContent())||'');
await p.unroute('**/files/balonku/*.mid');
// The slow fetch lands after the unroute, so wait for its own answer before
// reading the status again - otherwise the next check reads that change.
await p.waitForFunction(()=>/Could not load the example|Loaded Balonku/.test(document.querySelector('#status').textContent),null,{timeout:15000});

// The plan-apply handler with nothing checked: the button is disabled, and a
// dispatched event is the only way the guard is ever entered.
const beforeApply=(await p.locator('#status').textContent())||'';
await p.locator('#applyPlanBtn').evaluate(el=>el.dispatchEvent(new MouseEvent('click',{bubbles:true})));
await delay(400);
ok('applying with no checked plan does nothing',
   ((await p.locator('#status').textContent())||'')===beforeApply,
   (await p.locator('#status').textContent())||'');

// A download that fails is reported as a failure and leaves the piece alone,
// rather than reading as a load that did nothing.
const overviewBefore=(await p.locator('#overview').textContent())||'';
const beforeFail=(await p.locator('#status').textContent())||'';
await p.route('**/files/balonku/*.mid',r=>r.fulfill({status:404,body:'not here'}));
p.once('dialog',async d=>{await d.accept();});
await p.locator('#loadExample').click();
try{await p.waitForFunction(b=>document.querySelector('#status').textContent!==b,beforeFail,{timeout:15000});}
catch(e){throw new Error('a failed example download was not reported');}
await delay(300);
s=(await p.locator('#status').textContent())||'';
ok('a failed example download is reported with its status', /Could not load the example: download failed: 404/.test(s), s);
ok('a failed example download leaves the piece as it was',
   ((await p.locator('#overview').textContent())||'')===overviewBefore,
   (await p.locator('#overview').textContent())||'');
await p.unroute('**/files/balonku/*.mid');

ok('no page errors',errs.length===0,errs.join('|'));
console.log(results.join('\n'));
await cov.stop(p);
cov.write('commands');
await b.close();if(server)server.kill();
process.exit(results.some(r=>r.startsWith('FAIL'))?1:0);
})().catch(e=>{console.error('HARNESS FAIL',e);if(server)server.kill();process.exit(2)});
