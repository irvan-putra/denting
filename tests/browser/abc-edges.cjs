// ABC in at the edges: every shape the reader handles, pasted as a person
// would paste it.
//
// The reader is bounded on purpose (core/abc-import.js says what it covers and
// what it refuses), and each of these is a text someone could hand it: a tie,
// a chord, a drum staff, a note below the piano, a second tune in the same
// file. The import must either arrive as a piece or be refused by name, and
// never land somewhere in between. One paste per shape, so a shape that stops
// being read - or starts being guessed at - fails here.
const {chromium}=(()=>{try{return require('playwright-core');}catch{try{return require('playwright');}catch{return require('/usr/share/code/resources/app/node_modules/playwright-core');}}})();
const cov=require('./coverage.cjs');
const {spawn}=require('child_process');
const BASE=process.argv[2];
const delay=ms=>new Promise(r=>setTimeout(r,ms));
let server=null;
(async()=>{
if(BASE.includes('127.0.0.1')){server=spawn('python3',['-m','http.server','8153','--bind','127.0.0.1'],{cwd:process.env.HOME+'/denting',stdio:'ignore'});await delay(900);}
const b=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox'],headless:true});
const p=await (await b.newContext({viewport:{width:1200,height:1000}})).newPage();
await cov.start(p);
const errs=[];p.on('pageerror',e=>errs.push(e.message));
const results=[];const ok=(n,c,x='')=>results.push((c?'PASS':'FAIL')+' '+n+(x?' :: '+x:''));
// The status line is cleared before each paste, so two shapes that answer with
// the same sentence are still two answers rather than one read twice.
async function paste(abc){
  await p.evaluate(()=>{document.getElementById('status').textContent='';});
  await p.locator('#abcInput').fill(abc);
  await p.locator('#readAbc').click();
  try{await p.waitForFunction(()=>document.querySelector('#status').textContent!=='',null,{timeout:10000});}
  catch(e){throw new Error('the page did not answer a paste');}
  await delay(120);
  return (await p.locator('#status').textContent())||'';
}
const head='X:1\nM:4/4\nL:1/4\nK:C\n';
const IMPORTED='Imported the pasted ABC';

// [what the shape is, the text, what the page has to say]
const shapes=[
  ['accidentals read as pitches',
   head+'^C _E =F ^G |\n', IMPORTED],
  ['an octave mark up and one down read as pitches',
   "X:1\nM:4/4\nL:1/4\nK:C\nc' C, c C |\n", IMPORTED],
  ['a chord, a rest, and a tie that carries one note over another',
   head+'[CEG]2-[CG]2 z2 [C]2-[CG]4 |\n', IMPORTED],
  ['a tie that only lengthens the same note',
   head+'[C]2-[C]4 C4-C4 |\n', IMPORTED],
  ['a percussion voice is a drum part',
   'X:1\nM:4/4\nL:1/4\nK:C\nV:kit name="kit" clef=perc\nF G A c |\n', IMPORTED],
  ['a voice with no name of its own takes the word after V:',
   head+'V:second\nC D E F |\n', IMPORTED],
  ['two melodic voices take two channels',
   head+'V:one\nC D E F |\nV:two\nG A B c |\n', IMPORTED],
  ['more parts than MIDI has channels is refused, not a page that stops working',
   head+Array.from({length:16},(_,i)=>'V:v'+i+'\nC D |\n').join(''), 'no free MIDI channel'],
  ['a body that starts before any key line',
   'X:1\nT:early\nC D E F |\n', IMPORTED],
  ['barlines glued to the notes',
   head+'C4|D4 E4|F4 |\n', IMPORTED],

  ['a drum position the percussion staff does not have',
   'X:1\nM:4/4\nL:1/4\nK:C\nV:kit clef=perc\ne2 e2 |\n', 'unsupported drum position: e'],
  ['a note below the piano',
   head+'C,,,,,,,,, D |\n', 'pitch out of MIDI range'],
  ['a chord with a note below the piano',
   head+'[C,,,,,,,] D |\n', 'pitch out of MIDI range'],
  ['a length of zero',
   head+'C0 D |\n', 'zero length in token'],
  ['a fractional length',
   head+'C/2 D |\n', 'fractional lengths unsupported'],
  ['a chord left open',
   head+'[CE D |\n', 'unclosed chord'],
  ['a chord with a length written inside it',
   head+'[C4] D |\n', 'unsupported chord contents'],
  ['a chord with nothing in it',
   head+'[] D |\n', 'empty chord'],
  ['a rest that is tied',
   head+'z2- D |\n', 'tied rest unsupported'],
  ['a tie that joins two different pitches',
   head+'[CE]2-[FG]4 |\n', 'tie across different pitches (slur) unsupported'],
  ['a second tune in the same text',
   head+'C D E F |\nX:2\nT:second\nM:4/4\nL:1/4\nK:C\nG A B c |\n', 'multiple tunes per text unsupported'],
  ['a metre that is not a fraction',
   'X:1\nM:C\nL:1/4\nK:C\nC D E F |\n', 'unsupported meter: C'],
  ['a unit length that is not one over n',
   'X:1\nM:4/4\nL:2/4\nK:C\nC D E F |\n', 'unsupported unit length: 2/4'],
  ['a unit length changed in the middle of the tune',
   head+'C D E F |\nL:1/8\n', 'L: change inside body unsupported'],
  ['a tempo that is not a quarter note count',
   'X:1\nM:4/4\nL:1/4\nQ:120\nK:C\nC D E F |\n', 'unsupported tempo: 120'],
  ['a field line after the notes have started',
   head+'C D E F |\nR:reel\n', 'inline field unsupported in body: R:'],
  ['a token too long to quote back whole',
   head+'H'.repeat(80)+' |\n', '...'],
];

await p.goto(BASE+'/?fresh=abc-edges'+Date.now(),{waitUntil:'networkidle'});
for (const [what,text,expected] of shapes) {
  const s=await paste(text);
  ok(what, s.includes(expected), s);
}

ok('no page errors',errs.length===0,errs.join('|'));
console.log(results.join('\n'));
await cov.stop(p);
cov.write('abc-edges');
await b.close();if(server)server.kill();
process.exit(results.some(r=>r.startsWith('FAIL'))?1:0);
})().catch(e=>{console.error('HARNESS FAIL',e);if(server)server.kill();process.exit(2)});
