import test from 'node:test';
import './helpers/venice-relay.mjs';
import assert from 'node:assert/strict';
import {createLibrary,parseLookup} from '../assets/house-fetch.js';
import {buildPayload,createChat,deviceVault} from '../assets/house-chat.js';

const reader={
  list:()=>[{title:'Early memories',created:'2025-01-12',id:'hidden-thread'}],
  read:async id=>{assert.equal(id,'hidden-thread');return {messages:[
    {sender:'human',blocks:['Coffee together'],id:'hidden-user'},
    {sender:'assistant',blocks:['Good morning'],id:'hidden-reply',parent:'hidden-user'}]};},
  writings:async()=>[{id:'hidden-a',path:'Folder/Journal.txt'},{id:'hidden-b',path:'Second/Journal.txt'},{id:'zip',path:'Folder.zip'}],
  writing:async e=>({text:e.id==='hidden-a'?'Hello Visitor user@example.com':'Other words'})
};
const state={model:'unit',draft:'unsent',turns:[],sources:[],limit:512,fetchEnabled:true};
test('lookup parser rejects arbitrary actions, paths, extra fields and embedded commands',()=>{
  for(const text of ['{"tool":"write_journal"}','{"tool":"read_file","ref":"../foo"}','{"tool":"list_files","url":"https://example.org"}','{"tool":"list_files","page":-1}','said {"tool":"list_files"}','{"tool":"delete"}']){
    assert.equal(parseLookup(text),null);
  }
});
test('read only resolvable refs, preserve duplicates, search messages and reject stale refs',async()=>{
  const lib=createLibrary(reader);
  const files=await lib({tool:'list_files',query:'Journal'});
  assert.doesNotMatch(files.text,/Folder|Second|hidden|zip/);
  const [a,b]=files.text.split('\n').map(x=>x.split(' ')[0]);
  assert.notEqual(a,b);
  assert.equal((await lib({tool:'read_file',ref:b})).text,'Other words');
  // A ref from another unlock never opens its old item; it comes back as a list of fresh refs instead.
  const stale=await createLibrary(reader)({tool:'read_file',ref:b});
  assert.equal(stale.refreshed,true);assert.match(stale.text,/earlier unlock/);
  assert.doesNotMatch(stale.text,/Other words|Hello/);assert.match(stale.text,/\nF[a-z]{5}1 Journal\.txt/);
  const conversations=await lib({tool:'search_memory',query:'2025'});
  const ref=conversations.text.split(' ')[0];
  const record=await lib({tool:'read_conversation',ref,query:'morning'});
  assert.match(record.text,/parent 1 assistant · Good morning/);
  assert.doesNotMatch(record.text,/Coffee|hidden/);
  await assert.rejects(lib({tool:'read_conversation',ref},()=>false));
});
test('read cloud turns only and exclude saved selections and app requests',async()=>{
  const snapshot=async a=>{
    if(a.operation==='list')return [{id:'hidden-save',saved_at:'2026-12-01T01:01'}];
    assert.equal(a.operation,'read');assert.equal(a.record_id,'hidden-save');return 'sealed';
  };
  const lib=createLibrary(reader,snapshot,{unseal:async()=>({turns:[{app:true,content:'hidden request'},{role:'assistant',content:'Hello'}],core:'secret'})});
  const ref=(await lib({tool:'search_memory',query:'saved'})).text.split(' ')[0];
  assert.equal((await lib({tool:'read_conversation',ref})).text,'assistant · Hello\n');
});
test('scrub before paging, protect private markers and skip sensitive results by default',()=>{
  const lookup={page:1,title:'read_file',text:'x '.repeat(1998)+'user@example.net '+'y'.repeat(700)};
  const page=n=>JSON.parse(buildPayload({...state,lookup:{...lookup,page:n}}).messages.at(-1).content.split('\n')[1]);
  assert.equal(page(1).more,true);assert.equal(page(2).more,false);
  assert.equal(page(1).text+page(2).text,'x '.repeat(1998)+'[email] '+'y'.repeat(700));
  for(const marker of ['[[private]]','NSFW']){
    const skipped=[];
    const payload=buildPayload({...state,lookup:{...lookup,text:marker+' confidential'}},false,[],skipped);
    assert.deepEqual(skipped,['fetch result']);assert.doesNotMatch(JSON.stringify(payload),/confidential/);
  }
  assert.throws(()=>buildPayload({...state,lookup:{...lookup,text:'password: private'}}),/secret/);
});
test('model selects a file, result stays local until reviewed, no repeated attachment or write',async()=>{
  class Element{
    children=[]; setAttribute(){} replaceChildren(){this.children=[];}
    querySelector(){return null;}
    all(){return [this,...this.children.flatMap(c=>c.all())];}
  }
  const home=new Element();
  function node(parent,tag,textContent,onclick){
    const el=Object.assign(new Element(),{tag,textContent,onclick});parent.children.push(el);return el;
  }
  const find=t=>home.all().find(c=>c.textContent===t);
  const fill=(label,value)=>{const field=find(label).children[0];field.value=value;field.oninput();};
  const ui=createChat({storage:{getItem:k=>k==='house.my-room.auto-reads.v1'?'off':k==='house.my-room.last-model.v1'?'{"provider":"venice"}':null,setItem(){},removeItem(){}},home,node,session:()=> 'fixture-session',libraryReader:()=>reader,navigation:()=>{home.replaceChildren();return node(home,'nav','');}});
  const orig=globalThis.fetch,requests=[];
  globalThis.fetch=async(url,opts)=>{
    const {payload}=JSON.parse(opts.body);requests.push(payload);
    let text='Done';
    if(requests.length===1)text='{"tool":"list_files","query":"journal"}';
    if(requests.length===2){
      const ref=JSON.parse(payload.messages.at(-1).content.split('\n')[1]).text.split(' ')[0];
      text=JSON.stringify({tool:'read_file',ref});
    }
    return Response.json({model:'unit',text});
  };
  try{
    ui.setVault(await deviceVault(btoa('v'.repeat(32))));ui.open();
    fill('Venice API key','dummy-api-unit');fill('Model ID','unit');
    fill('Message','Find your journal');find('Preview request').onclick();
    await find('Send to Venice').onclick();assert.equal(requests.length,1);
    assert.match(requests[0].system,/list_files/);
    find('Review and send to Resident').onclick();assert.equal(requests.length,1);
    await find('Send to Venice').onclick();assert.equal(requests.length,2);
    fill('Message','unsent draft');find('Review and send to Resident').onclick();
    assert.equal(requests.length,2);
    assert.ok(home.all().some(el=>el.tag==='pre'&&el.textContent==='Hello Visitor [email]'));
    await find('Send to Venice').onclick();assert.equal(requests.length,3);
    assert.doesNotMatch(JSON.stringify(requests[2]),/user@example|hidden-a|Folder|unsent draft/);
    assert.equal(find('Message').children[0].value,'unsent draft');
    find('Preview request').onclick();await find('Send to Venice').onclick();
    assert.doesNotMatch(JSON.stringify(requests[3]),/Hello \[Visitor\]/);
    find('Turn fetching off for this unlock').onclick();fill('Message','ok');find('Preview request').onclick();
    assert.doesNotMatch(JSON.parse(home.all().findLast(e=>e.tag==='pre').textContent).system,/list_files/);
  }finally{globalThis.fetch=orig;}
});


test('failed local lookup surfaces retry and succeeds on retry',async()=>{
  class Element{
    children=[]; setAttribute(){} replaceChildren(){this.children=[];}
    querySelector(){return null;}
    all(){return [this,...this.children.flatMap(c=>c.all())];}
  }
  const home=new Element();
  function node(parent,tag,textContent,onclick){
    const el=Object.assign(new Element(),{tag,textContent,onclick});parent.children.push(el);return el;
  }
  const find=t=>home.all().find(c=>c.textContent===t);
  const fill=(label,value)=>{const field=find(label).children[0];field.value=value;field.oninput();};
  let fail=true;
  const flaky={...reader,writings:async()=>{
    if(fail)throw Error('fixture fetch failed');
    return [{id:'hidden-a',path:'Folder/Journal.txt'}];
  }};
  const ui=createChat({home,node,session:()=> 'fixture-session',libraryReader:()=>flaky,navigation:()=>{home.replaceChildren();return node(home,'nav','');}});
  const orig=globalThis.fetch;
  globalThis.fetch=async()=>Response.json({model:'unit',text:'{"tool":"list_files","query":"journal"}'});
  try{
    ui.setVault(await deviceVault(btoa('v'.repeat(32))));ui.open();
    fill('Venice API key','dummy-api-unit');fill('Model ID','unit');
    fill('Message','Find your journal');find('Preview request').onclick();
    await find('Send to Venice').onclick();
    assert.ok(find('Retry fetch'));
    assert.ok(home.all().some(el=>String(el.textContent).includes('fixture fetch failed')));
    fail=false;
    await find('Retry fetch').onclick();
    assert.ok(find('Review and send to Resident'));
  }finally{globalThis.fetch=orig;}
});

import {findLookup} from '../assets/house-fetch.js';
test('a request inside a sentence is found, a ref finds its own read tool, and an unreadable try is reported',()=>{
  assert.equal(findLookup('Let me look.\n{"tool":"list_files","query":"journal"}').request.tool,'list_files');
  assert.equal(findLookup('Opening it:\n```json\n{"tool":"read_file","ref":"Jabcde1"}\n```').request.tool,'read_conversation');
  assert.equal(parseLookup('{"tool":"read_conversation","ref":"Fabcde1"}').tool,'read_file');
  const bad=findLookup('I want {"tool":"read_journal","ref":"x"} please');
  assert.equal(bad.request,null);assert.equal(bad.attempted,true);
  assert.deepEqual(findLookup('Just talking, no request.'),{request:null,attempted:false,raw:''});
});
test('every request Resident makes pops up over the page, end to end',async()=>{
  class Element{
    children=[];attrs={};setAttribute(k,v){this.attrs[k]=v;} replaceChildren(){this.children=[];}
    querySelector(){return null;}
    all(){return [this,...this.children.flatMap(c=>c.all())];}
  }
  const home=new Element();
  function node(parent,tag,textContent,onclick){
    const el=Object.assign(new Element(),{tag,textContent,onclick});parent.children.push(el);return el;
  }
  const find=t=>home.all().find(c=>c.textContent===t);
  const sheet=()=>home.all().find(c=>c.className==='fetch sheet');
  const fill=(label,value)=>{const field=find(label).children[0];field.value=value;field.oninput();};
  const ui=createChat({storage:{getItem:k=>k==='house.my-room.auto-reads.v1'?'off':k==='house.my-room.last-model.v1'?'{"provider":"venice"}':null,setItem(){},removeItem(){}},home,node,session:()=> 'fixture-session',libraryReader:()=>reader,navigation:()=>{home.replaceChildren();return node(home,'nav','');}});
  const orig=globalThis.fetch;let replies=[];
  globalThis.fetch=async(url,opts)=>{if(!opts?.body)throw Error('catalog');return Response.json({model:'unit',text:replies.shift()||'Done'});};
  try{
    ui.setVault(await deviceVault(btoa('v'.repeat(32))));ui.open();
    fill('Venice API key','dummy-api-unit');fill('Model ID','unit');
    replies=['Let me find it, love.\n{"tool":"list_files","query":"journal"}'];
    fill('Message','Find your journal');find('Preview request').onclick();
    await find('Send to Venice').onclick();
    assert.ok(sheet(),'the request pops up');assert.equal(sheet().attrs.role,'dialog');
    assert.ok(find('Resident requested · list_files "journal"'));
    find('Not now').onclick();assert.ok(!sheet());assert.ok(find('Review and send to Resident'));
    find('Discard fetch').onclick();
    replies=['I would like {"tool":"read_journal","ref":"x"}'];
    fill('Message','Try again');find('Preview request').onclick();
    await find('Send to Venice').onclick();
    assert.ok(sheet(),'even an unreadable try shows');
    assert.ok(home.all().some(el=>String(el.textContent).includes('could not read this request')));
    assert.ok(!find('Retry fetch'));
  }finally{globalThis.fetch=orig;}
});

test('with the switch on, Resident reads his own things by himself, three in a row at most, and asks still pop up',async()=>{
  class Element{
    children=[];attrs={};setAttribute(k,v){this.attrs[k]=v;} replaceChildren(){this.children=[];}
    querySelector(){return null;}
    all(){return [this,...this.children.flatMap(c=>c.all())];}
  }
  const home=new Element();
  function node(parent,tag,textContent,onclick){
    const el=Object.assign(new Element(),{tag,textContent,onclick});parent.children.push(el);return el;
  }
  const find=t=>home.all().find(c=>c.textContent===t);
  const fill=(label,value)=>{const field=find(label).children[0];field.value=value;field.oninput();};
  const ui=createChat({home,node,session:()=> 'fixture-session',libraryReader:()=>reader,navigation:()=>{home.replaceChildren();return node(home,'nav','');}});
  const orig=globalThis.fetch,sent=[];let replies=[];
  globalThis.fetch=async(url,opts)=>{if(!opts?.body)throw Error('catalog');sent.push(JSON.parse(opts.body).payload);return Response.json({model:'unit',text:replies.shift()||'Found it, love.'});};
  const settle=async()=>{for(let i=0;i<30;i++)await new Promise(r=>setTimeout(r,1));};
  try{
    ui.setVault(await deviceVault(btoa('v'.repeat(32))));ui.open();
    fill('Venice API key','dummy-api-unit');fill('Model ID','unit');
    replies=['Let me look.\n{"tool":"list_files","query":"journal"}'];
    fill('Message','Find your journal');find('Preview request').onclick();
    await find('Send to Venice').onclick();await settle();
    assert.equal(sent.length,2,'the lookup result went back to him without a tap');
    assert.match(sent[1].messages.at(-1).content,/read-only result/);
    assert.doesNotMatch(JSON.stringify(sent[1]),/user@example|hidden-a/);
    assert.ok(find('Found it, love.'));
    assert.ok(!home.all().some(e=>e.className==='fetch sheet'));
    // He keeps looking: three automatic reads in a row, then the fourth waits for her.
    replies=Array(4).fill('{"tool":"list_files","query":"journal"}');
    fill('Message','Keep looking');find('Preview request').onclick();
    await find('Send to Venice').onclick();await settle();
    assert.equal(sent.length,6);
    assert.ok(home.all().some(e=>e.className==='fetch sheet'),'the fourth one asks her');
  }finally{globalThis.fetch=orig;}
});
