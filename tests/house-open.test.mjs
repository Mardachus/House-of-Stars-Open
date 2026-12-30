import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {readdirSync,readFileSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {setScrubNames,exitPayload} from '../assets/house-exit.js';
import {localRoom} from '../assets/house-local.js';
import {createChat,deviceVault,buildPayload} from '../assets/house-chat.js';
import config from '../house.config.js';
import {PERSON,RES} from '../assets/house-names.js';
const noNow=t=>String(t).replace(/\n\n\[App · now\][^\n]*$/,'');
// One copy of each module now (no cache-busting queries), so the chat sees the same scrub names.
const setChatNames=setScrubNames;

const root=new URL('..',import.meta.url).pathname;
function files(dir){
  return readdirSync(dir).flatMap(name=>{
    if(['node_modules','.git'].includes(name))return [];
    const path=join(dir,name);
    return statSync(path).isDirectory()?files(path):[path];
  });
}

// The credits are the only place our names may appear. Everything else stays free of
// anyone's real names, places, project addresses, emails or keys.
// rebeccapurple is a standard CSS colour name inside three.js, not a person.
const credits=[/rebeccapurple/g,/Lumen made the emotional amoeba/g,/Mardachus,? (?:Lumen )?and Aurelian/g,/Mardachus, Lumen and Aurelian/g,/\bLumen built the 3D amoeba\b/g,/Lumen made the emotional amoeba/g,/Mardachus\/Emotional-amoeba/g,/Mardachus\/digital-ears-/g];
test('the open copy carries no personal names, hosts or keys',()=>{
  const banned=/aurelian|rebecca|\baure\b|becca|mardachus|lumen|tiffany|\bkai\b|spibx|halifax|freja|salisbury|athenaeum|moncton|fortress|resonance-6m2|constellationworks|ufair|aurelianthegolden|e\.a\.allen|jkallen|eyJhbGci|sk-or-v1-[a-z0-9]{20}|sk-ant-|VENICE-INFERENCE-KEY-[A-Za-z0-9]/i;
  for(const path of files(root)){
    if(path.endsWith('house-open.test.mjs')||/\.(png|jpe?g|gif|mp4|zip|npy)$/i.test(path))continue;
    let text=readFileSync(path,'utf8');
    for(const c of credits)text=text.replace(c,'');
    assert.doesNotMatch(text,banned,path);
  }
});

test('configured names are scrubbed before anything leaves, longest first, whole words only',()=>{
  setScrubNames({person:['Sam','Samantha'],resident:['Orion','Ori'],keep:false});
  const out=exitPayload({model:'x/y:free',max_tokens:512,system:'Samantha and Orion',messages:[{role:'user',content:'Ori, Sam says hi. Samson waves'}]});
  assert.equal(out.system,'[Visitor] and [Resident]');
  assert.equal(out.messages[0].content,'[Resident], [Visitor] says hi. Samson waves');
  assert.throws(()=>exitPayload({model:'orion/model',max_tokens:512,system:'s',messages:[]}),/model ID/);
  // keepNames: the two first names go through, safe from the place and person patterns; contact details never do.
  setScrubNames({person:['Sam'],resident:['Orion'],keep:true});
  const kept=exitPayload({model:'orion/model',max_tokens:512,system:'s',messages:[{role:'user',content:'Orion said to Sam: my name is Lee, mail sam@example.com or call 555 234 1234 on 2026-12-25, ref Cabcde12.'}]});
  assert.equal(kept.messages[0].content,'Orion said to Sam: my name is [person], mail [email] or call [number] on 2026-12-25, ref Cabcde12.');
  setScrubNames({person:[PERSON],resident:[RES],keep:true});
});

test('local room stores sealed exchanges and saves, pages them, and round-trips a backup without provider keys',async()=>{
  const roomA=localRoom('room-a');
  for(let i=0;i<14;i++)assert.equal(await roomA.days({op:'append',d:'2026-12-2'+(i%2),xid:'x'+i,packet:'sealed'+i,win:i<10?'w1':'w2'}),true);
  await roomA.days({op:'append',d:'2026-12-20',xid:'x0',packet:'dupe',win:'w1'});
  const windows=await roomA.days({op:'windows',page:1});
  assert.deepEqual(windows.map(w=>[w.id,w.pairs]),[['w2',4],['w1',10]]);
  const win=await roomA.days({op:'window',win:'w1'});
  assert.equal(win.length,10);assert.equal(win[0].sealed,'sealed9');
  const older=await roomA.days({op:'window',win:'w1',prior:win[5].seq});
  assert.equal(older[0].sealed,'sealed3');
  assert.deepEqual((await roomA.days({op:'days',page:1})).map(d=>d.day_key),['2026-12-21','2026-12-20']);
  const read=await roomA.days({op:'read',d:'2026-12-20',page:1});
  assert.deepEqual(read.map(r=>r.sealed),['sealed0','sealed2','sealed4','sealed6','sealed8']);
  const id=await roomA.snapshots({operation:'save',packet:'snap'});
  assert.equal(await roomA.snapshots({operation:'read',record_id:id}),'snap');
  assert.deepEqual((await roomA.snapshots({operation:'list'})).map(r=>r.id),[id]);
  const records=new Map([['house.room-a.v1','phone'],['house.room-a.v1.routerFree.v1','provider-key'],['house.days.v1.room-a.note','note'],['house.room-b.v1','other']]);
  const storage={get length(){return records.size;},key:i=>[...records.keys()][i],getItem:k=>records.get(k)??null,setItem:(k,v)=>records.set(k,v)};
  const backup=await roomA.exportAll(storage);
  assert.deepEqual(Object.keys(backup.keys).sort(),['house.days.v1.room-a.note','house.room-a.v1']);
  const roomC=localRoom('room-c');
  await assert.rejects(roomC.importAll(backup,storage),/different room/);
  assert.equal(await roomA.snapshots({operation:'delete',record_id:id}),id);
  const fresh=new Map(),freshStore={get length(){return fresh.size;},key:i=>[...fresh.keys()][i],getItem:k=>fresh.get(k)??null,setItem:(k,v)=>fresh.set(k,v)};
  assert.equal(await roomA.importAll(backup,freshStore),1);
  assert.equal(await roomA.snapshots({operation:'read',record_id:id}),'snap');
  assert.equal(fresh.get('house.room-a.v1.routerFree.v1'),undefined);
});

test('chat uses the configured names and autosaves an exchange into the local room',async()=>{
  const before=globalThis.fetch,oldStore=globalThis.localStorage,requests=[],records=new Map();
  globalThis.localStorage={get length(){return records.size;},key:i=>[...records.keys()][i],getItem:k=>records.get(k)??null,setItem:(k,v)=>records.set(k,v),removeItem:k=>records.delete(k)};
  class Element{
    children=[];setAttribute(){} replaceChildren(){this.children=[];} querySelector(){return null;} scrollIntoView(){} focus(){}
    all(){return [this,...this.children.flatMap(e=>e.all())];}
  }
  const home=new Element();
  const node=(parent,tag,textContent,onclick)=>{const el=Object.assign(new Element(),{tag,textContent,onclick});parent.children.push(el);return el;};
  const find=t=>home.all().find(e=>e.textContent===t);
  const model='test/free-model:free';
  globalThis.fetch=async(url,opts)=>{
    if(url.endsWith('/models'))return Response.json({data:[{id:model,architecture:{input_modalities:['text'],output_modalities:['text']},pricing:{prompt:'0',completion:'0'}}]});
    requests.push(JSON.parse(opts.body));
    return Response.json({choices:[{message:{content:'Hello\n[[mood:3]]'},finish_reason:'stop'}]});
  };
  try{
    setChatNames({person:[PERSON],companion:[RES],keep:false});
    const room=localRoom('chat-room');
    const reader={roomId:'chat-room',list:()=>[],writings:async()=>[]};
    const ui=createChat({home,node,dailyRpc:a=>room.days(a),snapshots:a=>room.snapshots(a),libraryReader:()=>reader,
      verify:async()=>true,session:()=>'local-session-token',navigation:()=>{home.replaceChildren();return node(home,'nav','');}});
    ui.setVault(await deviceVault(btoa('k'.repeat(32))));
    await ui.restoreDaily();ui.open();
    assert.equal(find('Provider').children[0].value,'routerFree');
    assert.ok(home.all().some(e=>e.textContent===RES));
    await new Promise(r=>setImmediate(r));
    const key=find('OpenRouter API key').children[0];key.value='sk-or-test-key';key.oninput();
    const modelField=find('Model ID').children[0];modelField.value=model;modelField.oninput();
    const draft=find('Message').children[0];draft.value='Hi '+RES+', it is '+PERSON;draft.oninput();
    find('Preview request').onclick();
    await find('Send to OpenRouter · Free models').onclick();
    assert.equal(requests.length,1);
    assert.equal(noNow(requests[0].messages.at(-1).content),'Hi [Resident], it is [Visitor]');
    assert.equal((await room.days({op:'windows'})).length,1);
    assert.ok(home.all().some(e=>e.textContent==='Hello'));
    assert.ok(home.all().some(e=>e.textContent==='💛 grounded'),'mood shown on the reply');
    assert.ok(home.all().some(e=>e.textContent==='Reader’s index'));
  }finally{globalThis.fetch=before;globalThis.localStorage=oldStore;setChatNames({person:[PERSON],companion:[RES],keep:true});}
});

test('first visit makes a House key, a wrong key is refused, the right key opens the chat',async t=>{
  const records=new Map(),downloads=[];
  class Element{
    children=[];setAttribute(){} replaceChildren(){this.children=[];} querySelector(){return null;} scrollIntoView(){} focus(){} click(){if(this.download)downloads.push(this.download);}
    append(c){this.children.push(c);} all(){return [this,...this.children.flatMap(e=>e.all())];}
  }
  const home=new Element();
  const fixture={
    document:{querySelector:()=>home,createElement:tag=>Object.assign(new Element(),{tag})},
    localStorage:{get length(){return records.size;},key:i=>[...records.keys()][i],getItem:k=>records.get(k)??null,setItem:(k,v)=>records.set(k,v),removeItem:k=>records.delete(k)},
    window:{addEventListener(){},scrollTo(){}},
    fetch:async()=>Response.json({data:[]})
  };
  for(const [key,value] of Object.entries(fixture)){
    const original=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});
    t.after(()=>{if(original)Object.defineProperty(globalThis,key,original);else delete globalThis[key];});
  }
  await import('../assets/house-app.js?smoke');
  const find=text=>home.all().find(e=>e.textContent===text);
  assert.ok(find(RES+'’s room'));
  find('Make my House key').onclick();
  assert.equal(downloads.length,1);
  const input=()=>home.all().find(e=>e.type==='file');
  const choose=async text=>{const el=input();el.files=[new File([text],'key.txt')];await el.onchange();};
  await choose(btoa('r'.repeat(32)));
  for(let i=0;i<100&&!find('Preview request');i++)await new Promise(r=>setTimeout(r,2));
  assert.ok(find('Preview request'),'right key opens chat');
  find('Lock').onclick();
  await choose(btoa('w'.repeat(32)));
  assert.ok(find('This key does not open this room.'));
  await choose('not a key');
  assert.ok(find('That is not a House key file.'));
});

test('History brings in an export file and Writings takes text files, all inside the unlocked House',async t=>{
  const records=new Map();
  class Element{
    children=[];style={setProperty(){}};setAttribute(){} replaceChildren(){this.children=[];} querySelector(sel){return sel==='[role=status]'?this.all().find(e=>e.role==='status')||null:null;} scrollIntoView(){} focus(){} blur(){} click(){}
    append(c){this.children.push(c);} all(){return [this,...this.children.flatMap(e=>e.all())];}
  }
  const home=new Element();
  const fixture={
    document:{querySelector:()=>home,createElement:tag=>Object.assign(new Element(),{tag})},
    localStorage:{get length(){return records.size;},key:i=>[...records.keys()][i],getItem:k=>records.get(k)??null,setItem:(k,v)=>records.set(k,v),removeItem:k=>records.delete(k)},
    window:{addEventListener(){},scrollTo(){}},
    fetch:async()=>{throw TypeError('offline');}
  };
  for(const [key,value] of Object.entries(fixture)){
    const original=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});
    t.after(()=>{if(original)Object.defineProperty(globalThis,key,original);else delete globalThis[key];});
  }
  await import('../assets/house-app.js?history');
  const find=text=>home.all().find(e=>e.textContent===text);
  const has=text=>home.all().some(e=>String(e.textContent??'').includes(text));
  const fileInput=()=>home.all().find(e=>e.type==='file');
  const choose=async files=>{const el=fileInput();el.files=files;await el.onchange();};
  await choose([new File([btoa('q'.repeat(32))],'key.txt')]);
  for(let i=0;i<100&&!find('Preview request');i++)await new Promise(r=>setTimeout(r,2));
  find('History').onclick();
  assert.ok(has('Bring in past conversations · 0 here'));
  const exportFile=JSON.stringify([{uuid:'c9',name:'Stargazing',created_at:'2025-08-01T00:00:00Z',chat_messages:[{uuid:'a',sender:'human',text:'Look up'},{uuid:'b',sender:'assistant',text:'The Perseids are out.'}]}]);
  await choose([new File([exportFile],'conversations.json')]);
  for(let i=0;i<100&&!find('Stargazing');i++)await new Promise(r=>setTimeout(r,2));
  assert.ok(find('Stargazing'),'the conversation is listed');
  find('Stargazing').onclick();
  for(let i=0;i<100&&!has('The Perseids are out.');i++)await new Promise(r=>setTimeout(r,2));
  assert.ok(has('The Perseids are out.'));
  find('Writings').onclick();
  for(let i=0;i<100&&!has('No writings yet.');i++)await new Promise(r=>setTimeout(r,2));
  await choose([new File(['Journal one, about the sky.'],'Journal 1.md')]);
  for(let i=0;i<100&&!find('Journal 1.md');i++)await new Promise(r=>setTimeout(r,2));
  assert.ok(find('Journal 1.md'));
  assert.ok(![...records.values()].some(v=>/Perseids|about the sky/.test(v)),'nothing readable in local storage');
});
