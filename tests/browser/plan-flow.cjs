// The manual assistant bridge: a brief out, a plan back in.
//
// No model is built in. The person copies a brief of the piece, pastes it to
// an assistant they already use, and brings the plan JSON back. This drives
// that whole route in the page's own controls - the brief, a plan that is not
// JSON, a plan that says "none", an op that does not exist, a part that does
// not exist, a field of the wrong type, and then plans that apply - and it
// asserts on what the page says it would do, so a plan that stops being
// checked or applied fails here rather than quietly covering less.
const {chromium}=(()=>{try{return require('playwright-core');}catch{try{return require('playwright');}catch{return require('/usr/share/code/resources/app/node_modules/playwright-core');}}})();
const cov=require('./coverage.cjs');
const {spawn}=require('child_process');
const BASE=process.argv[2];
const delay=ms=>new Promise(r=>setTimeout(r,ms));
let server=null;
(async()=>{
if(BASE.includes('127.0.0.1')){server=spawn('python3',['-m','http.server','8143','--bind','127.0.0.1'],{cwd:process.env.HOME+'/denting',stdio:'ignore'});await delay(900);}
const b=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox','--autoplay-policy=no-user-gesture-required'],headless:true});
const p=await (await b.newContext({viewport:{width:1200,height:1000}})).newPage();
await cov.start(p);
const errs=[];p.on('pageerror',e=>errs.push(e.message));
const results=[];const ok=(n,c,x='')=>results.push((c?'PASS':'FAIL')+' '+n+(x?' :: '+x:''));

const status=async()=>((await p.locator('#status').textContent())||'');
// Each answer is read only once the page says something different than it did
// before, so a read that lands early throws instead of asserting on the last
// sentence.
async function answered(before,what){
  try{await p.waitForFunction(b=>document.querySelector('#status').textContent!==b,before,{timeout:8000});}
  catch(e){throw new Error('the page did not answer '+what);}
  await delay(120);
  return status();
}
async function pastePlan(text){
  const before=await status();
  await p.locator('#planInput').fill(text);
  await p.locator('#checkPlan').click();
  return answered(before,'the plan '+text);
}
async function applyPending(){
  const disabled=await p.locator('#applyPlanBtn').isDisabled();
  if(disabled) throw new Error('Apply plan was disabled: there was no checked plan to apply');
  const before=await status();
  await p.locator('#applyPlanBtn').click();
  return answered(before,'Apply plan');
}

await p.goto(BASE+'/?fresh=plan'+Date.now(),{waitUntil:'networkidle'});

// A piece with nothing in it yet. The brief has to say so rather than describe
// parts that are not there, and a plan on an empty piece has to move nothing
// and say what it did.
let emptyBefore=await status();
await p.locator('#request').fill('make it faster');
await p.locator('#askAssistant').click();
let emptyStatus=await answered(emptyBefore,'the brief for an empty piece');
const emptyBrief=await p.locator('#briefOut').inputValue();
ok('the brief of an empty piece says there is no music yet', emptyBrief.includes('- no music yet'), emptyBrief.slice(0,160));
ok('the brief of an empty piece says the purpose was not stated', emptyBrief.includes('- purpose: (not stated)'), emptyBrief.slice(0,160));
let emptyChecked=await pastePlan('{"op":"faster"}');
ok('a faster plan on an empty piece checks from the default 120', emptyChecked.includes('Plan checked')&&(await p.locator('#planPreview').textContent()).includes('was 120'), emptyChecked);
let emptyApplied=await applyPending();
ok('applying it reports the default it came from', /Tempo set to 132 bpm \(was 120\)/.test(emptyApplied), emptyApplied);
await pastePlan('{"op":"transpose","amount":2}');
let emptyTransposed=await applyPending();
ok('a transpose on an empty piece moves nothing', /Transposed 0 notes up 2 semitones/.test(emptyTransposed), emptyTransposed);
await pastePlan('{"op":"louder","fromBeat":0}');
let emptyLouder=await applyPending();
ok('a louder plan over a beat range on an empty piece moves nothing and says where', /Made 0 notes louder/.test(emptyLouder)&&emptyLouder.includes('Aimed at: beats 0'), emptyLouder);
await pastePlan('{"op":"tempo","bpm":90}');
let emptyTempo=await applyPending();
ok('a tempo plan applies on an empty piece', /Tempo set to 90 bpm/.test(emptyTempo), emptyTempo);
// A plan naming a part on a piece that has no parts says so, rather than
// listing an empty set of names.
let emptyTrack=await pastePlan('{"op":"louder","track":"x"}');
ok('a plan naming a part on a piece with no parts says there are none yet',
   /No part named "x"/.test(emptyTrack)&&emptyTrack.includes('none yet'), emptyTrack);

await p.locator('#loadExample').click();
await p.waitForFunction(()=>document.querySelector('#status').textContent.includes('Loaded'),null,{timeout:20000});

// The brief: it refuses to be asked with no request, and carries the request
// and the schema when there is one.
await p.locator('#request').fill('');
let beforeAsk=await status();
await p.locator('#askAssistant').click();
let s=await answered(beforeAsk,'the brief with no request');
ok('the brief asks for a request before it is copied', s.includes('Type your request first'), s);

await p.locator('#request').fill('make the whole piece faster');
beforeAsk=await status();
await p.locator('#askAssistant').click();
s=await answered(beforeAsk,'the brief for the request');
ok('the brief is produced for the request', s.includes('Brief copied')||s.includes('Clipboard was blocked'), s);
const brief=await p.locator('#briefOut').inputValue();
ok('the brief names the request and the schema', brief.includes('My request: make the whole piece faster')&&brief.includes('Reply with ONE JSON object only'), brief.slice(0,120));
ok('the brief lists the parts of the piece', /- parts: /.test(brief), brief.slice(0,200));

// A plan that is not JSON, one that says none, and one whose op does not exist.
s=await pastePlan('the assistant said no');
ok('a plan that is not JSON is refused', s.includes('not JSON denting can read'), s);
s=await pastePlan('{"op":"none"}');
ok('a plan that says none changes nothing and says so', s.includes('The plan says "none"'), s);
s=await pastePlan('{"op":"explode","track":"all"}');
ok('an op that does not exist is named back', s.includes('Unknown op "explode"'), s);
s=await pastePlan('[1,2,3]');
ok('a plan that is not an object is refused', s.includes('not a JSON object'), s);

// The fields each op needs, checked before anything is applied.
s=await pastePlan('{"op":"transpose","amount":0}');
ok('a transpose with no amount is refused', s.includes('transpose needs "amount"'), s);
s=await pastePlan('{"op":"transpose","amount":2,"track":"tuba"}');
ok('a part that does not exist is named with the parts that do', s.includes('No part named "tuba"')&&s.includes('Parts here:'), s);
s=await pastePlan('{"op":"louder","fromBeat":"soon"}');
ok('a beat that is not a number is refused', s.includes('fromBeat must be a number'), s);
s=await pastePlan('{"op":"tempo","bpm":500}');
ok('a tempo out of range is refused', s.includes('tempo needs "bpm"'), s);

// A plan that checks, in JSON wrapped in the assistant's chatter, and then
// applies. The preview has to name the edit before Apply is even enabled.
s=await pastePlan('Sure, here is the plan: {"op":"faster"} Hope that helps.');
ok('a plan inside the assistant\'s words is read', s.includes('Plan checked'), s);
const preview=await p.locator('#planPreview').textContent();
ok('the preview says what the plan would do', /Plan checked\. It would: Tempo set to \d+ bpm/.test(preview), preview);
s=await applyPending();
ok('applying the plan does what the preview said', /Tempo set to \d+ bpm \(was \d+\)/.test(s), s);
const logged=await p.locator('#log').textContent();
ok('the applied plan is in the log as a request', logged.includes('assistant plan')&&logged.includes('Tempo set to'), logged.slice(0,120));

// The other ops, each applied, aimed where the plan says.
s=await pastePlan('{"op":"louder"}');
ok('a louder plan checks', s.includes('Plan checked'), s);
s=await applyPending();
ok('a louder plan makes notes louder', /Made \d+ notes louder/.test(s), s);
s=await pastePlan('{"op":"softer","fromBeat":0,"toBeat":4}');
ok('a softer plan over a beat range names the range', s.includes('Plan checked'), s);
s=await applyPending();
ok('a softer plan makes notes softer and says where', /Made \d+ notes softer/.test(s)&&s.includes('beats 0 to 4'), s);
s=await pastePlan('{"op":"slower"}');
ok('a slower plan checks', s.includes('Plan checked'), s);
s=await applyPending();
ok('a slower plan lowers the tempo', /Tempo set to \d+ bpm/.test(s), s);
s=await pastePlan('{"op":"transpose","amount":3,"track":"all"}');
ok('a transpose plan checks', s.includes('Plan checked'), s);
s=await applyPending();
ok('a transpose plan moves notes three semitones up', /Transposed \d+ notes up 3 semitones/.test(s), s);

// A plan typed after a checked one is a new plan, so Apply goes back to off.
await p.locator('#planInput').fill('{"op":"faster"}');
await delay(150);
ok('editing the plan turns Apply off again', await p.locator('#applyPlanBtn').isDisabled());

// A plan that names a part the piece does not have is refused by name, and the
// refusal lists the parts that are there, so a person can see the typo.
let missingPart=await pastePlan('{"op":"louder","track":"no such part"}');
ok('a plan naming a part that is not there is refused, and lists the parts',
   /No part named "no such part"/.test(missingPart)&&missingPart.includes('Parts here'), missingPart);

// A beat that is not a number is refused rather than coerced.
let badBeat=await pastePlan('{"op":"louder","fromBeat":"soon"}');
ok('a plan with a beat that is not a number is refused',
   /fromBeat must be a number or null/.test(badBeat), badBeat);

// A part with no name of its own: an imported file can carry one, and the plan
// refusals have to name it rather than show an empty string.
const path=require('path');
await p.locator('#import').setInputFiles(path.resolve('tests/fixtures/zero-length-note.mid'));
await p.waitForFunction(()=>/Imported zero-length-note\.mid/.test(document.querySelector('#status').textContent),null,{timeout:15000});
const untitledOverview=await p.locator('#overview').textContent();
ok('an imported part with no name is shown as untitled', untitledOverview.includes('(untitled)'), untitledOverview);
// The brief of a piece whose only part has no name: it names the part as
// (untitled) rather than leaving a blank where a name should be.
await p.locator('#request').fill('make it louder');
await p.locator('#askAssistant').click();
await delay(400);
const untitledBrief=await p.locator('#briefOut').inputValue();
ok('the brief names an unnamed part as (untitled)', untitledBrief.includes('(untitled)'), untitledBrief.slice(0,200));

let untitledPlan=await pastePlan('{"op":"louder","track":"x"}');
ok('a plan refusal on an unnamed part lists it as untitled, not as an empty name',
   /No part named "x"/.test(untitledPlan)&&untitledPlan.includes('(untitled)'), untitledPlan);

// A plan that aims at the unnamed part by its empty name: the aim is real, and
// the line that reports it has to name the part something.
await pastePlan('{"op":"louder","track":""}');
const unnamedAim=await p.locator('#planPreview').textContent();
ok('a plan can aim at an unnamed part and the report names it by number',
   /Aimed at: track 1\./.test(unnamedAim), unnamedAim);

// And the typed refusal that lists the parts here has to name it too.
await p.locator('#request').fill('only the kazoo');
await p.locator('#send').click();
await delay(400);
const onlyThe=await status();
ok('a part that is not here is refused and the list names the unnamed one',
   /There is no "kazoo" part here/.test(onlyThe)&&onlyThe.includes('(untitled)'), onlyThe);

ok('no page errors',errs.length===0,errs.join('|'));
console.log(results.join('\n'));
await cov.stop(p);
cov.write('plan-flow');
await b.close();if(server)server.kill();
process.exit(results.some(r=>r.startsWith('FAIL'))?1:0);
})().catch(e=>{console.error('HARNESS FAIL',e);if(server)server.kill();process.exit(2)});
