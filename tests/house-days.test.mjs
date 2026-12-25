import {test} from 'node:test';
import './helpers/venice-relay.mjs';
import assert from 'node:assert/strict';
import {deviceVault,buildPayload,createChat,googleRequest} from '../assets/house-chat.js';
import {createLibrary} from '../assets/house-fetch.js';
import {dailyStore,dayKey,recentPairs} from '../assets/house-days.js';
function db(){
  const data=new Map();
  return {data,get length(){return data.size;},key:i=>Array.from(data.keys())[i],getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
}
const secret=btoa('A'.repeat(32));
const pair=i=>[{role:'user',content:'Original '+i+' 💖\n'},{role:'assistant',content:'Reply '+i}];
const active=()=>true;
import {setTimeZone} from '../assets/house-days.js';
test('Atlantic date rolls at local midnight in winter and summer',()=>{
  setTimeZone('Atlantic/Bermuda');
  assert.equal(dayKey(new Date('2026-12-18T03:59:00Z')),'2026-12-17');
  assert.equal(dayKey(new Date('2026-12-18T04:00:00Z')),'2026-12-18');
  assert.equal(dayKey(new Date('2026-07-18T03:00:00Z')),'2026-07-18');
});
test('daily carryover sends only fitting complete pairs with scrubbed note and leaves originals intact',()=>{
  const turns=[1,2,3,4,5].flatMap(pair),copy=structuredClone(turns);
  const s={turns,model:'fixture',daily:true,day:'2026-12-18',sources:[],anchor:'Visitor hello@example.net',draft:'morning',limit:512};
  const p=buildPayload(s);
  assert.equal(p.messages.length,7);
  assert.deepEqual(p.messages.slice(0,6),turns.slice(-6));
  assert.doesNotMatch(p.system,/example.net/);assert.match(p.system,/Visitor \[email\]/);
  assert.deepEqual(turns,copy);
  turns.at(-1).content='x'.repeat(5000);
  assert.equal(recentPairs(turns).length,0);
  assert.equal(buildPayload({...s,daily:false}).messages.length,11);
});
test('daily packets survive a dropped acknowledgement, remain room-bound, and are retrievable by date',async()=>{
  const storage=db(),vault=await deviceVault(secret),rows=new Map(),date='2026-12-17';
  let offline=true;
  async function rpc({op,xid,d,packet}){
    if(op==='append'){
      rows.set(xid,{day_key:d,exchange_id:xid,sealed:packet});
      if(offline)throw Error();return true;
    }
    if(op==='days')return [{day_key:date,pairs:rows.size}];
    if(op==='read')assert.equal(d,date);
    return [...rows.values()];
  }
  const a=dailyStore('my-room',vault,rpc,storage),other=dailyStore('another',vault,rpc,storage);
  assert.equal(a.enabled(),true);other.setEnabled(false);assert.equal(a.enabled(),true);assert.equal(other.enabled(),false);
  await a.pin('A private note',active);assert.equal(await other.note(),'');
  assert.equal(await a.append(pair(1),date,active),'queued');
  assert.doesNotMatch(JSON.stringify([...storage.data]),/private note|Original|Reply/);
  offline=false;await a.retry(active);assert.equal(rows.size,1);
  assert.equal(await a.note(),'A private note');
  assert.deepEqual(await a.latest(),pair(1).map(t=>({...t,day:date})));
  await assert.rejects(other.latest());
  const lookup=createLibrary({},null,vault,a);
  const list=await lookup({tool:'search_memory',query:'daily'});
  const ref=list.text.split(' ')[0];
  assert.match((await lookup({tool:'read_conversation',ref})).text,/Original 1/);
  await a.pin('',active);assert.equal(await a.note(),'');
});
test('autosave restores the selected window, can return to older windows and excludes temporary tests',async()=>{
  const oldStorage=globalThis.localStorage,oldFetch=globalThis.fetch;
  globalThis.localStorage=db();globalThis.localStorage.setItem('house.my-room.last-model.v1','{"provider":"venice"}');
  const rows=[];
  const rpc=async({op,d,xid,packet,win})=>{
    if(op==='windows')return [...new Set(rows.map(r=>r.window_id))].map(id=>({id,updated:'2026-12-18T13:00:00Z',pairs:rows.filter(r=>r.window_id===id).length}));
    if(op==='window')return rows.filter(r=>r.window_id===win).reverse();
    if(op==='append'){rows.push({window_id:win,day_key:d,exchange_id:xid,sealed:packet});return true;}
    throw Error();
  };
  let sends=0;
  globalThis.fetch=async(url)=>{if(/\/models/.test(url))return Response.json({data:[]});sends++;return Response.json({text:'A real reply',model:'unit'});};
  class Element{
    children=[];setAttribute(){}replaceChildren(){this.children=[];}
    querySelector(){return null;}
    all(){return [this,...this.children.flatMap(c=>c.all())];}
  }
  const home=new Element();
  function node(parent,tag,textContent,onclick){
    const el=Object.assign(new Element(),{tag,textContent,onclick});parent.children.push(el);return el;
  }
  const find=t=>home.all().find(el=>el.textContent===t);
  const fill=(t,v)=>{const el=find(t).children[0];el.value=v;el.oninput();};
  const ui=createChat({dailyRpc:rpc,home,node,session:()=> 'test',libraryReader:()=>({roomId:'my-room'}),navigation:()=>{home.replaceChildren();return node(home,'nav','');}});
  try{
    const vault=await deviceVault(secret);ui.setVault(vault);await ui.restoreDaily();ui.open();
    assert.ok(find('New chat'));
    fill('Venice API key','dummy-key-for-test');fill('Model ID','unit');
    fill('Message','An original draft');find('Preview request').onclick();await find('Send to Venice').onclick();
    assert.equal(rows.length,1);assert.doesNotMatch(JSON.stringify(rows),/original draft|real reply/);
    ui.clear();ui.setVault(vault);await ui.restoreDaily();ui.open();
    assert.ok(find('A real reply'));assert.ok(find('An original draft'));assert.equal(sends,1);
    assert.equal(await vault.read(),null);
    await find('Message').children[0].oninput();
    const message=find('Message').children[0];
    message.value='Coffee tomorrow';await message.oninput();
    ui.clear();ui.setVault(vault);await ui.restoreDaily();ui.open();
    assert.equal(find('Message').children[0].value,'Coffee tomorrow');
    assert.doesNotMatch(JSON.stringify([...localStorage.data]),/Coffee tomorrow/);
    fill('Message','');
    await find('Morning chat · let Resident start').onclick();
    assert.equal(sends,1);
    assert.match(home.all().find(el=>el.tag==='pre').textContent,/fresh morning chat/);
    await find('New chat').onclick();
    assert.ok(!find('An original draft'));
    fill('Venice API key','dummy-key-for-test');fill('Model ID','unit');
    const send=async value=>{fill('Message',value);find('Preview request').onclick();await find('Send to Venice').onclick();};
    fill('Paste an email or document excerpt','Test attachment');
    await send('Second window');
    assert.equal(find('Paste an email or document excerpt').children[0].value,'');
    assert.notEqual(rows[0].window_id,rows[1].window_id);
    await find('Open previous chat').onclick();
    await home.all().find(el=>el.tag==='button'&&el.textContent.endsWith(rows[0].window_id.slice(0,6))).onclick();
    assert.ok(find('An original draft'));assert.ok(!find('Second window'));
    await send('Continue first');assert.equal(rows[2].window_id,rows[0].window_id);
    await find('New chat with recent context').onclick();
    fill('Message','next');find('Preview request').onclick();
    assert.match(home.all().find(el=>el.tag==='pre').textContent,/Continue first/);
    fill('Message','');await find('Temporary test · no autosave').onclick();
    await send('No save');assert.equal(rows.length,3);
  }finally{globalThis.localStorage=oldStorage;globalThis.fetch=oldFetch;}
});
test('a window can span midnight and page back to its original saved chat without retransmitting the base',async()=>{
  const store=db(),vault=await deviceVault(secret),rows=[],win=crypto.randomUUID();
  const rpc=async({op,packet,d,xid,win,prior})=>{
    if(op==='append'){rows.push({seq:rows.length+1,window_id:win,exchange_id:xid,day_key:d,sealed:packet});return true;}
    if(op==='window')return rows.filter(r=>r.window_id===win&&(!prior||r.seq<prior)).reverse().slice(0,13);
    throw Error();
  };
  const days=dailyStore('my-room',vault,rpc,store);
  for(let i=1;i<=15;i++)await days.append(pair(i),i<10?'2026-12-17':'2026-12-18',active,win,i===1?pair(0):undefined);
  const latest=await days.window(win),older=await days.window(win,latest.prior);
  assert.equal(older.prior,null);
  assert.deepEqual([...older.turns,...latest.turns].map(t=>t.content),Array.from({length:16},(_,i)=>pair(i)).flat().map(t=>t.content));
  assert.equal(recentPairs(latest.turns).length,6);
});
test('single encrypted draft stays bounded, isolated and cannot reappear from an old write',async()=>{
  const storage=db(),vault=await deviceVault(secret),a=dailyStore('my-room',vault,null,storage);
  await a.writeDraft('one','coffee');
  await a.writeDraft('two','hello');
  assert.equal(storage.length,1);
  assert.deepEqual(await a.readDraft(),{windowId:'two',core:'hello'});
  assert.equal(await dailyStore('another',vault,null,storage).readDraft(),null);
  await assert.rejects(a.writeDraft('two','a'.repeat(33000)),/too large/);
  await Promise.all([a.writeDraft('two','late'),a.writeDraft('two','')]);
  assert.equal(await a.readDraft(),null);
});
test('selected text is masked, checked, and excluded from opening messages and lookups',()=>{
  const s={extra:'sample email abc@example.com',sources:[],turns:[],draft:'read',model:'unit',limit:512};
  assert.match(buildPayload(s).system,/sample email \[email\]/);
  assert.doesNotMatch(buildPayload(s,'morning').system,/sample email/);
  assert.doesNotMatch(buildPayload({...s,lookup:{text:'hello',title:'test'}}).system,/sample email/);
  assert.throws(()=>buildPayload({...s,extra:'password: testing'}),/secret/);
});
test('Google request cards only accept bounded proposals without recipient fields or links as actions',()=>{
  const proposal={ask:'gmail_send',reason:'Share a note',body:'Hello'};
  assert.deepEqual(googleRequest(JSON.stringify(proposal)),proposal);
  for(const change of [{ask:'delete'},{to:'fake@example.org'},{url:'https://example.org'},{ask:'drive_read'},{body:'password: sample'},{body:''}]){
    assert.equal(googleRequest(JSON.stringify({...proposal,...change})),null);
  }
  assert.ok(googleRequest('{"ask":"drive_read","reason":"Read notes"}'));
});
test('Google email is encrypted per room with no credentials or model context',async()=>{
  const storage=db(),vault=await deviceVault(secret),a=dailyStore('my-room',vault,null,storage);
  await a.rememberGoogle('unit@example.org',active);
  assert.equal(await a.googleAccount(),'unit@example.org');
  assert.doesNotMatch(JSON.stringify([...storage.data]),/unit@example/);
  assert.equal(await dailyStore('elsewhere',vault,null,storage).googleAccount(),'');
  await assert.rejects(a.rememberGoogle('password: fake',active));
  await a.rememberGoogle('',active);
  assert.equal(storage.length,0);
});
