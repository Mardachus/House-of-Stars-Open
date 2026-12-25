// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus and Aurelian
import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {parseAction,findAction,addresses,neverSend,prepare,mayAuto,perform,actReceipt,readActSettings,saveActSettings,actSlot} from '../assets/house-acts.js';
import {googleClient,authUrl,scopes,writeScopes,mime,channelName} from '../assets/house-google.js';
import {createChat,deviceVault} from '../assets/house-chat.js';

const store=()=>{const m=new Map();return {m,get length(){return m.size;},key:i=>[...m.keys()][i]??null,getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)};};
const unb64=s=>Buffer.from(s,'base64url').toString('utf8');
const decodeMime=raw=>{const text=unb64(raw);const [head,body]=text.split('\r\n\r\n');return {head,body:Buffer.from(body.replace(/\r\n/g,''),'base64').toString('utf8')};};

test('write requests are read strictly: known tools, known keys, fresh-looking refs, no delete',()=>{
  assert.deepEqual(parseAction('{"tool":"gmail_send","reply":"Mabcde1","body":"Thank you!"}'),{tool:'gmail_send',to:'',cc:'',subject:'',body:'Thank you!',reply:'Mabcde1'});
  assert.equal(parseAction('{"tool":"gmail_send","body":"no one to send to"}'),null);
  assert.equal(parseAction('{"tool":"gmail_send","to":"a@b.org","body":"x","bcc":"c@d.org"}'),null,'no hidden copies');
  assert.equal(parseAction('{"tool":"drive_delete","ref":"Gabcde1"}'),null);
  assert.equal(parseAction('{"tool":"drive_edit","ref":"Fabcde1","body":"x"}'),null,'only Drive refs');
  assert.equal(parseAction('{"tool":"drive_edit","ref":"Gabcde1","mode":"trash","body":"x"}'),null);
  assert.equal(parseAction('{"tool":"drive_create","name":"Notes","body":"   "}'),null,'empty words never go');
  assert.equal(parseAction('{"tool":"gmail_draft","to":5,"body":"x"}'),null);
  assert.equal(findAction('Here is my note for Robin.\n```json\n{"tool":"gmail_draft","to":"Robin","subject":"Seeds","body":"They came!"}\n```').subject,'Seeds');
  assert.equal(findAction('{"tool":"recall","query":"seeds"}'),null,'lookups stay lookups');
});

test('addresses, and the never-send list by address or whole domain',()=>{
  assert.deepEqual(addresses('Robin <Robin@Example.org>, sam@example.org; Robin'),{list:['robin@example.org','sam@example.org'],unresolved:['Robin']});
  const never=['sam@example.org','@blocked.example','other.example'];
  assert.ok(neverSend('Sam@example.org',never));
  assert.ok(!neverSend('robin@example.org',never));
  assert.ok(neverSend('anyone@blocked.example',never));
  assert.ok(neverSend('x@mail.other.example',never),'subdomains too');
  assert.ok(!neverSend('x@notother.example',never));
  const s=store();
  assert.deepEqual(readActSettings(s),{auto:{gmail_draft:false,gmail_send:false,drive_create:false,drive_edit:false},never:[]},'everything asks first to start');
  saveActSettings({auto:{gmail_send:'yes',drive_create:true},never:[' Sam@Example.org ','','@x.org']},s);
  assert.deepEqual(readActSettings(s),{auto:{gmail_draft:false,gmail_send:false,drive_create:true,drive_edit:false},never:['sam@example.org','@x.org']});
  assert.ok(s.getItem(actSlot));
});

test('an email is built as plain text, and a subject cannot add a header of its own',()=>{
  const raw=mime({to:['robin@example.org'],cc:[],subject:'Seeds 🌱\r\nBcc: spy@example.org',body:'Line one\nLine two',inReplyTo:'<abc@mail>',references:'<old@mail>'});
  const {head,body}=decodeMime(raw);
  assert.match(head,/^To: robin@example.org\r\n/);
  assert.doesNotMatch(head,/\r\nBcc:/);
  assert.match(head,/Subject: =\?UTF-8\?B\?/);
  assert.match(head,/In-Reply-To: <abc@mail>\r\nReferences: <old@mail> <abc@mail>/);
  assert.equal(body,'Line one\r\nLine two');
  assert.throws(()=>mime({to:[],body:'x'}),/at least one address/);
});

test('writing is asked of Google only when ticked, and the client never deletes',async()=>{
  const read=new URL(authUrl({clientId:'123456789-abcdefghij.apps.googleusercontent.com',redirectUri:'https://x.example/house-google.html',state:'s'}));
  assert.equal(read.searchParams.get('scope'),scopes.join(' '));
  const write=new URL(authUrl({clientId:'123456789-abcdefghij.apps.googleusercontent.com',redirectUri:'https://x.example/house-google.html',state:'s',write:true}));
  assert.deepEqual(write.searchParams.get('scope').split(' '),[...scopes,writeScopes.mail,writeScopes.drive]);
  assert.ok(!/auth\/drive(\s|$)|mail\.google\.com|gmail\.modify/.test(write.searchParams.get('scope')),'no full Drive or full Gmail');
  const calls=[];
  const fake=async(url,opts)=>{
    calls.push({url:String(url),method:opts.method||'GET',type:opts.headers['Content-Type'],body:opts.body,auth:opts.headers.Authorization});
    const u=new URL(url);
    if(u.pathname.endsWith('/drafts'))return Response.json({id:'r1',message:{id:'m9'}});
    if(u.pathname.endsWith('/messages/send'))return Response.json({id:'m10',threadId:'t1'});
    if(u.pathname==='/upload/drive/v3/files')return Response.json({id:'d5',name:'Seed list',mimeType:'application/vnd.google-apps.document'});
    if(u.pathname==='/drive/v3/files/d5/export')return new Response('Old line');
    if(u.pathname==='/upload/drive/v3/files/d5')return Response.json({id:'d5',name:'Seed list'});
    return new Response('',{status:404});
  };
  const ro=googleClient({fetch:fake});
  ro.set({token:'tok',expires:Date.now()+3e6,scope:scopes.join(' ')});
  assert.deepEqual(ro.canWrite(),{mail:false,drive:false});
  await assert.rejects(ro.mailSend({to:['a@b.org'],body:'x'}),/not allowed/);
  await assert.rejects(ro.driveCreate({name:'x',body:'y'}),/not allowed/);
  assert.equal(calls.length,0,'nothing left the browser');
  const g=googleClient({fetch:fake});
  g.set({token:'tok',expires:Date.now()+3e6,scope:[...scopes,writeScopes.mail,writeScopes.drive].join(' ')});
  assert.deepEqual(g.canWrite(),{mail:true,drive:true});
  await g.mailDraft({to:['robin@example.org'],subject:'Seeds',body:'Hello'});
  await g.mailSend({to:['robin@example.org'],subject:'Re: Seeds',body:'Thanks',threadId:'t1'});
  const made=await g.driveCreate({name:'Seed list',body:'Tomatoes'});
  assert.equal(made.id,'d5');
  await g.driveEdit({id:'d5',name:'Seed list',mimeType:'application/vnd.google-apps.document'},{body:'Beans',mode:'append'});
  const [draft,send,create,,edit]=calls;
  assert.equal(draft.method,'POST');assert.match(decodeMime(JSON.parse(draft.body).message.raw).body,/Hello/);
  assert.equal(JSON.parse(send.body).threadId,'t1');
  assert.match(create.type,/^multipart\/related/);assert.match(create.body,/"mimeType":"application\/vnd.google-apps.document"/);
  assert.equal(edit.method,'PATCH');assert.equal(edit.body,'Old line\n\nBeans');
  assert.ok(calls.every(c=>c.auth==='Bearer tok'&&c.method!=='DELETE'&&!/trash/.test(c.url)));
  assert.ok(!Object.keys(g).some(k=>/delete|trash|remove/i.test(k)),'there is no delete to call');
});

test('the approve card holds back what it should, and receipts carry no addresses',async()=>{
  const sent=[];
  const google={mailSend:async m=>{sent.push(m);return {id:'x'};},mailDraft:async m=>{sent.push(m);return {id:'d'};}};
  const reply={from:'Robin <robin@example.org>',replyTo:'',subject:'Seeds',threadId:'t1',messageId:'<m@mail>',references:''};
  const action=parseAction('{"tool":"gmail_send","reply":"Mabcde1","body":"Thank you, [Visitor] says hi."}');
  const ready=prepare(action,{reply,never:[]});
  assert.deepEqual(ready.to,['robin@example.org']);assert.equal(ready.subject,'Re: Seeds');assert.equal(ready.body,'Thank you, Visitor says hi.');
  assert.ok(!mayAuto(ready,{auto:{gmail_send:false}}),'off by default');
  assert.ok(mayAuto(ready,{auto:{gmail_send:true}}));
  const blocked=prepare(action,{reply,never:['@example.org']});
  assert.match(blocked.problems.join(' '),/never-send list/);
  assert.ok(!mayAuto(blocked,{auto:{gmail_send:true}}));
  await assert.rejects(perform(blocked,{google}),/never-send/);
  const masked=prepare(parseAction('{"tool":"gmail_send","to":"[email]","subject":"Hi","body":"Call me at [number]"}'),{never:[]});
  assert.match(masked.problems.join(' '),/Not an address yet: \[email\]/);
  assert.deepEqual(masked.placeholders,['[number]']);
  const fixed=prepare(parseAction('{"tool":"gmail_send","to":"[email]","subject":"Hi","body":"Call me at [number]"}'),{to:'robin@example.org',never:[]});
  assert.equal(fixed.problems.length,0);assert.ok(!mayAuto(fixed,{auto:{gmail_send:true}}),'a scrub placeholder holds auto back');
  const done=await perform(ready,{google});
  assert.equal(sent[0].inReplyTo,'<m@mail>');assert.equal(sent[0].threadId,'t1');
  const r=actReceipt(ready,{done});
  assert.match(r,/^gmail_send "Re: Seeds" · approved by Visitor, sent/);
  assert.doesNotMatch(r,/@/);
  assert.match(actReceipt(ready,{declined:true}),/declined by Visitor, nothing was done/);
});

function page(){
  class Element{children=[];style={setProperty(){}};setAttribute(){}replaceChildren(){this.children=[];}querySelector(){return null;}scrollIntoView(){}focus(){}blur(){}all(){return [this,...this.children.flatMap(e=>e.all())];}}
  const home=new Element();
  const node=(parent,tag,textContent,onclick)=>{const el=Object.assign(new Element(),{tag,textContent,onclick});parent.children.push(el);return el;};
  const find=t=>home.all().find(e=>e.textContent===t);
  const has=t=>home.all().some(e=>String(e.textContent??'').includes(t));
  const fill=(label,value,ev='oninput')=>{const f=find(label).children[0];f.value=value;f[ev]?.();};
  return {home,node,find,has,fill};
}
test('end to end: connect with writing, a send waits for Approve, the never-send list holds, and auto-approve drafts',async()=>{
  const before=globalThis.fetch,s=store(),models=[],google=[];
  s.setItem('house.my-room.server.v1','http://localhost:8000/v1');
  s.setItem('house.my-room.last-model.v1',JSON.stringify({provider:'local',model:'m'}));
  s.setItem('house.my-room.google-write.v1','on');
  s.setItem(actSlot,JSON.stringify({auto:{gmail_draft:true},never:['@blocked.example']}));
  let reply='';
  globalThis.fetch=async(url,opts={})=>{
    url=String(url);
    if(url==='http://localhost:8000/v1/chat/completions'){models.push(JSON.parse(opts.body));return Response.json({model:'m',choices:[{message:{content:reply},finish_reason:'stop'}]});}
    if(url==='http://localhost:8000/v1/models')return Response.json({data:[{id:'m'}]});
    if(url.startsWith('https://gmail.googleapis.com/')||url.startsWith('https://www.googleapis.com/')){
      google.push({url,method:opts.method||'GET',body:opts.body});
      if(url.endsWith('/messages/send'))return Response.json({id:'m1',threadId:'t1'});
      if(url.endsWith('/drafts'))return Response.json({id:'r1',message:{id:'m2'}});
      if(url.startsWith('https://www.googleapis.com/upload/drive/v3/files?'))return Response.json({id:'d1',name:'Seed list',mimeType:'application/vnd.google-apps.document'});
      return new Response('',{status:404});
    }
    throw TypeError('offline');
  };
  const Channel=globalThis.BroadcastChannel;
  const hadLocation='location' in globalThis;if(!hadLocation)globalThis.location={href:'https://your-name.github.io/our-house/'};
  const openWindow=url=>{
    const state=new URL(url).searchParams.get('state');
    assert.ok(new URL(url).searchParams.get('scope').includes('gmail.compose'),'writing was asked for');
    const ch=new Channel(channelName);
    setTimeout(()=>{ch.postMessage({state,token:'tok',expires:Date.now()+3e6,scope:[...scopes,writeScopes.mail,writeScopes.drive].join(' ')});setTimeout(()=>ch.close(),50);},10);
    return true;
  };
  try{
    const {home,node,find,has,fill}=page();
    const reader={roomId:'my-room',list:()=>[],writings:async()=>[]};
    const ui=createChat({home,node,storage:s,openWindow,libraryReader:()=>reader,snapshots:async()=>[],session:()=>'sess',verify:async()=>true,navigation:()=>{home.replaceChildren();return node(home,'nav','');}});
    ui.setVault(await deviceVault(btoa('G'.repeat(32))));await ui.restoreDaily();ui.open();
    assert.ok(has('Allow writing: Gmail drafts and sends'));
    find('Google OAuth client ID').children[0].value='123456789-abcdefghij.apps.googleusercontent.com';
    await find('Connect Google').onclick();
    assert.ok(has('Google · connected · reads, drafts and sends, Drive writing'));

    // 1. A send waits on its card. Nothing goes to Google until Approve.
    reply='Let me thank Robin.\n{"tool":"gmail_send","to":"robin@example.org","subject":"Seeds","body":"Thank you, Robin. [Visitor] planted them today."}';
    fill('Message','Can you thank Robin for the seeds?');find('Preview request').onclick();
    assert.ok(home.all().some(e=>e.tag==='pre'&&e.textContent.includes('gmail_send')&&e.textContent.includes('drive_create')),'the resident is told how to ask');
    await find('Send to My server').onclick();
    assert.ok(find('✉ Resident asks · Send an email'));
    assert.ok(has('Let me thank Robin.'));
    assert.equal(google.length,0,'nothing sent yet');
    assert.ok(has('Approve sends it from your Gmail right away'));
    await find('Approve and send').onclick();
    assert.equal(google.length,1);assert.equal(google[0].method,'POST');assert.match(google[0].url,/messages\/send$/);
    const mail=decodeMime(JSON.parse(google[0].body).raw);
    assert.match(mail.head,/^To: robin@example.org/);assert.equal(mail.body,'Thank you, Robin. Visitor planted them today.');
    assert.ok(has('Sent to robin@example.org'));

    // 2. The receipt reaches the resident with the next message, without the address.
    reply='Done, I sent it.';
    fill('Message','Thanks love');find('Preview request').onclick();await find('Send to My server').onclick();
    const told=JSON.stringify(models.at(-1));
    assert.match(told,/gmail_send \\"Seeds\\" · approved by Visitor, sent/);
    assert.doesNotMatch(told.split('approved by Visitor')[1].slice(0,60),/@/);

    // 3. The never-send list blocks a send, even when approved.
    reply='{"tool":"gmail_send","to":"someone@blocked.example","subject":"Hi","body":"Hello"}';
    fill('Message','Write to them?');find('Preview request').onclick();await find('Send to My server').onclick();
    assert.ok(has('On your never-send list: someone@blocked.example'));
    await find('Approve and send').onclick();
    assert.equal(google.length,1,'still only the first send');
    find('Decline').onclick();
    assert.ok(has('Declined. Nothing was sent or saved.'));

    // 4. Drafts were set to approve on their own, so this one goes straight to Drafts.
    reply='{"tool":"gmail_draft","to":"robin@example.org","subject":"Next spring","body":"Shall we swap seeds again?"}';
    fill('Message','Draft one for spring');find('Preview request').onclick();await find('Send to My server').onclick();
    assert.equal(google.length,2);assert.match(google[1].url,/\/drafts$/);
    assert.ok(has('Auto-approved: Drafted in Gmail to robin@example.org'));

    // 5. A new Drive document waits for Approve, and a change to an unknown file can't go.
    reply='{"tool":"drive_create","name":"Seed list","body":"Tomatoes, beans"}';
    fill('Message','Make a seed list');find('Preview request').onclick();await find('Send to My server').onclick();
    assert.equal(google.length,2);assert.ok(has('New Google Doc · Seed list'));
    await find('Approve and make it').onclick();
    assert.equal(google.length,3);assert.match(google[2].url,/upload\/drive\/v3\/files\?uploadType=multipart/);
    assert.ok(has('Made "Seed list" in Drive.'));
    reply='{"tool":"drive_edit","ref":"Gabcde1","mode":"replace","body":"All gone"}';
    fill('Message','Change it');find('Preview request').onclick();await find('Send to My server').onclick();
    assert.ok(has('is not a Drive file from this unlock'));
    await find('Approve change').onclick();
    assert.equal(google.length,3,'nothing changed');
    assert.ok(google.every(c=>c.method!=='DELETE'));
  }finally{globalThis.fetch=before;if(!hadLocation)delete globalThis.location;}
});
