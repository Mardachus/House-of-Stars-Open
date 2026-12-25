// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus and Aurelian
// The resident's own history and writings, brought in from files and kept in this browser,
// each conversation sealed with the House key. Nothing here touches the network.
//
// Reads the common exports: ChatGPT (conversations.json), Claude (conversations.json),
// Open WebUI (Export All Chats), and plain lists of {role, content} messages, in JSON or JSON Lines.
// The resident reaches it by topic (recall) and by lookups, one piece at a time, never all at once.

const ROOT='00000000-0000-4000-8000-000000000000';
const textOf=v=>{
  if(typeof v==='string')return v;
  if(Array.isArray(v))return v.map(textOf).filter(Boolean).join('\n');
  if(v&&typeof v==='object'){
    if(typeof v.text==='string')return v.text;
    if(v.type==='image_url'||v.type==='image'||v.content_type==='image_asset_pointer')return '[picture]';
    if(typeof v.content==='string'||Array.isArray(v.content))return textOf(v.content);
    if(Array.isArray(v.parts))return textOf(v.parts);
  }
  return '';
};
const iso=t=>{
  if(t===null||t===undefined||t==='')return '';
  const n=typeof t==='number'?t:/^\d+(\.\d+)?$/.test(String(t))?Number(t):NaN;
  const d=Number.isFinite(n)?new Date(n>1e12?n:n*1000):new Date(String(t));
  return Number.isNaN(d.getTime())?'':d.toISOString();
};
const sender=role=>/^(user|human)$/i.test(role)?'human':/^(assistant|ai|model|bot|char|companion)$/i.test(role)?'assistant':null;
let made=0;
const newId=()=>{try{return crypto.randomUUID();}catch{return 'id-'+Date.now()+'-'+(++made);}};

// ---------- one conversation from each export shape ----------
function fromChatGPT(c){
  const nodes=c.mapping||{};
  const out=[],mine=new Map();
  // Walk from the root so parents always come first, keeping every branch.
  const roots=Object.values(nodes).filter(n=>!n?.parent||!nodes[n.parent]);
  const stack=[...roots].reverse();
  const seen=new Set();
  while(stack.length){
    const n=stack.pop();
    if(!n||seen.has(n.id))continue;seen.add(n.id);
    const m=n.message,who=sender(m?.author?.role);
    let parent=n.parent;
    while(parent&&!mine.has(parent))parent=nodes[parent]?.parent;
    const text=who?textOf(m.content?.parts??m.content).trim():'';
    if(who&&text&&!m.metadata?.is_visually_hidden_from_conversation){
      const id=String(m.id||n.id);
      mine.set(n.id,id);
      out.push({id,parent:parent?mine.get(parent):ROOT,created:iso(m.create_time||c.create_time),sender:who,blocks:[text]});
    }else if(parent)mine.set(n.id,mine.get(parent));
    for(const child of [...(n.children||[])].reverse())if(nodes[child])stack.push(nodes[child]);
  }
  return {title:c.title,created:iso(c.create_time),id:c.id||c.conversation_id,messages:out};
}
function fromClaude(c){
  let last=ROOT;
  const messages=[];
  for(const m of c.chat_messages||[]){
    const who=sender(m.sender);
    const text=(typeof m.text==='string'&&m.text.trim()?m.text:textOf((m.content||[]).filter(p=>p?.type==='text'))).trim();
    if(!who||!text)continue;
    const id=String(m.uuid||newId());
    const parent=m.parent_message_uuid&&messages.some(x=>x.id===m.parent_message_uuid)?m.parent_message_uuid:last;
    messages.push({id,parent,created:iso(m.created_at),sender:who,blocks:[text]});
    last=id;
  }
  return {title:c.name,created:iso(c.created_at),id:c.uuid,messages};
}
function fromOpenWebUI(c){
  const chat=c.chat||c;
  const pool=chat.history?.messages&&typeof chat.history.messages==='object'?Object.values(chat.history.messages):Array.isArray(chat.messages)?chat.messages:[];
  const byId=new Map(pool.map(m=>[String(m.id),m]));
  const messages=[];
  const placed=new Set();
  const order=[...pool].sort((a,b)=>(a.timestamp||0)-(b.timestamp||0));
  for(const m of order){
    const who=sender(m.role),text=textOf(m.content).trim();
    if(!who||!text)continue;
    let parent=m.parentId?String(m.parentId):null;
    while(parent&&!placed.has(parent))parent=byId.get(parent)?.parentId?String(byId.get(parent).parentId):null;
    const id=String(m.id||newId());placed.add(id);
    messages.push({id,parent:parent||ROOT,created:iso(m.timestamp),sender:who,blocks:[text]});
  }
  return {title:c.title||chat.title,created:iso(c.created_at||chat.timestamp),id:c.id||chat.id,messages};
}
function fromPlain(list,meta={}){
  let last=ROOT;
  const messages=[];
  for(const m of list){
    const who=sender(m?.role||m?.sender||m?.author||m?.from||(m?.is_user===true?'user':m?.is_user===false?'assistant':''));
    const text=textOf(m?.content??m?.text??m?.mes??m?.message).trim();
    if(!who||!text)continue;
    const id=String(m.id||newId());
    messages.push({id,parent:last,created:iso(m.created_at||m.timestamp||m.time||m.send_date||m.create_time),sender:who,blocks:[text]});
    last=id;
  }
  return {title:meta.title,created:meta.created,id:meta.id,messages};
}
function one(c){
  if(!c||typeof c!=='object')return null;
  if(c.mapping)return fromChatGPT(c);
  if(Array.isArray(c.chat_messages))return fromClaude(c);
  if(c.chat?.history||c.chat?.messages||c.history?.messages)return fromOpenWebUI(c);
  if(Array.isArray(c.messages))return fromPlain(c.messages,{title:c.title||c.name,created:iso(c.created_at||c.create_time||c.timestamp),id:c.id||c.uuid});
  return null;
}

// Any of the shapes above, or a list of them. Returns conversations with a stable id each,
// so bringing the same export in twice replaces rather than doubles.
export function parseExport(raw,{fileName='history'}={}){
  let data=raw;
  if(typeof raw==='string'){
    const text=raw.replace(/^\uFEFF/,'').trim();
    try{data=JSON.parse(text);}
    catch{
      // JSON Lines: one message or one conversation per line.
      const lines=text.split(/\r?\n/).filter(l=>l.trim());
      try{data=lines.map(l=>JSON.parse(l));}catch{throw Error('That file isn’t JSON or JSON Lines. Choose the export file itself, such as conversations.json.');}
    }
  }
  let list;
  if(Array.isArray(data)){
    const looksLikeMessages=data.length&&data.every(x=>x&&typeof x==='object'&&!x.mapping&&!x.chat_messages&&!x.chat&&!Array.isArray(x.messages)&&(x.role||x.sender||x.author||x.is_user!==undefined||x.mes!==undefined));
    list=looksLikeMessages?[fromPlain(data,{title:fileName.replace(/\.[a-z0-9]+$/i,'')})]:data.map(one);
  }else if(data&&typeof data==='object'){
    if(Array.isArray(data.conversations))list=data.conversations.map(one);
    else if(Array.isArray(data.chats))list=data.chats.map(one);
    else list=[one(data)];
  }else list=[];
  const out=[];
  let skipped=0;
  for(const c of list){
    if(!c||!c.messages?.length){skipped++;continue;}
    const first=c.messages.find(m=>m.created)?.created||'';
    out.push({meta:{id:String(c.id||'import-'+hash(fileName+'|'+(c.title||'')+'|'+first+'|'+c.messages[0].blocks[0].slice(0,80))),
      title:String(c.title||'').trim().slice(0,200)||'Untitled conversation',created:c.created||first||new Date().toISOString(),messages:c.messages.length},
      messages:c.messages});
  }
  if(!out.length)throw Error(skipped?'No messages found in that file. It may be a kind of export the House doesn’t know yet.':'That file holds no conversations.');
  return {conversations:out,skipped};
}
function hash(s){
  let h=2166136261;
  for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}
  return (h>>>0).toString(36);
}

// ---------- storage ----------
function database(name,indexed){
  return new Promise((resolve,reject)=>{
    if(!indexed)return reject(Error('This browser has no local database.'));
    const req=indexed.open(name,1);
    req.onupgradeneeded=()=>{const db=req.result;db.createObjectStore('threads');db.createObjectStore('writings');db.createObjectStore('meta');};
    req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
  });
}
const done=req=>new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
const textLimit=4e6;

// The reader the chat and the lookups use. vault seals and opens; room keeps houses apart.
export async function openHistory(vault,room,{indexed=globalThis.indexedDB}={}){
  const ready=database('house-history.'+room,indexed);
  async function store(name,mode='readonly'){return (await ready).transaction(name,mode).objectStore(name);}
  const seal=(value,slot)=>vault.seal({core:JSON.stringify(value)},'history:'+room+':'+slot);
  const unseal=async(packet,slot)=>packet?JSON.parse((await vault.unseal(packet,'history:'+room+':'+slot))?.core||'null'):null;
  let catalog=(await unseal(await done((await store('meta')).get('catalog')),'catalog'))||[];
  let shelf=(await unseal(await done((await store('meta')).get('shelf')),'shelf'))||[];
  // Seal first, then open the store: a browser transaction closes if it waits on anything else.
  async function saveMeta(){
    const a=await seal(catalog,'catalog'),b=await seal(shelf,'shelf');
    const s=await store('meta','readwrite');
    s.put(a,'catalog');await done(s.put(b,'shelf'));
  }
  async function read(id){
    const entry=catalog.find(e=>e.id===id);
    if(!entry)throw Error('Unknown conversation');
    const thread=await unseal(await done((await store('threads')).get(id)),'thread:'+id);
    if(!thread||thread.meta.id!==id)throw Error('That conversation could not be opened with this House key.');
    return thread;
  }
  return Object.freeze({
    roomId:room,
    list:()=>structuredClone(catalog),
    count:()=>({conversations:catalog.length,messages:catalog.reduce((n,e)=>n+(e.messages||0),0),writings:shelf.length}),
    read,
    async searchText(query,page=1,active=()=>true){
      const q=query.normalize('NFC').toLowerCase().trim();
      if(!q)return {matches:[],more:false};
      const start=(page-1)*20,end=Math.min(start+20,catalog.length);
      const matches=[];
      for(let i=start;i<end;i++){
        if(!active())throw Error('Closed');
        const entry=catalog[i];
        let thread;try{thread=await read(entry.id);}catch{continue;}
        const text=thread.messages.flatMap(m=>m.blocks||[]).join('\n');
        const at=text.normalize('NFC').toLowerCase().indexOf(q);
        if(at<0)continue;
        const from=Math.max(0,at-90),to=Math.min(text.length,at+q.length+150);
        matches.push({entry:structuredClone(entry),snippet:(from?'…':'')+text.slice(from,to).replace(/\s+/g,' ').trim()+(to<text.length?'…':'')});
      }
      return {matches,more:end<catalog.length};
    },
    async branch(id,leaf){
      const {messages}=await read(id);
      const byId=new Map(messages.map(m=>[m.id,m]));
      const path=[];
      while(leaf&&leaf!==ROOT){
        const m=byId.get(leaf);
        if(!m||path.length>=messages.length)throw Error('Invalid branch');
        path.push(m);leaf=m.parent;
      }
      return path.reverse();
    },
    // Bring conversations in. progress(n,total) as it goes; active() stops it on lock.
    async add(conversations,{progress=()=>{},active=()=>true}={}){
      let added=0,replaced=0,messages=0;
      const byId=new Map(catalog.map(e=>[e.id,e]));
      for(let i=0;i<conversations.length;i++){
        if(!active())throw Error('Locked');
        const {meta,messages:list}=conversations[i];
        const packet=await seal({meta,messages:list},'thread:'+meta.id);
        await done((await store('threads','readwrite')).put(packet,meta.id));
        if(byId.has(meta.id))replaced++;else added++;
        byId.set(meta.id,{...meta});messages+=list.length;
        if(i%25===24||i===conversations.length-1){
          catalog=[...byId.values()].sort((a,b)=>String(b.created).localeCompare(String(a.created)));
          await saveMeta();progress(i+1,conversations.length);
        }
      }
      return {added,replaced,messages};
    },
    async removeAll(){
      for(const name of ['threads','writings','meta'])await done((await store(name,'readwrite')).clear());
      catalog=[];shelf=[];
    },
    async removeConversation(id){
      await done((await store('threads','readwrite')).delete(id));
      catalog=catalog.filter(e=>e.id!==id);await saveMeta();
    },
    // The Writings shelf: the resident's own journals and writings, as text or Markdown files.
    async writings(){return structuredClone(shelf);},
    async addWriting({path,text}){
      if(typeof text!=='string'||!text.trim())throw Error('That file is empty.');
      if(text.length>textLimit)throw Error('That writing is over 4 MB of text. Split it into parts.');
      const clean=String(path||'writing.txt').replace(/[\\]/g,'/').split('/').filter(p=>p&&p!=='.'&&p!=='..').join('/').slice(-200)||'writing.txt';
      const old=shelf.find(e=>e.path===clean);
      const id=old?.id||newId();
      const packet=await seal({id,path:clean,text},'writing:'+id);
      await done((await store('writings','readwrite')).put(packet,id));
      shelf=[...shelf.filter(e=>e.id!==id),{id,path:clean,bytes:new TextEncoder().encode(text).length,added:new Date().toISOString()}]
        .sort((a,b)=>a.path.localeCompare(b.path,undefined,{numeric:true}));
      await saveMeta();
      return {id,path:clean,replaced:Boolean(old)};
    },
    async writing(entry){
      const doc=await unseal(await done((await store('writings')).get(entry.id)),'writing:'+entry.id);
      if(!doc||doc.id!==entry.id)throw Error('That writing could not be opened with this House key.');
      return {...doc,format:'text',bytes:new TextEncoder().encode(doc.text).length};
    },
    async removeWriting(id){
      await done((await store('writings','readwrite')).delete(id));
      shelf=shelf.filter(e=>e.id!==id);await saveMeta();
    }
  });
}
// Text of an imported conversation, as plain words, for the topic index.
export const conversationText=thread=>(thread?.messages||[]).flatMap(m=>m.blocks||[]).join('\n');
