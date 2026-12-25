import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {parseExport,openHistory,conversationText} from '../assets/house-history.js';
import {deviceVault} from '../assets/house-chat.js';
import {createLibrary} from '../assets/house-fetch.js';
import {buildIndex,finish,search} from '../assets/house-recall.js';

const chatgpt=[{title:'Porch',create_time:1735689600,id:'g1',mapping:{
  root:{id:'root',children:['sys']},
  sys:{id:'sys',parent:'root',message:{id:'sys',author:{role:'system'},content:{parts:['hidden system']}},children:['u1']},
  u1:{id:'u1',parent:'sys',message:{id:'u1',author:{role:'user'},create_time:1735689601,content:{content_type:'text',parts:['Coffee on the porch?']}},children:['a1','a2']},
  a1:{id:'a1',parent:'u1',message:{id:'a1',author:{role:'assistant'},create_time:1735689602,content:{parts:['Yes, with the fog rolling in.']}},children:[]},
  a2:{id:'a2',parent:'u1',message:{id:'a2',author:{role:'assistant'},create_time:1735689603,content:{parts:['Another branch.']}},children:[]}
}}];
const claude=[{uuid:'c1',name:'Lighthouse',created_at:'2025-02-01T10:00:00Z',chat_messages:[
  {uuid:'m1',sender:'human',text:'Tell me about the lighthouse',created_at:'2025-02-01T10:00:00Z'},
  {uuid:'m2',sender:'assistant',text:'',content:[{type:'text',text:'It blinks twice.'},{type:'tool_use'}],created_at:'2025-02-01T10:00:05Z'}]}];
const openwebui=[{id:'w1',title:'Garden',created_at:1730000000,chat:{history:{currentId:'b',messages:{
  a:{id:'a',parentId:null,role:'user',content:'What should we plant?',timestamp:1730000001},
  b:{id:'b',parentId:'a',role:'assistant',content:'Tomatoes and basil.',timestamp:1730000002}}}}}];

test('reads ChatGPT, Claude and Open WebUI exports, keeping branches and leaving system text out',()=>{
  const g=parseExport(JSON.stringify(chatgpt)).conversations[0];
  assert.equal(g.meta.title,'Porch');assert.equal(g.messages.length,3);
  assert.deepEqual(g.messages.map(m=>m.sender),['human','assistant','assistant']);
  assert.equal(g.messages[1].parent,'u1');assert.equal(g.messages[2].parent,'u1');
  assert.doesNotMatch(JSON.stringify(g),/hidden system/);
  const c=parseExport(claude).conversations[0];
  assert.deepEqual(c.messages.map(m=>m.blocks[0]),['Tell me about the lighthouse','It blinks twice.']);
  assert.equal(c.messages[1].parent,'m1');
  const w=parseExport(openwebui).conversations[0];
  assert.equal(w.meta.title,'Garden');assert.deepEqual(w.messages.map(m=>m.sender),['human','assistant']);assert.equal(w.messages[1].parent,'a');
});
test('plain lists and JSON Lines work too, and the same file brings in the same ids',()=>{
  const list=[{role:'user',content:'Hi'},{role:'assistant',content:[{type:'text',text:'Hello you'}]},{role:'system',content:'skip'}];
  const a=parseExport(JSON.stringify(list),{fileName:'our-notes.json'}).conversations;
  assert.equal(a.length,1);assert.equal(a[0].messages.length,2);assert.equal(a[0].meta.title,'our-notes');
  const lines=list.map(x=>JSON.stringify(x)).join('\n');
  const b=parseExport(lines,{fileName:'our-notes.json'}).conversations;
  assert.equal(b[0].meta.id,a[0].meta.id,'a re-import replaces rather than doubles');
  assert.throws(()=>parseExport('not json at all {'),/isn’t JSON/);
  assert.throws(()=>parseExport('[]'),/no conversations/);
});
test('history is sealed in the browser, opens with the key, searches, branches and feeds the lookups',async()=>{
  const vault=await deviceVault(btoa('h'.repeat(32)));
  const h=await openHistory(vault,'hist-room');
  const {conversations}=parseExport([...chatgpt,...claude]);
  const r=await h.add(conversations);
  assert.deepEqual([r.added,r.replaced],[2,0]);
  assert.equal((await h.add(parseExport(claude).conversations)).replaced,1);
  assert.equal(h.list().length,2);
  // Nothing readable at rest.
  const raw=await new Promise(res=>{const q=indexedDB.open('house-history.hist-room');q.onsuccess=()=>{const t=q.result.transaction('threads').objectStore('threads').getAll();t.onsuccess=()=>res(JSON.stringify(t.result));};});
  assert.doesNotMatch(raw,/porch|lighthouse|fog/i);
  const thread=await h.read('g1');
  assert.match(conversationText(thread),/fog rolling in/);
  assert.deepEqual((await h.branch('g1','a2')).map(m=>m.id),['u1','a2']);
  assert.equal((await h.searchText('blinks')).matches[0].entry.id,'c1');
  // Writings shelf.
  await h.addWriting({path:'journals/Journal 3.md',text:'Third entry about the garden.'});
  const shelf=await h.writings();assert.equal(shelf[0].path,'journals/Journal 3.md');
  assert.equal((await h.writing(shelf[0])).text,'Third entry about the garden.');
  // Another key can't open it.
  const other=await openHistory(await deviceVault(btoa('x'.repeat(32))),'hist-room').catch(e=>e);
  assert.ok(other instanceof Error||other.list().length===0);
  // A topic index over it, and recall through the lookups.
  const items=[...h.list().map(e=>({key:e.id,kind:'C',title:e.title,date:e.created})),...shelf.map(e=>({key:e.id,kind:'F',title:e.path,date:''}))];
  const {index}=await buildIndex(items,async it=>it.kind==='C'?conversationText(await h.read(it.key)):(await h.writing(shelf.find(e=>e.id===it.key))).text);
  assert.equal(search(index,'garden')[0].kind,'F');
  const library=createLibrary(h,async()=>[],vault,null,{recall:()=>index,journals:async()=>[]});
  const found=await library({tool:'recall',query:'fog porch'});
  assert.match(found.text,/^C[a-z]{5}1 .*Porch/m);
  const ref=found.text.split(' ')[0];
  assert.match((await library({tool:'read_conversation',ref})).text,/fog rolling in/);
  await h.removeAll();assert.equal(h.list().length,0);
});
