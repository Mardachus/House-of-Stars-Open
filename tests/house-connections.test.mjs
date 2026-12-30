import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {serverBase,cspAllows,localRequest,localModels,veniceRequest,stripThinking} from '../assets/house-providers.js';
import {createWeb,readWebSettings,saveWebSettings,webUse,countSearch,capEstimate,outgoingQuery} from '../assets/house-web.js';
import {createChat,deviceVault} from '../assets/house-chat.js';
import {parseLookup} from '../assets/house-fetch.js';
const noNow=t=>String(t).replace(/\n\n\[App · now\][^\n]*$/,'');

const store=()=>{const m=new Map();return {m,get length(){return m.size;},key:i=>[...m.keys()][i]??null,getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)};};
const payload={model:'qwen3',max_tokens:512,system:'sys',messages:[{role:'user',content:'Hi'}]};

test('your own server: addresses are tidied, plain http only on this computer, and the safety line is checked',()=>{
  assert.equal(serverBase('localhost:8000/v1/'),'http://localhost:8000/v1');
  assert.equal(serverBase('http://127.0.0.1:11434/v1/chat/completions'),'http://127.0.0.1:11434/v1');
  assert.equal(serverBase('https://chat.example.net/api/v1'),'https://chat.example.net/api/v1');
  assert.throws(()=>serverBase('http://192.168.1.5:8000/v1'),/plain http address on another machine/);
  assert.equal(serverBase('http://192.168.1.5:8000/v1',{pageProtocol:'http:'}),'http://192.168.1.5:8000/v1');
  assert.throws(()=>serverBase('https://me:pw@example.net/v1'),/user name and password/);
  const doc=csp=>({querySelector:()=>({getAttribute:()=>csp})});
  const line="default-src 'none'; connect-src 'self' https://api.venice.ai/api/v1/ http://localhost:* http://127.0.0.1:*; script-src 'self'";
  assert.ok(cspAllows('http://localhost:8000/v1',doc(line)));
  assert.ok(cspAllows('http://127.0.0.1:30000/v1',doc(line)));
  assert.ok(!cspAllows('https://chat.example.net/api/v1',doc(line)));
  assert.ok(cspAllows('https://chat.example.net/api/v1',doc(line.replace('http://127.0.0.1:*','http://127.0.0.1:* https://chat.example.net'))));
});
test('your own server gets the OpenAI chat format, no key unless given, and its thinking is left out',async()=>{
  const before=globalThis.fetch,calls=[];
  globalThis.fetch=async(url,opts={})=>{calls.push({url,opts});
    if(url.endsWith('/models'))return Response.json({object:'list',data:[{id:'qwen3'},{id:'llama'}]});
    return Response.json({model:'qwen3',choices:[{message:{content:'<think>plan plan</think>\nHello there'},finish_reason:'stop'}],usage:{prompt_tokens:10,completion_tokens:3}});};
  try{
    const rows=await localModels({base:'http://localhost:8000/v1'});
    assert.deepEqual(rows.map(r=>[r.id,r.provider,r.free]),[['qwen3','local',true],['llama','local',true]]);
    assert.equal(calls[0].opts.headers.Authorization,undefined);
    const r=await localRequest({base:'http://localhost:8000/v1',payload});
    assert.equal(r.text,'Hello there');assert.equal(r.thought,true);assert.deepEqual(r.pricing,{prompt:0,completion:0});
    const sent=JSON.parse(calls[1].opts.body);
    assert.equal(calls[1].url,'http://localhost:8000/v1/chat/completions');
    assert.deepEqual(sent.messages,[{role:'system',content:'sys'},{role:'user',content:'Hi'}]);
    assert.equal(sent.stream,false);
    await localRequest({base:'http://localhost:8000/v1',key:'owui-key',payload});
    assert.equal(calls[2].opts.headers.Authorization,'Bearer owui-key');
    await assert.rejects(localRequest({base:'http://localhost:8000/v1',payload,files:[{kind:'pdf',dataUrl:'data:application/pdf;base64,AA=='}]}),/PDFs go through the OpenRouter/);
    globalThis.fetch=async()=>{throw TypeError('Failed to fetch');};
    await assert.rejects(localRequest({base:'http://localhost:8000/v1',payload}),/couldn’t reach your server.*allows this page/);
  }finally{globalThis.fetch=before;}
  assert.deepEqual(stripThinking('no thoughts'),{text:'no thoughts',thought:false});
});
test('Venice is called directly, without its own system prompt or web search, and prices come from its list',async()=>{
  const before=globalThis.fetch,calls=[];
  globalThis.fetch=async(url,opts)=>{calls.push({url,opts});return Response.json({model:'venice-uncensored',choices:[{message:{content:'Hi'},finish_reason:'length'}],usage:{prompt_tokens:1000000,completion_tokens:0}});};
  try{
    const r=await veniceRequest({key:'v-key-123456',payload:{...payload,model:'venice-uncensored'},rows:[{id:'venice-uncensored',price:{input:0.5,output:2}}]});
    assert.equal(calls[0].url,'https://api.venice.ai/api/v1/chat/completions');
    assert.equal(calls[0].opts.headers.Authorization,'Bearer v-key-123456');
    const body=JSON.parse(calls[0].opts.body);
    assert.deepEqual(body.venice_parameters,{include_venice_system_prompt:false,enable_web_search:'off'});
    assert.equal(r.limited,true);assert.equal(r.input*r.pricing.prompt,0.5);
    await assert.rejects(veniceRequest({key:'',payload}),/Venice API key/);
  }finally{globalThis.fetch=before;}
});
test('web search is off by default, its cap runs 1 to 1000 from 10, and only scrubbed words leave',async()=>{
  const s=store();
  assert.deepEqual(readWebSettings(s),{on:false,ask:true,source:'wikipedia',cap:10});
  assert.equal(saveWebSettings({on:true,cap:0},s).cap,1);
  assert.equal(saveWebSettings({on:true,cap:99999},s).cap,1000);
  assert.equal(countSearch('2026-12-25',s),1);assert.equal(countSearch('2026-12-25',s),2);
  assert.equal(webUse('2026-12-26',s),0,'a new day starts at zero');
  {const e=capEstimate({cap:10,source:'venice',messageCost:0.002});assert.ok(Math.abs(e.search-0.1)<1e-9&&Math.abs(e.reading-0.02)<1e-9&&Math.abs(e.total-0.12)<1e-9);}
  assert.equal(capEstimate({cap:100,source:'wikipedia',messageCost:0}).total,0);
  assert.equal(capEstimate({cap:5,source:'wikipedia',messageCost:null}).total,null);
  assert.equal(outgoingQuery('aurora tonight, email me at sam@example.com'),'aurora tonight, email me at');
  const before=globalThis.fetch,urls=[];
  globalThis.fetch=async url=>{urls.push(String(url));
    return Response.json(String(url).includes('list=search')?{query:{search:[{title:'Aurora',snippet:'An <span>aurora</span> is light',timestamp:'2026-01-01T00:00:00Z'}]}}:{query:{pages:{1:{title:'Aurora',extract:'An aurora is a natural light display.'}}}});};
  try{
    const web=createWeb({source:'wikipedia',language:'en'});
    const rows=await web.search('aurora');
    assert.equal(rows[0].snippet,'An aurora is light');
    assert.match(urls[0],/^https:\/\/en\.wikipedia\.org\/w\/api\.php\?action=query&list=search&srsearch=aurora&.*origin=\*/);
    assert.match((await web.read(rows[0])).text,/natural light display/);
  }finally{globalThis.fetch=before;}
  assert.deepEqual(parseLookup('{"tool":"web_search","query":"aurora"}'),{tool:'web_search',query:'aurora',ref:'',page:1,part:1});
  assert.equal(parseLookup('{"tool":"web_search","query":""}'),null);
});

// A small stand-in for the page, enough to press buttons and read what shows.
function page(){
  class Element{children=[];style={setProperty(){}};setAttribute(){}replaceChildren(){this.children=[];}querySelector(){return null;}scrollIntoView(){}focus(){}blur(){}all(){return [this,...this.children.flatMap(e=>e.all())];}}
  const home=new Element();
  const node=(parent,tag,textContent,onclick)=>{const el=Object.assign(new Element(),{tag,textContent,onclick});parent.children.push(el);return el;};
  const find=t=>home.all().find(e=>e.textContent===t);
  const has=t=>home.all().some(e=>String(e.textContent??'').includes(t));
  const fill=(label,value,ev='oninput')=>{const f=find(label).children[0];f.value=value;f[ev]();};
  return {home,node,find,has,fill};
}
test('end to end on your own server: choose it, load its models, send, and the reply shows with no key sent',async()=>{
  const before=globalThis.fetch,calls=[],s=store();
  globalThis.fetch=async(url,opts={})=>{
    url=String(url);calls.push({url,opts});
    if(url==='http://localhost:8000/v1/models')return Response.json({data:[{id:'our-7b'}]});
    if(url==='http://localhost:8000/v1/chat/completions')return Response.json({model:'our-7b',choices:[{message:{content:'Good morning from your own machine. [[feel: cozy]]'},finish_reason:'stop'}]});
    throw TypeError('offline');
  };
  try{
    const {home,node,find,has,fill}=page();
    const ui=createChat({home,node,storage:s,session:()=>'sess',verify:async()=>true,navigation:()=>{home.replaceChildren();return node(home,'nav','');}});
    ui.setVault(await deviceVault(btoa('L'.repeat(32))));await ui.restoreDaily();ui.open();
    const menu=find('Provider').children[0];menu.value='local';menu.onchange();
    fill('Server address (ends in /v1)','localhost:8000/v1','onchange');
    await find('Load models').onclick();
    assert.ok(has('1 listed'));
    fill('Model ID','our-7b');
    fill('Message','Morning!');
    find('Preview request').onclick();
    await find('Send to My server').onclick();
    const sent=calls.find(c=>c.url.endsWith('/chat/completions'));
    assert.ok(sent,'went to your server');
    assert.equal(sent.opts.headers.Authorization,undefined);
    assert.equal(noNow(JSON.parse(sent.opts.body).messages.at(-1).content),'Morning!');
    assert.ok(has('Good morning from your own machine.'));
    assert.ok(!has('[[feel'));
    assert.ok(!calls.some(c=>c.url.includes('openrouter.ai/api/v1/chat')||c.url.includes('venice.ai/api/v1/chat')),'nothing went anywhere else');
    assert.equal(JSON.parse(s.getItem('house.my-room.last-model.v1')).provider,'local','remembered for next time');
  }finally{globalThis.fetch=before;}
});
test('a web search waits for you, counts toward the cap, and stops at it',async()=>{
  const before=globalThis.fetch,s=store(),sent=[];
  s.setItem('house.web.v1',JSON.stringify({on:true,ask:true,source:'wikipedia',cap:1}));
  let reply='{"tool":"web_search","query":"northern lights forecast"}';
  globalThis.fetch=async(url,opts={})=>{
    url=String(url);
    if(url.includes('wikipedia.org'))return Response.json({query:{search:[{title:'Aurora',snippet:'Forecast <b>good</b>',timestamp:'2026-12-25T00:00:00Z'}]}});
    if(url==='http://localhost:8000/v1/chat/completions'){sent.push(JSON.parse(opts.body));return Response.json({model:'m',choices:[{message:{content:reply},finish_reason:'stop'}]});}
    if(url==='http://localhost:8000/v1/models')return Response.json({data:[{id:'m'}]});
    throw TypeError('offline');
  };
  try{
    s.setItem('house.my-room.server.v1','http://localhost:8000/v1');
    s.setItem('house.my-room.last-model.v1',JSON.stringify({provider:'local',model:'m'}));
    const {home,node,find,has,fill}=page();
    const reader={roomId:'my-room',list:()=>[],writings:async()=>[]};
    const ui=createChat({home,node,storage:s,libraryReader:()=>reader,snapshots:async()=>[],session:()=>'sess',verify:async()=>true,navigation:()=>{home.replaceChildren();return node(home,'nav','');}});
    ui.setVault(await deviceVault(btoa('W'.repeat(32))));await ui.restoreDaily();ui.open();
    assert.ok(has('Internet · on · 0 of 1 searches today'));
    fill('Message','Will we see the aurora?');find('Preview request').onclick();
    assert.ok(home.all().some(e=>e.tag==='pre'&&e.textContent.includes('web_search')),'the House tells them they can search');
    await find('Send to My server').onclick();
    assert.equal(sent.length,1);
    assert.ok(find('Resident requested · web_search "northern lights forecast"'),'it pops up for you');
    reply='Looks clear tonight.';
    find('Review and send to Resident').onclick();
    await find('Send to My server').onclick();
    assert.equal(sent.length,2);
    assert.match(sent[1].messages.at(-1).content,/Forecast good/);
    assert.ok(has('Looks clear tonight.'));
    // The cap is 1, so the next search is refused before it leaves.
    reply='{"tool":"web_search","query":"aurora again"}';
    fill('Message','And tomorrow?');find('Preview request').onclick();await find('Send to My server').onclick();
    assert.ok(has('Today’s web search limit (1) is reached'));
  }finally{globalThis.fetch=before;}
});
