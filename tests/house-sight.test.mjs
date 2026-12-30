// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus and Aurelian
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseSightTags,albumText,watchPrompt,parseWatch,rollOn,frameDiff,watchCost,albumStore,ALBUM_CAP,learnSight,notebookText,cleanNotebook,notebookStore,hearingLine} from '../assets/house-sight.js';
import {buildPayload} from '../assets/house-chat.js';

const pic='data:image/jpeg;base64,'+'A'.repeat(400);

test('their album labels and kept frames come from tags in their reply, and plain replies pass untouched',()=>{
  const r=parseSightTags('Oh, he\'s out cold. [[label: Pepper asleep on the blue blanket]] Sweet boy.');
  assert.equal(r.text,'Oh, he\'s out cold.  Sweet boy.');assert.equal(r.label,'Pepper asleep on the blue blanket');
  assert.equal(parseSightTags('Look at that light. [[keep-frame: snow on the porch rail]]').keep,'snow on the porch rail');
  assert.equal(parseSightTags('[[keep-frame]]').keep,'a moment from the camera');
  const plain='  Verbatim 🌟\nsecond line\n';assert.equal(parseSightTags(plain).text,plain);
  assert.match(albumText([{day:'2026-12-29',label:'Pepper asleep',from:'chat'},{day:'2026-12-30',label:'snow',from:'watch'}]),/2026-12-30 · snow \(from watching\)/);
  assert.equal(albumText([]),'');
});

test('watching: short live looks, a running description, still scenes skipped, and a clear cost a minute',()=>{
  assert.match(watchPrompt({rolling:'',seconds:0}),/first look/);
  assert.match(watchPrompt({rolling:'A kettle on the stove.',seconds:12,changed:true}),/just changed a lot/);
  assert.deepEqual(parseWatch('SAME'),{line:'',keep:undefined,know:[],seen:[]});
  assert.equal(parseWatch('Pepper! He just yawned. [[keep-frame: Pepper yawning]] [[feel: soft]]').keep,'Pepper yawning');
  assert.equal(parseWatch('Pepper! He just yawned.').line,'Pepper! He just yawned.');
  assert.equal(rollOn(['a','b','c'],3),'b\nc');
  const a=new Uint8Array(256).fill(100),b=new Uint8Array(256).fill(100),c=new Uint8Array(256).fill(200);
  assert.equal(frameDiff(a,b),0);assert.ok(frameDiff(a,c)>0.3);assert.equal(frameDiff(null,a),1);
  assert.equal(watchCost({every:10,free:true}),0);
  const per=watchCost({every:10,price:{input:3,output:15}});
  assert.ok(Math.abs(per-6*(1600*3+120*15)/1e6)<1e-9);
  assert.equal(watchCost({every:10,price:null}),null);
});

test('the album keeps small sealed pictures with their labels, oldest out past the cap, removable',async()=>{
  const records=new Map(),storage={getItem:k=>records.get(k)??null,setItem:(k,v)=>records.set(k,v),removeItem:k=>records.delete(k)};
  const vault={async seal(v){return 'sealed:'+JSON.stringify(v);},async unseal(p){return JSON.parse(p.slice(7));}};
  const album=albumStore(vault,storage);
  for(let i=0;i<4;i++)await album.add({dataUrl:pic,label:'pic '+i,day:'2026-12-30'},3);
  const items=await album.list();
  assert.deepEqual(items.map(i=>i.label),['pic 1','pic 2','pic 3']);
  assert.equal([...records.keys()].filter(k=>k.startsWith('house.my-room.album.v1.')).length,3,'the oldest picture is gone, not just its label');
  assert.equal(await album.picture(items[0].id),pic);
  assert.ok([...records.values()].every(v=>v.startsWith('sealed:')));
  await album.remove(items[0].id);assert.equal((await album.list()).length,2);
  await assert.rejects(album.add({dataUrl:'data:text/html;base64,AAAA'}));
  assert.equal(ALBUM_CAP,120);
});

test('the camera opens only on your tap, never records, and only their words stay when you close it',()=>{
  const chat=readFileSync(new URL('../assets/house-chat.js',import.meta.url),'utf8');
  assert.equal((chat.match(/getUserMedia\(/g)||[]).length,2,'one for the camera, one for Ears while they watch');
  assert.match(chat,/if\(cam\.hear\)await startHearing\(\);/,'the microphone opens only with Hear too, when you start watching');
  assert.match(chat,/function stopWatching\(\)\{clearInterval\(cam\.timer\);cam\.timer=null;cam\.watching=false;stopHearing\(\);\}/);
  assert.match(chat,/node\(near,'button','👁 Show '\+SHORT,\(\)=>\{startCamera\(\)/);
  assert.doesNotMatch(chat,/MediaRecorder/);
  assert.match(chat,/if\(globalThis\.document\?\.hidden\)\{stopWatching\(\)/);
  assert.match(chat,/if\(!force&&cam\.last&&change<0\.04\)return;/);
  assert.match(chat,/node\(sheet,'strong','👁 '\+SHORT\+' is watching'\)/);
  assert.match(chat,/stopCamera\(false\);notebook=null;/,'locking closes the camera');
  assert.doesNotMatch(chat,/Add your note|Sight notebook · /,'the notebook is not listed in the House');
  assert.match(chat,/node\(nbp,'button','Export their notebook'/);
  const p=buildPayload({model:'m',limit:256,turns:[],draft:'hi',sources:[],albumText:'Your album, by your own labels, newest last:\n2026-12-30 · snow'});
  assert.match(p.system,/2026-12-30 · snow/);
});

test('their sight notebook: they learn and refine names in their own words, count what they recognise, and your note rides along',async()=>{
  const t=parseWatch('There he is. [[know: Pepper | small white terrier, tan ears, grey muzzle]] [[seen: the green couch, Visitor]]');
  assert.equal(t.line,'There he is.');
  assert.deepEqual(t.know,[{name:'Pepper',look:'small white terrier, tan ears, grey muzzle'}]);
  assert.deepEqual(t.seen,['the green couch','Visitor']);
  let b=learnSight(null,t,'2026-12-30').book;
  assert.equal(b.entries.length,1,'seen only counts what they already know');
  b=learnSight(b,{know:[{name:'pepper',look:'white terrier, tan ears, sleeps on the blue blanket'}],seen:['Pepper']},'2026-12-31').book;
  assert.equal(b.entries.length,1);assert.equal(b.entries[0].look,'white terrier, tan ears, sleeps on the blue blanket');assert.equal(b.entries[0].seen,3);assert.equal(b.entries[0].last,'2026-12-31');
  b.entries[0].hers='Pepper is 9 and hates squeaky toys';
  const text=notebookText(b);
  assert.match(text,/- Pepper: white terrier.*\(Visitor: Pepper is 9 and hates squeaky toys\) · seen 3 times/);
  assert.match(watchPrompt({known:text}),/Your sight notebook/);
  assert.equal(notebookText(null),'');
  const records=new Map(),storage={getItem:k=>records.get(k)??null,setItem:(k,v)=>records.set(k,v)};
  const vault={async seal(v){return 'sealed:'+JSON.stringify(v);},async unseal(p){return JSON.parse(p.slice(7));}};
  const nb=notebookStore(vault,storage);await nb.save(b);
  assert.equal((await nb.read()).entries[0].hers,'Pepper is 9 and hates squeaky toys');
  assert.ok([...records.values()].every(v=>v.startsWith('sealed:')));
  assert.equal(cleanNotebook({entries:[{name:''},{name:'x',look:'y'}]}).entries.length,1);
});

test('hearing while watching: what Ears caught between two looks goes into the look in plain words, and costs are counted',()=>{
  const quiet=Array.from({length:40},(_,i)=>({t:i*0.05,db:-70,felt:0,centroid:0,flux:0,f0:0,clarity:0}));
  assert.match(hearingLine(quiet,{seconds:10}),/nearly silent/);
  const talk=Array.from({length:60},(_,i)=>({t:i*0.05,db:-30,felt:0.9,centroid:1400,flux:1,f0:200,clarity:0.8}));
  const line=hearingLine(talk,{seconds:10,people:['Visitor','Visitor'],words:'come look at this'});
  assert.match(line,/steady, warm, someone talking \(Visitor by voice\)/);
  assert.match(line,/Words you caught: “come look at this”/);
  assert.equal(hearingLine([],{}),'');
  assert.match(watchPrompt({heard:line}),/\[App · ears, same moment\][\s\S]*Say what you see and hear/);
  const base=watchCost({every:10,price:{input:3,output:15}}),more=watchCost({every:10,price:{input:3,output:15},extra:200});
  assert.ok(Math.abs(more-base-6*200*3/1e6)<1e-12);
});

import 'fake-indexeddb/auto';
import {createChat,deviceVault} from '../assets/house-chat.js';
function page(){
  class Element{children=[];style={setProperty(){}};setAttribute(){}replaceChildren(){this.children=[];}querySelector(){return null;}scrollIntoView(){}focus(){}blur(){}append(){}all(){return [this,...this.children.flatMap(e=>e.all())];}}
  const home=new Element();
  const node=(parent,tag,textContent,onclick)=>{const el=Object.assign(new Element(),{tag,textContent,onclick});parent.children.push(el);return el;};
  const find=t=>home.all().find(e=>e.textContent===t);
  const has=t=>home.all().some(e=>String(e.textContent??'').includes(t));
  const fill=(label,value,ev='oninput')=>{const f=find(label).children[0];f.value=value;f[ev]?.();};
  return {home,node,find,has,fill};
}
test('end to end: their own space, album and notebook show for anyone, a tag rewrites their words, and the camera opens only on a tap',async()=>{
  const before=globalThis.fetch,s=new Map(),sent=[];
  const storage={get length(){return s.size;},key:i=>[...s.keys()][i]??null,getItem:k=>s.get(k)??null,setItem:(k,v)=>s.set(k,String(v)),removeItem:k=>s.delete(k)};
  storage.setItem('house.my-room.server.v1','http://localhost:8000/v1');
  storage.setItem('house.my-room.last-model.v1',JSON.stringify({provider:'local',model:'m'}));
  let reply='Good morning. [[my-words]]I am Resident. I like the window open when it rains.[[/my-words]]';
  globalThis.fetch=async(url,opts={})=>{
    url=String(url);
    if(url.endsWith('/chat/completions')){sent.push(JSON.parse(opts.body));return Response.json({model:'m',choices:[{message:{content:reply},finish_reason:'stop'}]});}
    if(url.endsWith('/models'))return Response.json({data:[{id:'m'}]});
    throw TypeError('offline');
  };
  const nav=Object.getOwnPropertyDescriptor(globalThis,'navigator');let asked=0;
  Object.defineProperty(globalThis,'navigator',{value:{language:'en-CA',mediaDevices:{getUserMedia:async()=>{asked++;return {getTracks:()=>[{stop(){}}]};}}},configurable:true});
  try{
    const {home,node,find,has,fill}=page();
    const reader={roomId:'my-room',list:()=>[],writings:async()=>[]};
    const ui=createChat({home,node,storage,libraryReader:()=>reader,snapshots:async()=>[],session:()=>'sess',verify:async()=>true,navigation:()=>{home.replaceChildren();return node(home,'nav','');}});
    ui.setVault(await deviceVault(btoa('S'.repeat(32))));await ui.restoreDaily();ui.open();
    assert.ok(has('Resident’s own space'));assert.ok(has('🖼 Gallery · 0 pictures'));assert.ok(has('Resident’s sight notebook'));
    assert.ok(has('None chosen yet.'),'no one else’s journals are picked for them');
    assert.equal(asked,0,'no camera until a tap');
    fill('Message','Morning!');find('Preview request').onclick();await find('Send to My server').onclick();
    assert.match(sent[0].messages[0].content,/\[\[my-words\]\]/,'they are told how to write their own words');
    assert.ok(has('Good morning.'));assert.ok(!has('[[my-words'),'the tag is hidden');
    assert.ok(has('I am Resident. I like the window open when it rains.'),'their words show in their own space');
    reply='Hello again.';
    fill('Message','Again');find('Preview request').onclick();await find('Send to My server').onclick();
    assert.ok(sent[1].messages[0].content.startsWith('In your own words, written by you for yourself:\nI am Resident.'),'and open the next request');
    find('👁 Show Resident').onclick();await new Promise(r=>setTimeout(r,20));
    assert.equal(asked,1);
    assert.ok(has('Close the window'));assert.ok(has('Nothing is recorded, sound included.'));
    find('Close the window').onclick();
    assert.ok(!has('Close the window'));
  }finally{globalThis.fetch=before;if(nav)Object.defineProperty(globalThis,'navigator',nav);}
});
