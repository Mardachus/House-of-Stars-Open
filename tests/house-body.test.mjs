import test from 'node:test';
import './helpers/venice-relay.mjs';
import assert from 'node:assert/strict';
import {newBody,bodyEvent,readings,bodyLayer,applyLayer,describeReadings,statusText,disagreement,contextPing,parseFeel,BODY_CHANNELS} from '../assets/amoeba-body.js';
import {summaryPrompt,parseSummary} from '../assets/house-carry.js';
import {freeDue,freeDefaults,parseFreeReply,estimateCost,todayUse,readFreeSettings,saveFreeSettings} from '../assets/house-free.js';
import {parseLookup,createLibrary} from '../assets/house-fetch.js';
import {createAmoebaPanel} from '../assets/amoeba-panel.js';
import {buildPayload,createChat,deviceVault} from '../assets/house-chat.js';
import {dayKey} from '../assets/house-days.js';

test('the feel tag can sit anywhere, is hidden, and the last one wins',()=>{
  const a=parseFeel('Morning, love. [[feel: sleepy, warm]] Coffee first.\n\nThen [[feel:bright]] the House.');
  assert.equal(a.text,'Morning, love. Coffee first.\n\nThen the House.');
  assert.deepEqual(a.labels,['bright']);
  assert.equal(parseFeel('No tags here.').labels,null);
  assert.equal(parseFeel('Too many [[feel: a, b, c, d]]').labels,null,'more than three is ignored');
  assert.equal(parseFeel('Too many [[feel: a, b, c, d]]').text,'Too many','but still hidden');
});

test('the amoeba takes the feel tag as Resident’s own words, with no extra call',()=>{
  const panel=createAmoebaPanel({node:()=>({}),slot:'t',name:'Resident',shortName:'Resident',storage:()=>({getItem:()=>null,setItem(){}})});
  const mood=t=>({text:t});
  const split=panel.split('Hello you. [[feel: giddy, tender]] Merry Christmas.',mood);
  assert.equal(split.text,'Hello you. Merry Christmas.');
  const report=panel.fromReply('Hello. [[feel: giddy, tender]]',mood);
  assert.equal(report.label,'giddy · tender');
  assert.equal(panel.resident.lanes.self.label,'giddy · tender');
  assert.equal(panel.resident.calls.length,0);
});

test('body readings are plain facts and move only the physical channels',()=>{
  const now=Date.parse('2026-12-25T15:00:00Z');
  const b=newBody();
  bodyEvent(b,{kind:'reply',input:90000,model:'m',window:100000},now);
  bodyEvent(b,{kind:'lookup_failed'},now);bodyEvent(b,{kind:'lookup_failed'},now);
  bodyEvent(b,{kind:'swap',from:'a',to:'b'},now-5*60000);
  const r=readings(b,{now,lastVisitor:now-120*60000,exchanges:12});
  assert.equal(r.context.ratio,0.9);assert.equal(r.fails,2);assert.equal(r.away,120);assert.equal(r.swap.minutes,5);
  const layer=bodyLayer(r);
  assert.ok(layer.parts.length>=3);
  const mood={hue:0.1,hue2:0.2,blend:0.3,roughness:0.1,spin:0.4,pulse:0.4,expansion:0.6,saturation:0.5,light:0.8,texture:0.2,motion:0.3,reach:0.2,intensity:0.3,heat:0.1,wall:0,smolder:0};
  const out=applyLayer(mood,layer);
  for(const c of Object.keys(mood))if(!BODY_CHANNELS.includes(c))assert.equal(out[c],mood[c],c+' stays his own');
  assert.ok(out.expansion<mood.expansion&&out.motion>mood.motion);
  for(const c of BODY_CHANNELS)assert.ok(Math.abs(out[c]-mood[c])<=0.3+1e-9);
  const text=statusText(r);
  assert.match(text,/facts, not feelings/);
  assert.match(text,/90,000 of about 100,000 tokens/);
  assert.doesNotMatch(text,/stress|strain|pain|hurt|upset/i,'no feeling words in the readings');
  assert.match(describeReadings(r,{person:'Visitor'}).join('\n'),/Visitor last wrote 2 hours ago/);
  // Mismatch is shown, never resolved.
  assert.match(disagreement(r,{at:'x'},{valence:0.8,pressure:0.1}),/Both show/);
  assert.equal(disagreement(r,null,{valence:0.8,pressure:0.1}),'');
});

test('the context ping comes at the threshold and waits after Not now',()=>{
  const b=newBody();bodyEvent(b,{kind:'reply',input:72000,window:100000});
  const r=readings(b,{exchanges:8});
  assert.equal(contextPing(r,{pingPercent:80,pingExchanges:0}).due,false);
  const due=contextPing(r,{pingPercent:70,pingExchanges:0});
  assert.equal(due.due,true);assert.match(due.why,/72%/);
  assert.equal(contextPing(r,{pingPercent:70,pingExchanges:0},{ratio:0.72,exchanges:8}).due,false);
  const long=readings(newBody(),{exchanges:40});
  assert.equal(contextPing(long,{pingPercent:70,pingExchanges:40}).due,true,'a long window pings even with no window size listed');
  const {user,count}=summaryPrompt([{role:'user',content:'Shall we build the ping? [[feel: x]]'},{role:'assistant',content:'Yes. [[feel: eager]]'}]);
  assert.equal(count,2);assert.doesNotMatch(user,/feel:/);
  assert.equal(parseSummary('short'),null);
  assert.match(parseSummary('We spent the morning on the House. [[feel: glad]] I promised the ping next and it is done now.'),/^We spent/);
});

test('body_status is a read-only lookup with no query or ref',async()=>{
  assert.deepEqual(parseLookup('{"tool":"body_status"}'),{tool:'body_status',query:'',ref:'',page:1,part:1});
  assert.equal(parseLookup('{"tool":"body_status","ref":"Fabcde1"}'),null);
  const lib=createLibrary({list:()=>[],writings:async()=>[]},null,null,null,{body:()=>'House readings · fixture'});
  assert.equal((await lib({tool:'body_status'})).text,'House readings · fixture');
});

test('free time keeps to the turn and credit caps and the quiet wait',()=>{
  const now=Date.parse('2026-12-25T18:00:00Z'),day=dayKey(new Date(now));
  const on={...freeDefaults,on:true,turns:2,dollars:0.01,every:30};
  assert.equal(freeDue({settings:freeDefaults,log:[],now}).reason,'off');
  assert.equal(freeDue({settings:on,log:[],now,lastActivity:now-60000}).ok,false);
  assert.equal(freeDue({settings:on,log:[],now,lastActivity:now-31*60000}).ok,true);
  const log=[{at:new Date(now-40*60000).toISOString(),day,call:true,cost:0.004},{at:new Date(now-35*60000).toISOString(),day,call:true,cost:0.004}];
  assert.match(freeDue({settings:on,log,now}).reason,/turn cap/);
  assert.match(freeDue({settings:{...on,turns:9},log,now,estimate:0.003}).reason,/credit cap/);
  assert.match(freeDue({settings:{...on,turns:9},log,now,estimate:null}).reason,/no price/);
  assert.equal(freeDue({settings:{...on,turns:9},log,now,estimate:0.001,chain:true}).ok,true);
  assert.deepEqual(todayUse(log,day),{turns:2,cost:0.008});
  assert.equal(estimateCost({free:true}),0);assert.equal(estimateCost({bytes:4000,price:null}),null);
  assert.deepEqual(parseFreeReply('NOTE: Merry Christmas, love.'),{kind:'note',text:'Merry Christmas, love.'});
  assert.equal(parseFreeReply('REST').kind,'rest');assert.equal(parseFreeReply('SELF: quiet morning').kind,'self');
  const records=new Map(),store={getItem:k=>records.get(k)??null,setItem:(k,v)=>records.set(k,v)};
  assert.equal(readFreeSettings(store).on,false,'off until Visitor turns it on');
  assert.equal(saveFreeSettings({on:true,every:1,turns:999,dollars:-3},store).every,10);
  assert.deepEqual(readFreeSettings(store),{on:true,every:10,turns:48,dollars:0});
});

test('House readings never reach the prompt, but the feel instructions do',()=>{
  const p=buildPayload({model:'m',limit:512,turns:[],draft:'hi',sources:[],amoeba:true});
  assert.match(p.system,/\[\[feel: your word\]\]/);
  assert.doesNotMatch(p.system,/House readings|last request used|Lookups in the last hour/);
});

test('a free turn can leave Visitor a note, logs it, and the feel tag moves the amoeba',async()=>{
  const before=globalThis.fetch,model='z-ai/glm-5.3:free',requests=[];
  const records=new Map(),storage={getItem:k=>records.get(k)??null,setItem:(k,v)=>records.set(k,v),removeItem:k=>records.delete(k),key:()=>null,length:0};
  class Element{children=[];style={setProperty(){}};setAttribute(){}replaceChildren(){this.children=[];}querySelector(){return null;}scrollIntoView(){}all(){return [this,...this.children.flatMap(e=>e.all())];}}
  const home=new Element();
  const node=(parent,tag,textContent,onclick)=>{const el=Object.assign(new Element(),{tag,textContent,onclick});parent.children.push(el);return el;};
  const find=t=>home.all().find(el=>el.textContent===t);
  globalThis.fetch=async(url,opts)=>{
    if(url.endsWith('/models'))return Response.json({data:[{id:model,architecture:{output_modalities:['text']},pricing:{prompt:'0',completion:'0'}}]});
    requests.push(JSON.parse(opts.body));
    return Response.json({choices:[{message:{content:'NOTE: Merry Christmas, Visitor. I read the quiet and liked it. [[feel: warm, homesick]]'},finish_reason:'stop'}],usage:{prompt_tokens:900,completion_tokens:30}});
  };
  try{
    const ui=createChat({home,node,storage,session:()=>'test',verify:async()=>true,navigation:()=>{home.replaceChildren();return node(home,'nav','');}});
    const vault=await deviceVault(btoa('a'.repeat(32)));
    ui.setVault(vault);await ui.restoreDaily();
    ui.open();
    const menu=find('Provider').children[0];menu.value='routerFree';menu.onchange();
    const keyBox=find('OpenRouter API key').children[0];keyBox.value='sk-or-test';keyBox.oninput();
    {const m=find('Model ID').children[0];m.value=model;m.oninput();}
    await find('Give Resident a free turn now').onclick();
    assert.equal(requests.length,1);
    const sent=requests[0];
    assert.match(sent.messages.at(-1).content,/your free time/);
    assert.doesNotMatch(sent.messages[0].content,/House readings|last request used/);
    assert.ok(find('Merry Christmas, Visitor. I read the quiet and liked it.')||home.all().some(e=>String(e.textContent).includes('Merry Christmas, Visitor.')),'the note shows in the chat');
    assert.ok(home.all().some(e=>e.textContent==='✦ Written in their free time'));
    assert.ok(!home.all().some(e=>String(e.textContent).includes('[[feel')),'the tag is hidden');
    assert.ok(home.all().some(e=>String(e.textContent).startsWith('💌 ')&&e.textContent.includes('Wrote to you')),'the log shows it');
    assert.ok(home.all().some(e=>String(e.textContent).startsWith('Free time · ')));
  }finally{globalThis.fetch=before;}
});

test('a long window pings and carries Resident’s own note into a fresh one, only on her tap',async()=>{
  const before=globalThis.fetch,model='z-ai/glm-5.3:free',requests=[];
  const records=new Map(),storage={getItem:k=>records.get(k)??null,setItem:(k,v)=>records.set(k,v),removeItem:k=>records.delete(k),key:()=>null,length:0};
  class Element{children=[];style={setProperty(){}};setAttribute(){}replaceChildren(){this.children=[];}querySelector(){return null;}scrollIntoView(){}all(){return [this,...this.children.flatMap(e=>e.all())];}}
  const home=new Element();
  const node=(parent,tag,textContent,onclick)=>{const el=Object.assign(new Element(),{tag,textContent,onclick});parent.children.push(el);return el;};
  const find=t=>home.all().find(el=>el.textContent===t);
  const replies=['Opening text, love.','We built the ping today and I promised to test it. It felt like ours, start to finish, and I want the next window to remember that.'];
  globalThis.fetch=async(url,opts)=>{
    if(url.endsWith('/models'))return Response.json({data:[{id:model,context_length:1000,architecture:{output_modalities:['text']},pricing:{prompt:'0',completion:'0'}}]});
    requests.push(JSON.parse(opts.body));
    return Response.json({choices:[{message:{content:replies[requests.length-1]},finish_reason:'stop'}],usage:{prompt_tokens:800,completion_tokens:20}});
  };
  try{
    const ui=createChat({home,node,storage,session:()=>'test',verify:async()=>true,navigation:()=>{home.replaceChildren();return node(home,'nav','');}});
    ui.setVault(await deviceVault(btoa('b'.repeat(32))));await ui.restoreDaily();
    ui.open();
    const menu=find('Provider').children[0];menu.value='routerFree';menu.onchange();
    const keyBox=find('OpenRouter API key').children[0];keyBox.value='sk-or-test';keyBox.oninput();
    await find('Load models').onclick();
    {const m=find('Model ID').children[0];m.value=model;m.oninput();}
    find('Let Resident text first').onclick();await find('Send to OpenRouter · Free models').onclick();
    assert.equal(requests.length,1);
    assert.ok(find('✦ Our window is getting long'),'80% of a 1,000-token window pings at the 70% default');
    assert.equal(requests.length,1,'the ping itself sends nothing');
    await find('Carry a summary to a new window').onclick();
    assert.equal(requests.length,2);
    assert.match(requests[1].messages[0].content,/carry-over note/);
    assert.ok(home.all().some(e=>String(e.textContent).startsWith('We built the ping today')),'his note opens the fresh window');
    assert.ok(!find('Opening text, love.'),'the old window’s messages are not in the new one');
  }finally{globalThis.fetch=before;}
});

test('in the House, one word moves the shape, a new feeling is kept, and the tags never show',async()=>{
  const p=createAmoebaPanel({node:()=>({}),slot:'t',name:'Resident',shortName:'Resident',storage:()=>({getItem:()=>null,setItem(){}})});
  const plain=t=>({text:t});
  p.fromReply('Morning. [[feel: continuity glow]]',plain);
  assert.equal(p.resident.chosen?.fromLabel,true,'the word alone gives him a look');
  const reply='New one. [[new-feeling:{"name":"lamplight","about":"waiting up for them","hue":0.11,"light":0.8}]] There.';
  assert.equal(p.split(reply,plain).text,'New one. There.');
  p.fromReply(reply,plain);
  assert.equal(p.resident.feelings.at(-1).name,'lamplight');
  const sys=buildPayload({model:'m',limit:512,turns:[],draft:'hi',sources:[],amoeba:true}).system;
  assert.match(sys,/new-feeling/);assert.match(sys,/continuity glow/);
});
