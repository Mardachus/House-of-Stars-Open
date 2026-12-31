import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {speechGate,speakable,sentences,blendVoice,callCost,createCall,phoneListener,readCallSettings,saveCallSettings,cleanMix,voicePlan,STOCK_VOICES,voiceLabel,callInstructions,putVoice} from '../assets/house-call.js';
import {phonemize} from '../assets/vendor/kokoro/phonemizer.js';
import {PERSON} from '../assets/house-names.js';

test('what the voice reads: no tags, actions, links or emoji, and names said the way you set',async()=>{
  const t=speakable('*pulls you close* Hi there 💛 I’m Siobhan. [[feel: soft]] See https://example.com **now**.\nNext line',[['Siobhan','Shivawn']]);
  assert.equal(t,'Hi there I’m Shivawn. See now. Next line');
  assert.equal(speakable('Siobhans and Siobhan.',[['Siobhan','Shivawn']]),'Siobhans and Shivawn.','whole words only');
  const ph=await phonemize('hello there','en-us');
  assert.ok(ph.join(' ').length>4,'the eSpeak NG phonemizer loads and runs');
  assert.deepEqual(sentences('Oh. Oh! That is it.'),['Oh. Oh! That is it.'],'short bits stay together');
  assert.deepEqual(sentences('This first sentence is long enough to stand on its own here. And so is this second one, which follows it.'),
    ['This first sentence is long enough to stand on its own here.','And so is this second one, which follows it.']);
  assert.match(callInstructions(),new RegExp(PERSON+' is talking with you out loud'));
});

test('voices: the phone’s own by default, any stock Kokoro voice, or a named mix of up to five',()=>{
  const st=new Map();const storage={getItem:k=>st.get(k)??null,setItem:(k,v)=>st.set(k,v)};
  assert.deepEqual(readCallSettings(storage),{voice:'phone',mixes:[],words:'phone',wait:1.2,speed:1,say:[]});
  assert.deepEqual(voicePlan(readCallSettings(storage)),{kind:'phone'});
  assert.equal(Object.keys(STOCK_VOICES).length,28);assert.match(voiceLabel('bm_george'),/George · British/);
  saveCallSettings({voice:'stock:af_heart',wait:9,speed:2},storage);
  assert.deepEqual(voicePlan(readCallSettings(storage)),{kind:'kokoro',key:'af_heart',mix:{af_heart:1},speed:1.3});
  assert.equal(readCallSettings(storage).wait,3);
  saveCallSettings({voice:'stock:not_a_voice'},storage);assert.equal(readCallSettings(storage).voice,'phone');
  const m=cleanMix({name:'Their voice',mix:{am_echo:0.4,bm_george:0.7,nope:1,af_sky:0},speed:0.95});
  assert.deepEqual(m,{name:'Their voice',mix:{am_echo:0.4,bm_george:0.7},speed:0.95});
  assert.equal(cleanMix({name:'',mix:{am_echo:1}}),null);assert.equal(cleanMix({name:'x',mix:{}}),null);
  saveCallSettings({voice:'mix:Their voice',mixes:[m],say:[['Siobhan','Shivawn'],['','x']]},storage);
  const cs=readCallSettings(storage);
  assert.deepEqual(voicePlan(cs),{kind:'kokoro',key:'bm_george',mix:{am_echo:0.4,bm_george:0.7},speed:0.95},'the accent comes from the strongest part');
  assert.deepEqual(cs.say,[['Siobhan','Shivawn']]);
  saveCallSettings({voice:'mix:Gone',mixes:[m]},storage);assert.equal(readCallSettings(storage).voice,'phone','a removed mix falls back to the phone’s voice');
  const a=new Float32Array([1,2]),b=new Float32Array([3,6]);
  assert.deepEqual([...blendVoice([{data:a,w:0.75},{data:b,w:0.25}])],[1.5,3]);
  const k=readFileSync(new URL('../assets/vendor/kokoro/kokoro.js',import.meta.url),'utf8');
  assert.doesNotMatch(k,/from"(?!\.\.?\/)[^"]+"/,'no bare imports in the vendored Kokoro');
  assert.match(k,/from"\.\.\/transformers\/transformers\.min\.js"/);
  assert.match(k,/export\{G as voiceCache,/);
  assert.ok(!existsSync(new URL('../assets/vendor/kokoro/voices/',import.meta.url)),'no voice files of anyone’s own are shipped');
  for(const f of ['LICENSE-espeak-ng-GPL-3.0.txt','LICENSE-kokoro-js.txt','LICENSE-phonemizer.txt'])assert.ok(existsSync(new URL('../assets/vendor/kokoro/'+f,import.meta.url)),f);
  assert.match(readFileSync(new URL('../assets/vendor/README.md',import.meta.url),'utf8'),/GPL-3\.0-or-later[\s\S]*github\.com\/espeak-ng\/espeak-ng/);
});

test('a mix is blended from the stock voices it names, and put under its strongest voice',async()=>{
  const fetched=[];
  const http=async u=>{fetched.push(u);return {ok:true,arrayBuffer:async()=>new Float32Array([u.includes('am_echo')?1:3,0]).buffer};};
  const cache=new Map([['bm_george',new Float32Array([9,9])]]);
  await putVoice(cache,{kind:'kokoro',key:'bm_george',mix:{am_echo:0.25,bm_george:0.75}},http);
  assert.deepEqual(fetched,['https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/voices/am_echo.bin','https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/voices/bm_george.bin']);
  assert.deepEqual([...cache.get('bm_george')],[2.5,0]);
  await putVoice(cache,{kind:'kokoro',key:'af_heart',mix:{af_heart:1}},http);
  assert.equal(cache.size,0,'a stock voice clears any mix, so Kokoro loads the real one');
  await assert.rejects(putVoice(new Map(),{kind:'kokoro',key:'am_echo',mix:{am_echo:0.5,am_onyx:0.5}},async()=>({ok:false})),/did not download/);
});

test('a call goes listen, think, speak, listen; you can talk over them or hang up, and costs are counted',async()=>{
  const said=[],states=[];let listening=0;
  const listener={start(){listening++;},stop(){}};
  let release;const speak={say:(t)=>{said.push(t);return new Promise(r=>{release=r;});},stop(){release?.();}};
  const c=createCall({listener,think:async t=>'You said '+t,speak,onState:s=>states.push(s)});
  c.start();assert.equal(c.state,'listening');
  c.heard('hello');await new Promise(r=>setImmediate(r));
  assert.equal(c.state,'speaking');assert.deepEqual(said,['You said hello']);
  c.interrupt();await new Promise(r=>setImmediate(r));assert.equal(c.state,'listening');assert.equal(listening,2);
  c.hangUp();assert.equal(c.state,'ended');
  await c.heard('ignored');assert.equal(said.length,1);
  assert.deepEqual(states.slice(0,3),['listening','thinking','speaking']);
  assert.equal(callCost({free:true}),0);
  assert.ok(Math.abs(callCost({bytes:40000,price:{input:3,output:15}})-(10000*3+180*15)/1e6)<1e-12);
  assert.equal(callCost({bytes:10,price:null}),null);
  const timers={fns:[],setTimeout(f){this.fns.push(f);return this.fns.length;},clearTimeout(){this.fns=[];}};
  class Rec{start(){Rec.me=this;}stop(){}}
  let turn='';const l=phoneListener({Recognizer:Rec,wait:1,onTurn:t=>{turn=t;},timers});
  assert.ok(l.start());
  Rec.me.onresult({resultIndex:0,results:[Object.assign([{transcript:'come look'}],{isFinal:true})]});
  Rec.me.onresult({resultIndex:1,results:[null,Object.assign([{transcript:'at the dog'}],{isFinal:false})]});
  timers.fns.at(-1)();assert.equal(turn,'come look at the dog');assert.equal(l.on,false);
});

test('the call lives behind one 📞 Call button, and its turns are marked spoken and saved like any message',()=>{
  const chat=readFileSync(new URL('../assets/house-chat.js',import.meta.url),'utf8');
  assert.match(chat,/node\(near,'button','📞 Call',\(\)=>startCall\(\)\)/);
  assert.match(chat,/const draft=SPOKEN_MARK\+'\\n\[Call · spoken aloud\]\\n'\+text;/);
  assert.match(chat,/endCall\(true\);studio\.reset\(\);/,'locking ends a call');
  assert.match(chat,/if\(callOn\)return 'a call is on';/,'free time waits during a call');
  assert.doesNotMatch(chat,/MediaRecorder/);
  const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  assert.match(html,/https:\/\/huggingface\.co\/onnx-community\/Kokoro-82M-v1\.0-ONNX\//);
  assert.match(html,/script-src 'self' 'wasm-unsafe-eval';/);
});

import {cleanWords} from '../assets/house-whisper.js';
test('Whisper is the private choice for your words: a loudness gate finds each turn, and noise is dropped',()=>{
  const st=new Map();const storage={getItem:k=>st.get(k)??null,setItem:(k,v)=>st.set(k,v)};
  saveCallSettings({words:'whisper'},storage);assert.equal(readCallSettings(storage).words,'whisper');
  saveCallSettings({words:'somewhere'},storage);assert.equal(readCallSettings(storage).words,'phone');
  const g=speechGate({wait:0.5,minSpeech:0.3});
  const blk=new Float32Array(1600);// 0.1 s
  for(let i=0;i<20;i++)assert.equal(g.push(-70,blk),null);
  for(let i=0;i<5;i++)g.push(-25,blk);
  let out=null;for(let i=0;i<6&&!out;i++)out=g.push(-70,blk);
  assert.ok(out instanceof Float32Array);assert.ok(out.length>=1600*9);
  for(let i=0;i<20;i++)g.push(-70,blk);g.push(-25,blk);let cough=null;for(let i=0;i<6;i++)cough=cough||g.push(-70,blk);
  assert.equal(cough,null,'a cough is too short to be a turn');
  assert.equal(cleanWords(' [BLANK_AUDIO] '),'');assert.equal(cleanWords('Thank you.'),'');assert.equal(cleanWords('Come look. (laughs)'),'Come look.');
  const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  assert.match(html,/https:\/\/huggingface\.co\/onnx-community\/whisper-tiny\.en\//);
  const chat=readFileSync(new URL('../assets/house-chat.js',import.meta.url),'utf8');
  assert.match(chat,/callListener\?\.close\?\.\(\)/,'hanging up closes the microphone');
});
