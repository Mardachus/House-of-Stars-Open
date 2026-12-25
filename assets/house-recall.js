// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus and Aurelian
// Topic recall for the House: a small word index over the resident's archive, built on this
// device and kept sealed with the House key. One lookup searches everything and returns
// the few best passages, so the resident doesn't page through history one model turn at a time.
// No network of its own. Callers pass readers and storage.

const stop=new Set(('a an and are as at be been but by can could did do does doing for from had has have he her '+
  'here him his how i if in into is it its just like me my no not now of on or our out over she so some such '+
  'than that the their them then there these they this those to too up us very was we were what when where which '+
  'while who why will with would you your yours im ive id youre dont its thats theres okay ok yeah yes oh um mm '+
  'mmm hmm really also about would get got go going one all any more much well even still back let lets')
  .split(' '));

export function terms(text){
  if(typeof text!=='string')return [];
  const out=[];
  for(const raw of text.normalize('NFKC').toLowerCase().replace(/[’']/g,'').split(/[^\p{L}\p{N}]+/u)){
    if(raw.length<3||raw.length>32||stop.has(raw)||/^\d+$/.test(raw)&&raw.length!==4)continue;
    out.push(raw.length>4&&raw.endsWith('s')&&!raw.endsWith('ss')?raw.slice(0,-1):raw);
  }
  return out;
}

const perDoc=400;   // distinctive words kept per document after weighing
const draftCap=900; // words kept per document while building, before weighing

function counts(words){
  const tf=new Map();
  for(const w of words)tf.set(w,(tf.get(w)||0)+1);
  return tf;
}
function top(tf,n){
  return [...tf].sort((a,b)=>b[1]-a[1]||(a[0]<b[0]?-1:1)).slice(0,n);
}

// items: [{key,kind:'C'|'F',title,date}] ; text(item) -> Promise<string>
// checkpoint: previous unfinished build {done:{key:[len,[[term,tf]...]]}} or null
export async function buildIndex(items,text,{checkpoint=null,progress=()=>{},active=()=>true,save=async()=>{},every=50}={}){
  const done=checkpoint?.done?{...checkpoint.done}:{};
  let since=0,failed=0;
  for(let i=0;i<items.length;i++){
    if(!active())throw Error('Closed');
    const item=items[i];
    if(!done[item.key]){
      try{
        const words=terms((item.title||'')+'\n'+await text(item));
        done[item.key]=[words.length,top(counts(words),draftCap)];
      }catch(e){
        if(!active())throw e;
        failed++;done[item.key]=[0,[]];
      }
      if(++since>=every){since=0;await save({done});}
    }
    progress(i+1,items.length);
  }
  return {index:finish(items,done),failed};
}

export function finish(items,done){
  const docs=[],df=new Map();
  for(const item of items){
    const entry=done[item.key];
    if(!entry)continue;
    for(const [t] of entry[1])df.set(t,(df.get(t)||0)+1);
  }
  const n=items.length||1,postings={};
  items.forEach(item=>{
    const entry=done[item.key];
    if(!entry)return;
    const id=docs.length;
    docs.push([item.key,item.kind,item.title||'',(item.date||'').slice(0,10),entry[0]]);
    const weighed=entry[1].map(([t,tf])=>[t,tf,tf*Math.log(1+n/(df.get(t)||1))]).sort((a,b)=>b[2]-a[2]).slice(0,perDoc);
    for(const [t,tf] of weighed)(postings[t]||=[]).push(id,tf);
  });
  return {v:1,built:new Date().toISOString(),docs,postings};
}

// Okapi BM25 over the kept words, with a lift for words in the title.
export function search(index,query,{limit=6,kinds=null}={}){
  const q=[...new Set(terms(query))];
  if(!index?.docs?.length||!q.length)return [];
  const N=index.docs.length;
  const avg=index.docs.reduce((s,d)=>s+d[4],0)/N||1;
  const score=new Map();
  for(const t of q){
    const list=index.postings[t];
    if(!list)continue;
    const df=list.length/2,idf=Math.log(1+(N-df+0.5)/(df+0.5));
    for(let i=0;i<list.length;i+=2){
      const id=list[i],tf=list[i+1],len=index.docs[id][4]||1;
      const part=idf*(tf*2.2)/(tf+1.2*(0.25+0.75*len/avg));
      const hit=score.get(id)||{s:0,m:0};hit.s+=part;hit.m++;score.set(id,hit);
    }
  }
  for(const [id,hit] of score){
    const title=terms(index.docs[id][2]);
    const lift=q.filter(t=>title.includes(t)).length;
    hit.s=hit.s*(1+0.25*(hit.m-1))+lift*1.5;
  }
  return [...score].filter(([id])=>!kinds||kinds.includes(index.docs[id][1]))
    .sort((a,b)=>b[1].s-a[1].s||(index.docs[b[0]][3]>index.docs[a[0]][3]?1:-1)).slice(0,limit)
    .map(([id,hit])=>{const [key,kind,title,date]=index.docs[id];return {key,kind,title,date,score:Math.round(hit.s*100)/100,matched:hit.m};});
}

// The part of a text with the most query words, about `width` characters.
export function passage(text,query,width=420){
  const clean=String(text||'').replace(/\s+/g,' ').trim();
  const q=[...new Set(terms(query))];
  if(!clean)return '';
  if(!q.length||clean.length<=width)return clean.slice(0,width);
  const low=clean.toLowerCase();
  let best=0,bestScore=-1;
  const starts=new Set([0]);
  for(const t of q){let at=low.indexOf(t);for(let n=0;at>=0&&n<40;n++){starts.add(Math.max(0,at-Math.floor(width/3)));at=low.indexOf(t,at+t.length);}}
  for(const start of starts){
    const part=low.slice(start,start+width);
    const s=q.reduce((sum,t)=>sum+(part.includes(t)?2:0)+(part.split(t).length-1)*0.1,0);
    if(s>bestScore){bestScore=s;best=start;}
  }
  return (best?'…':'')+clean.slice(best,best+width).trim()+(best+width<clean.length?'…':'');
}

// Sealed storage in IndexedDB, one record per resident. vault.seal/unseal come from the House key.
export function indexStore(vault,room,db=globalThis.indexedDB){
  const name='house-recall.v1',key='index.'+room,draft='draft.'+room;
  function open(){
    return new Promise((resolve,reject)=>{
      if(!db)return reject(Error('No device storage'));
      const req=db.open(name,1);
      req.onupgradeneeded=()=>req.result.createObjectStore('kv');
      req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
    });
  }
  async function op(mode,fn){
    const conn=await open();
    try{
      return await new Promise((resolve,reject)=>{
        const tx=conn.transaction('kv',mode),req=fn(tx.objectStore('kv'));
        tx.oncomplete=()=>resolve(req?.result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
      });
    }finally{conn.close();}
  }
  const seal=async(value,slot)=>vault.seal({core:JSON.stringify(value)},'house-recall:'+slot);
  const unseal=async(packet,slot)=>packet?JSON.parse((await vault.unseal(packet,'house-recall:'+slot))?.core||'null'):null;
  return {
    async read(){return unseal(await op('readonly',s=>s.get(key)),key);},
    async write(index){const packet=await seal(index,key);await op('readwrite',s=>s.put(packet,key));await op('readwrite',s=>s.delete(draft));},
    async readDraft(){return unseal(await op('readonly',s=>s.get(draft)),draft);},
    async writeDraft(value){const packet=await seal(value,draft);await op('readwrite',s=>s.put(packet,draft));},
    async forget(){await op('readwrite',s=>s.delete(key));await op('readwrite',s=>s.delete(draft));}
  };
}

// Text of an imported conversation, as plain words.
export const conversationText=thread=>(thread?.messages||[]).flatMap(m=>m.blocks||[]).join('\n');
