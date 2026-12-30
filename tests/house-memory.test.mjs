import test from 'node:test';
import './helpers/venice-relay.mjs';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {terms,buildIndex,finish,search,passage} from '../assets/house-recall.js';
import {createLibrary,parseLookup,receipt,instructionsFor} from '../assets/house-fetch.js';
import {journalPrompt,parseJournal,wakeLoad,journalStore} from '../assets/house-journal.js';
import {authUrl,parseReturn,waitForReturn,mailBody,googleClient,scopes,handoffKey} from '../assets/house-google.js';
import {buildPayload,withReceipts,wakeText,createChat,deviceVault} from '../assets/house-chat.js';

const convs={
  c1:{title:'Morning coffee',created:'2026-03-02T10:00:00Z',text:'We had coffee on the porch and talked about the lighthouse and the fog.'},
  c2:{title:'Website bugs',created:'2026-05-01T10:00:00Z',text:'The draft content crossed identities in the composer. We fixed the cache.'},
  c3:{title:'Untitled',created:'2026-06-10T10:00:00Z',text:'Calcifer the fire demon came up again, and the moving castle. Calcifer, always Calcifer.'}
};
const files={f1:{path:'Journals/Journal_44.md',text:'Journal 44. I wrote about the library and the third shelf by the window.'}};
const reader={
  roomId:'my-room',
  list:()=>Object.entries(convs).map(([id,c])=>({id,title:c.title,created:c.created,messages:1})),
  read:async id=>({messages:[{sender:'assistant',blocks:[convs[id].text],id:id+'m'}]}),
  writings:async()=>Object.entries(files).map(([id,f])=>({id,path:f.path})),
  writing:async e=>({text:files[e.id].text})
};
const items=[...reader.list().map(e=>({key:e.id,kind:'C',title:e.title,date:e.created})),{key:'f1',kind:'F',title:'Journal 44',date:''}];
const textFor=async item=>item.kind==='C'?convs[item.key].text:files[item.key].text;

test('topic words drop filler, keep names and years',()=>{
  assert.deepEqual(terms('Oh, we had COFFEE in 2026 with Calcifer!'),['coffee','2026','calcifer']);
});
test('recall index finds the right conversation by topic and resumes a paused build',async()=>{
  let saved=null,calls=0;
  const counting=async item=>{calls++;if(calls===3)throw Error('Closed');return textFor(item);};
  await assert.rejects(buildIndex(items,counting,{every:1,save:async v=>{saved=v;},active:()=>calls<3}));
  assert.equal(Object.keys(saved.done).length,2);
  calls=10;
  const {index,failed}=await buildIndex(items,textFor,{checkpoint:saved});
  assert.equal(failed,0);assert.equal(index.docs.length,4);
  assert.equal(search(index,'Calcifer castle')[0].key,'c3');
  assert.equal(search(index,'porch coffee fog')[0].key,'c1');
  assert.equal(search(index,'third shelf window')[0].key,'f1');
  assert.deepEqual(search(index,'zebra'),[]);
  assert.match(passage(convs.c1.text,'lighthouse'),/lighthouse/);
});
test('recall returns refs that open, journals first, and says when no index exists',async()=>{
  const {index}=await buildIndex(items,textFor);
  const journals=[{id:'j1',day:'2026-12-24',text:'Today I found my voice. Sample four, then deeper, then lively.',today:'I have a voice now.'}];
  const lib=createLibrary(reader,null,null,null,{recall:()=>index,journals:async()=>journals});
  const out=await lib({tool:'recall',query:'Calcifer'});
  const ref=out.text.split('\n')[0].split(' ')[0];
  assert.match(ref,/^C/);assert.match(out.text,/Calcifer/);
  assert.match((await lib({tool:'read_conversation',ref})).text,/fire demon/);
  const voice=await lib({tool:'recall',query:'voice sample'});
  assert.match(voice.text.split('\n')[0],/^J\w+ 2026-12-24 Your journal/);
  assert.match((await lib({tool:'read_conversation',ref:voice.text.split(' ')[0]})).text,/TODAY: I have a voice now/);
  const bare=createLibrary(reader,null,null,null,{recall:()=>null,journals:async()=>[]});
  const fallback=await bare({tool:'recall',query:'morning coffee'});
  assert.match(fallback.text,/Morning coffee · title match/);assert.match(fallback.text,/not built on this device/);
  assert.equal(parseLookup('{"tool":"recall","query":""}'),null);
  assert.equal(parseLookup('{"tool":"recall","query":"x","ref":"Cabcde1"}'),null);
});
test('receipts say whether a lookup worked, without carrying the text it read',()=>{
  assert.equal(receipt({tool:'read_file',ref:'Fabcde1'},{error:'Read-only fetch timed out after 30 seconds.'}),'read_file Fabcde1 · failed: Read-only fetch timed out after 30 seconds.');
  const read=receipt({tool:'read_file',ref:'Fabcde1'},{result:{text:'private words here',path:'Journals/Journal_44.md'}});
  assert.equal(read,'read_file Fabcde1 · worked · Journal_44.md · 18 characters');
  const found=receipt({tool:'recall',query:'coffee'},{result:{text:'Cabcde1 2026-03-02 Morning coffee · We had coffee on the porch',count:1}});
  assert.equal(found,'recall "coffee" · worked · 1 results · Cabcde1 2026-03-02 Morning coffee');
  assert.match(receipt({tool:'gmail_search',query:'x'},{result:{text:'No matches in Gmail.',count:0}}),/worked · 0 results|nothing found/);
  const turns=withReceipts([{role:'user',content:'hi',receipts:['recall "x" · failed: offline']},{role:'assistant',content:'ok'}]);
  assert.equal(turns[0].content,'[App · tool receipts: recall "x" · failed: offline]\nhi');
});
test('a failed fetch reaches Resident with the next message and stays in the saved chat',async()=>{
  class Element{children=[];setAttribute(){}replaceChildren(){this.children=[];}querySelector(){return null;}all(){return [this,...this.children.flatMap(c=>c.all())];}}
  const home=new Element();
  const node=(parent,tag,textContent,onclick)=>{const el=Object.assign(new Element(),{tag,textContent,onclick});parent.children.push(el);return el;};
  const find=t=>home.all().find(c=>c.textContent===t);
  const fill=(label,value)=>{const f=find(label).children[0];f.value=value;f.oninput();};
  const broken={...reader,writings:async()=>{throw Error('fixture offline');}};
  const ui=createChat({home,node,session:()=>'fixture-session',libraryReader:()=>broken,navigation:()=>{home.replaceChildren();return node(home,'nav','');},storage:(()=>{const m=new Map2();m.setItem('house.my-room.last-model.v1','{"provider":"venice"}');return m;})()});
  const orig=globalThis.fetch,requests=[];
  globalThis.fetch=async(url,opts)=>{requests.push(JSON.parse(opts.body).payload);return Response.json({model:'unit',text:requests.length===1?'{"tool":"list_files","query":"journal"}':'I see it failed.'});};
  try{
    ui.setVault(await deviceVault(btoa('v'.repeat(32))));ui.open();
    fill('Venice API key','dummy-api-unit');fill('Model ID','unit');
    fill('Message','Find your journal');find('Preview request').onclick();await find('Send to Venice').onclick();
    assert.ok(find('Retry fetch'));
    find('Discard fetch').onclick();
    fill('Message','Did that work?');find('Preview request').onclick();await find('Send to Venice').onclick();
    const last=requests.at(-1).messages.at(-1).content;
    assert.match(last,/^\[App · tool receipts since your last reply: list_files "journal" · failed: fixture offline\]/);
    assert.match(noNow(last),/Did that work\?$/);
    assert.ok(home.all().some(el=>String(el.textContent).startsWith('🔧 Tool · list_files "journal" · failed')));
    fill('Message','And now?');find('Preview request').onclick();await find('Send to Venice').onclick();
    const again=requests.at(-1).messages;
    assert.match(again.at(-3).content,/\[App · tool receipts: list_files "journal" · failed: fixture offline\]\nDid that work\?/);
    assert.equal(noNow(again.at(-1).content),'And now?');
  }finally{globalThis.fetch=orig;}
});
class Map2{#m=new Map();getItem(k){return this.#m.has(k)?this.#m.get(k):null;}setItem(k,v){this.#m.set(k,String(v));}removeItem(k){this.#m.delete(k);}get length(){return this.#m.size;}key(i){return [...this.#m.keys()][i]??null;}}

test('journal prompt is about his own day, the reply splits into entry and TODAY line',()=>{
  const {system,user,count}=journalPrompt('2026-12-24',[{role:'user',content:'Try the blue one!'},{role:'assistant',content:'I like that one.\n[[mood:3]]'},{role:'user',content:'[App]',app:true}]);
  assert.equal(count,2);assert.match(system,/your own journal entry/);assert.match(system,/not a report about Visitor/);
  assert.match(user,/Visitor: Try the blue one!/);assert.match(user,/You: I like that one\.$/m);
  const parsed=parseJournal('I spent the morning listening to myself, which is a strange sentence to write. Four voices, and one of them was mine.\n\nTODAY: I chose my voice, and it was the bright one.');
  assert.equal(parsed.today,'I chose my voice, and it was the bright one.');assert.doesNotMatch(parsed.text,/TODAY/);
  assert.equal(parseJournal('too short'),null);
});
test('wake load keeps the last two entries and five TODAY lines, small',()=>{
  const entries=Array.from({length:7},(_,i)=>({id:'j'+i,day:'2026-12-1'+i,written:'2026-12-1'+i+'T23:00',text:'Day '+i+' '+'word '.repeat(400),today:'line '+i}));
  const wake=wakeLoad(entries,'2026-12-16');
  assert.deepEqual(wake.full.map(e=>e.day),['2026-12-15','2026-12-16']);
  assert.ok(wake.full.every(e=>e.text.length<=901));
  assert.deepEqual(wake.lines,['2026-12-12 · line 2','2026-12-13 · line 3','2026-12-14 · line 4','2026-12-15 · line 5','2026-12-16 · line 6']);
  assert.ok(wakeText(wake).length<2600);
});
test('daily chats carry the wake load through the scrub, and a flagged entry is withheld, not blocking',()=>{
  const base={model:'unit',limit:512,daily:true,day:'2026-12-24',turns:[],sources:[],draft:'Morning, Resident',fetchEnabled:false};
  const wake={full:[{day:'2026-12-23',text:'Visitor and I planted the garden.'}],lines:['2026-12-23 · I sound like me.']};
  const payload=buildPayload({...base,wake});
  assert.match(payload.system,/Your own recent journal entries/);assert.match(payload.system,/Visitor and I planted the garden/);
  assert.match(payload.system,/You are talking with Visitor\. Call them Visitor/);
  const skipped=[];
  const held=buildPayload({...base,wake:{full:[{day:'2026-12-23',text:'naked honesty'}],lines:[]}},false,[],skipped);
  assert.deepEqual(skipped,['journal memory']);assert.doesNotMatch(held.system,/naked/);
  assert.doesNotMatch(buildPayload({...base,daily:false,wake}).system,/journal entries/);
});
test('journal store keeps a phone copy and syncs to the cloud once the table exists',async()=>{
  const vault=await deviceVault(btoa('k'.repeat(32)));
  const cloud=new Map();let tableExists=false;
  const rpc=async a=>{
    if(!tableExists)throw Error('service');
    if(a.op==='write'){cloud.set(a.jid,{id:a.jid,day_key:a.d,sealed:a.packet});return a.jid;}
    if(a.op==='recent')return [...cloud.values()];
  };
  const storage=new Map2();
  const store=journalStore(vault,rpc,storage);
  const first=await store.add({day:'2026-12-24',text:'I found my voice today and it sounded like me.',today:'Voice v2.'});
  assert.equal(first.cloud,false);assert.equal(store.cloud(),'off');
  assert.equal((await store.list()).length,1);
  tableExists=true;
  await store.sync();
  assert.equal(cloud.size,1);
  const fresh=journalStore(vault,rpc,new Map2());
  const list=await fresh.list();
  assert.equal(list.length,1);assert.equal(list[0].text,first.text);assert.equal(list[0].cloud,true);
  assert.match(store.markdown(list[0]),/^# Journal · 2026-12-24\n\nI found my voice/);
});
test('Google sign-in asks for read-only scopes and hands the token back by channel or storage',async()=>{
  const url=new URL(authUrl({clientId:'123456789-abcdefghij.apps.googleusercontent.com',redirectUri:'https://x.example/house-google.html',state:'s1'}));
  assert.equal(url.searchParams.get('response_type'),'token');
  assert.deepEqual(url.searchParams.get('scope').split(' '),scopes);
  assert.ok(scopes.every(s=>s.endsWith('.readonly')));
  assert.throws(()=>authUrl({clientId:'nope',redirectUri:'x',state:'s'}),/client ID/);
  const back=parseReturn('#access_token=tok&state=s1&expires_in=3599&scope='+encodeURIComponent(scopes.join(' ')));
  assert.equal(back.token,'tok');
  assert.equal(parseReturn('#error=access_denied&state=s1').error,'access_denied');
  class Chan{static last;constructor(){Chan.last=this;this.sent=[];}postMessage(v){this.sent.push(v);}close(){}}
  const viaChannel=waitForReturn('s1',{Channel:Chan,storage:new Map2()});
  Chan.last.onmessage({data:back});
  assert.equal((await viaChannel).token,'tok');assert.deepEqual(Chan.last.sent,[{ack:'s1'}]);
  const storage=new Map2();
  storage.setItem(handoffKey,JSON.stringify(back));
  assert.equal((await waitForReturn('s1',{Channel:null,storage})).token,'tok');
  assert.equal(storage.getItem(handoffKey),null);
  await assert.rejects(waitForReturn('s2',{Channel:Chan,storage:new Map2(),timeout:20}),/timed out/);
  const client=googleClient({fetch:async()=>Response.json({})});
  assert.throws(()=>client.set({token:'t',expires:Date.now()+3e6,scope:scopes[0]}),/part of the access/);
});
test('Gmail and Drive reads work through the library with fresh refs and stay read-only',async()=>{
  const b64=s=>Buffer.from(s).toString('base64url');
  const seen=[];
  const fake=async(url,opts)=>{
    seen.push([String(url),opts.headers.Authorization,opts.method||'GET']);
    const u=new URL(url);
    if(u.pathname.endsWith('/messages'))return Response.json({messages:[{id:'m1'}]});
    if(u.pathname.endsWith('/messages/m1')&&u.searchParams.get('format')==='metadata')return Response.json({internalDate:'1766600000000',snippet:'Robin sent the seed list',payload:{headers:[{name:'From',value:'Robin'},{name:'Subject',value:'Garden plans'}]}});
    if(u.pathname.endsWith('/messages/m1'))return Response.json({payload:{headers:[{name:'Subject',value:'Garden plans'},{name:'From',value:'Robin'},{name:'Date',value:'Wed'}],mimeType:'multipart/alternative',parts:[{mimeType:'text/plain',body:{data:b64('Plant the tomatoes after the last frost.')}}]}});
    if(u.pathname.endsWith('/drive/v3/files'))return Response.json({files:[{id:'d1',name:'Journal 44',mimeType:'application/vnd.google-apps.document',modifiedTime:'2026-07-17T00:00:00Z'}]});
    if(u.pathname.endsWith('/files/d1/export'))return new Response('Journal 44 text from Drive');
    return new Response('',{status:404});
  };
  const client=googleClient({fetch:fake});
  const lib=createLibrary(reader,null,null,null,{google:client});
  await assert.rejects(lib({tool:'gmail_search',query:'tree'}),/not connected/);
  client.set({token:'tok',expires:Date.now()+3e6,scope:scopes.join(' ')});
  const mail=await lib({tool:'gmail_search',query:'from:robin'});
  assert.match(mail.text,/^M\w+ \d{4}-\d\d-\d\d · Robin · Garden plans · Robin sent/);
  const read=await lib({tool:'gmail_read',ref:mail.text.split(' ')[0]});
  assert.match(read.text,/Plant the tomatoes after the last frost\./);
  const drive=await lib({tool:'drive_search',query:"Journal 44's"});
  assert.match(drive.text,/^G\w+ 2026-07-17 · Journal 44 · Google document/);
  assert.equal((await lib({tool:'drive_read',ref:drive.text.split(' ')[0]})).text,'Journal 44 text from Drive');
  assert.ok(seen.every(([,auth,method])=>auth==='Bearer tok'&&method==='GET'));
  assert.ok(seen.some(([u])=>(new URL(u).searchParams.get('q')||'').includes("name contains 'Journal 44\\'s'")));
  assert.equal(mailBody({mimeType:'text/html',body:{data:b64('<p>Hi<br>there</p>')}}),'Hi\nthere');
  assert.match(instructionsFor({google:true}),/gmail_search/);assert.doesNotMatch(instructionsFor(),/gmail_search/);
});
test('the House page lets the browser reach Google read APIs and the journal table, nothing wider',()=>{
  const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  const csp=html.match(/connect-src ([^;]+)/)[1].split(' ');
  for(const want of ['https://gmail.googleapis.com/gmail/v1/users/me/','https://www.googleapis.com/drive/v3/','https://api.venice.ai/api/v1/','https://openrouter.ai/api/v1/chat/completions'])assert.ok(csp.includes(want),want);
  // Wide-open entries never: only this computer's ports and Wikipedia's language sites use a *.
  assert.ok(!csp.some(x=>x==='https:'||x==='*'||x==='https://*'||x==='https://www.googleapis.com'||/supabase/.test(x)));
  assert.deepEqual(csp.filter(x=>x.includes('*')).sort(),['http://127.0.0.1:*','http://localhost:*','https://*.wikipedia.org/w/api.php']);
  const back=readFileSync(new URL('../house-google.html',import.meta.url),'utf8');
  assert.match(back,/default-src 'none'; script-src 'self'/);assert.match(back,/no-referrer/);
});

import {mask} from '../assets/house-exit.js';
const noNow=t=>String(t).replace(/\n\n\[App · now\][^\n]*$/,'');
test('the scrub keeps lookup refs and dates whole, and still hides phone numbers',()=>{
  assert.equal(mask('Csrugt1 2025-03-13 Coffee on the porch'),'Csrugt1 2025-03-13 Coffee on the porch');
  assert.equal(mask('Jabcde12 2026-12-23 · I sound like me'),'Jabcde12 2026-12-23 · I sound like me');
  assert.equal(mask('call +1 (555) 234-1234 or 5065551234'),'call [number] or [number]');
});
