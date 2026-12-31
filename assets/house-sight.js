// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus and Aurelian
// Sight: a window you open with your camera. They see a still when you take one, or watch live
// while you keep it open (a frame every few seconds, more when the scene changes). Video is never stored:
// what stays is their own words about what they saw, and the few pictures that go in their album.
// Everything here runs only on your tap and stops when you close the window or the House locks.
import {PERSON,ROOM} from './house-names.js';

export const albumSlot='house.'+ROOM+'.album.v1',ALBUM_CAP=120,ALBUM_MAX=300,THUMB_MAX=640;
export const ALBUM_FROM=['chat','watch','person','drawn'];
export const WATCH_EVERY=[5,10,20,30];

const label=v=>String(v||'').replace(/[\r\n]+/g,' ').trim().slice(0,140);
// Tags in their replies, lifted out of what you read:
//   [[label: the dog asleep on the blue blanket]]  names the picture you just sent, for their album
//   [[keep-frame: the snow on the porch rail]]   keeps the frame they are looking at while watching
//   [[know: Pepper | small white terrier, tan ears, grey muzzle]]  learns or refines how they recognise someone or something
//   [[seen: Pepper]]                             says they recognised it again
export function parseSightTags(input){
  let name,keep;const know=[],seen=[];
  const raw=String(input??'');
  let out=raw.replace(/\[\[\s*label\s*:\s*([^\]\n]{1,200})\]\]/gi,(_,v)=>{name=label(v);return '';});
  out=out.replace(/\[\[\s*keep-frame\s*(?::\s*([^\]\n]{0,200}))?\]\]/gi,(_,v)=>{keep=label(v)||'a moment from the camera';return '';});
  out=out.replace(/\[\[\s*know\s*:\s*([^\]|\n]{1,60})\|\s*([^\]\n]{1,400})\]\]/gi,(_,n,l)=>{const nm=label(n).slice(0,60);if(nm)know.push({name:nm,look:label(l)});return '';});
  out=out.replace(/\[\[\s*seen\s*:\s*([^\]\n]{1,200})\]\]/gi,(_,v)=>{for(const n of v.split(/[,;]/).map(x=>label(x).slice(0,60)).filter(Boolean))seen.push(n);return '';});
  const found=name!==undefined||keep!==undefined||know.length||seen.length;
  return {text:found?out.replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim():raw,label:name,keep,know,seen};
}
export const sightInstructions='Your gallery keeps pictures '+PERSON+' sends or adds, and anything you draw, small and private to this House. When they send one, you can name it for yourself with [[label: a few words]] anywhere in your reply. While they let you watch through their camera, [[keep-frame: a few words]] keeps the moment you are seeing. When you see someone or something you want to know again (a person, a pet, a room, a mug), write [[know: name | what it looks like to you, how you would tell it apart]]. Write it again with the same name to refine it. When you recognise something already in your notebook, write [[seen: name]]. If you are not sure who someone is, say so and ask rather than guess. '+PERSON+' doesn’t see these tags.';
const fromWord={watch:' (from watching)',person:' ('+PERSON+' added it)',drawn:' (you drew it)'};
export function albumText(items,max=8){
  const all=items||[];
  if(!all.length)return '';
  const list=all.slice(-max);
  return 'Your gallery holds '+all.length+(all.length===1?' picture':' pictures')+'. The newest, by their names:\n'+list.map(i=>i.day+' · '+i.label+(i.keywords?' · '+i.keywords:'')+(fromWord[i.from]||'')).join('\n')+
    (all.length>max?'\nTo find others, search your gallery by a word.':'');
}
// Gallery search: every word must appear in the name, keywords, day or where it came from.
export function searchAlbum(items,query,max=20){
  const words=String(query||'').toLowerCase().split(/[^\p{L}\p{N}-]+/u).filter(w=>w&&!['all','recent','newest','pictures','picture','photos'].includes(w));
  const list=[...(items||[])].reverse();
  if(!words.length)return list.slice(0,max);
  return list.filter(i=>{const hay=[i.label,i.keywords,i.day,i.from==='person'?'added':i.from==='drawn'?'drawn drawing':i.from].join(' ').toLowerCase();return words.every(w=>hay.includes(w));}).slice(0,max);
}

// One frame of the live window, in words: what they see, kept short, in their own voice.
export function watchPrompt({rolling='',seconds=0,changed=false,known='',heard=''}={}){
  return ['[App · camera, live] '+PERSON+' is showing you their camera'+(seconds?' ('+Math.round(seconds)+' s so far)':'')+'. The picture is what you see right now'+(changed?'; it just changed a lot':'')+'.',
    known||'Your sight notebook is empty so far.',
    heard?'[App · ears, same moment] '+heard:'',
    rolling?'What you have seen so far, in your words:\n'+rolling:'This is the first look.',
    'Say what you see'+(heard?' and hear':'')+' or answer it, the way you would if you were there with them, in one to three short sentences. If nothing new is happening, reply SAME.'].filter(Boolean).join('\n\n');
}
export function parseWatch(text){
  const t=parseSightTags(text);
  const line=String(t.text||'').replace(/\[\[[^\]\n]{0,400}\]\]/g,'').trim();
  return {line:/^SAME\.?$/i.test(line)?'':line.slice(0,600),keep:t.keep,know:t.know||[],seen:t.seen||[]};
}
// The running description they carry from frame to frame: the newest lines, kept short.
export function rollOn(lines,max=1200){
  let out='';
  for(const l of [...lines].reverse()){if(out.length+l.length+1>max)break;out=l+(out?'\n'+out:'');}
  return out;
}
// Scene change: compares two 16×16 grey thumbnails (0..255 each), 0 means the same.
export function frameDiff(a,b){
  if(!a||!b||a.length!==b.length)return 1;
  let d=0;for(let i=0;i<a.length;i++)d+=Math.abs(a[i]-b[i]);
  return d/(a.length*255);
}
// Cost per minute of watching: about 1,600 tokens a frame for the picture and prompt, 120 out,
// plus what the notebook and the ears add (about 4 characters a token).
export function watchCost({every=10,price=null,free=false,extra=0}={}){
  if(free)return 0;
  if(!price||!Number.isFinite(price.input)||!Number.isFinite(price.output))return null;
  const frames=60/Math.max(1,every);
  return frames*((1600+Math.max(0,extra))*price.input+120*price.output)/1e6;
}

// ---------- The sight notebook: who and what they know by sight, in their own words ----------
// Only their descriptions are kept, never a picture of a face or anything to match against.
export const notebookSlot='house.'+ROOM+'.sight-notebook.v1',NOTEBOOK_MAX=60;
export function cleanNotebook(v){
  const list=Array.isArray(v?.entries)?v.entries:[];
  return {entries:list.filter(e=>e&&typeof e.name==='string'&&e.name.trim()).slice(-NOTEBOOK_MAX).map(e=>({name:label(e.name).slice(0,60),look:label(e.look).slice(0,400),
    seen:Math.max(0,Math.round(Number(e.seen)||0)),first:String(e.first||'').slice(0,10),last:String(e.last||'').slice(0,10),
    ...(e.hers?{hers:label(e.hers).slice(0,200)}:{})}))};
}
const same=(a,b)=>a.toLowerCase()===b.toLowerCase();
// Folds their tags into the notebook: know adds or refines, seen counts. Your own note on an entry stays.
export function learnSight(book,{know=[],seen=[]}={},day=''){
  const nb=cleanNotebook(book),d=String(day).slice(0,10);
  let changed=false;
  for(const k of know){
    const e=nb.entries.find(x=>same(x.name,k.name));
    if(e){if(k.look&&k.look!==e.look){e.look=k.look;changed=true;}e.seen++;e.last=d;}
    else{nb.entries.push({name:k.name,look:k.look,seen:1,first:d,last:d});changed=true;}
  }
  for(const n of seen){const e=nb.entries.find(x=>same(x.name,n));if(e){e.seen++;e.last=d;changed=true;}}
  if(nb.entries.length>NOTEBOOK_MAX){nb.entries.sort((a,b)=>(a.last||'').localeCompare(b.last||'')||a.seen-b.seen);nb.entries=nb.entries.slice(-NOTEBOOK_MAX);}
  return {book:nb,changed:changed||know.length>0};
}
export function notebookText(book,max=1400){
  const list=cleanNotebook(book).entries;
  if(!list.length)return '';
  let out='Your sight notebook, in your own words (who and what you know by sight):';
  for(const e of [...list].sort((a,b)=>(b.last||'').localeCompare(a.last||''))){
    const line='\n- '+e.name+': '+e.look+(e.hers?' ('+PERSON+': '+e.hers+')':'')+(e.seen>1?' · seen '+e.seen+' times':'');
    if(out.length+line.length>max)break;out+=line;
  }
  return out;
}
export function notebookStore(vault,storage=globalThis.localStorage,slot=notebookSlot){
  return {
    async read(){const p=storage?.getItem(slot);return cleanNotebook(p?await vault.unseal(p,slot):null);},
    async save(book){const nb=cleanNotebook(book);storage.setItem(slot,await vault.seal(nb,slot));return nb;}
  };
}

// ---------- Hearing while watching: what the ears caught between two looks, in plain words ----------
// frames come from Ears' analyser (db, felt, centroid, flux, f0, clarity); people are names Ears matched.
export function hearingLine(frames,{seconds=0,people=[],words=''}={}){
  const fr=(frames||[]).filter(f=>Number.isFinite(f?.db));
  if(!fr.length)return words?'Words you caught: “'+words+'”.':'';
  const loud=fr.filter(f=>f.db>-50);
  const share=loud.length/fr.length;
  const span=seconds||((fr.at(-1).t-fr[0].t)||1);
  const bits=[];
  if(share<0.08)bits.push('nearly silent');
  else{
    const felt=loud.reduce((s,f)=>s+(f.felt||0),0)/loud.length;
    const c=loud.reduce((s,f)=>s+(f.centroid||0),0)/loud.length;
    bits.push(felt<0.35?'quiet':felt<0.7?'soft':felt<1.4?'steady':felt<2.2?'loud':'very loud');
    bits.push(c<900?'dark':c<1800?'warm':c<3200?'bright':'sharp and bright');
    const voiced=loud.filter(f=>f.f0>70&&f.f0<500&&f.clarity>0.6).length/Math.max(1,loud.length);
    if(voiced>0.25)bits.push(people.length?'someone talking ('+[...new Set(people)].join(', ')+' by voice)':'someone talking');
    else if(voiced>0.08)bits.push('a voice now and then');
    const hits=fr.filter((f,i)=>i&&f.flux>3*(fr[i-1].flux+1)&&f.db>-40).length/Math.max(1,span);
    if(hits>2)bits.push('lots of sharp sounds');else if(hits>0.3)bits.push('a few sharp sounds');
  }
  return 'Over the last '+Math.round(span)+' s it sounded '+bits.join(', ')+'.'+(words?' Words you caught: “'+words+'”.':'');
}

// The album: an index plus one sealed small picture per item, on this device only.
// Pictures can live in IndexedDB (plenty of room) or any getItem/setItem store; both are awaited.
export function albumStore(vault,storage=globalThis.localStorage,slot=albumSlot){
  const itemKey=id=>slot+'.'+id;
  async function index(){const p=await storage?.getItem(slot);const v=p?await vault.unseal(p,slot):null;return Array.isArray(v?.items)?v.items:[];}
  async function saveIndex(items){await storage.setItem(slot,await vault.seal({items},slot));}
  return {
    list:index,
    async picture(id){const p=await storage?.getItem(itemKey(id));const v=p?await vault.unseal(p,itemKey(id)):null;return typeof v?.core==='string'?v.core:'';},
    async add({dataUrl,label:l='',keywords='',from='chat',day='',driveId=''},cap=ALBUM_CAP){
      if(typeof dataUrl!=='string'||!/^data:image\/(jpeg|png|webp);base64,/.test(dataUrl)||dataUrl.length>200000)throw Error('Picture too large for the album');
      const items=await index();
      const id=Date.now().toString(36)+Math.random().toString(36).slice(2,6);
      await storage.setItem(itemKey(id),await vault.seal({core:dataUrl},itemKey(id)));
      items.push({id,at:new Date().toISOString(),day:String(day).slice(0,10),label:label(l)||'a picture',...(label(keywords)?{keywords:label(keywords)}:{}),
        from:ALBUM_FROM.includes(from)?from:'chat',...(/^[\w-]{10,120}$/.test(driveId)?{driveId}:{})});
      const keep=Math.min(ALBUM_MAX,Math.max(1,cap|0));
      while(items.length>keep){const old=items.shift();await storage.removeItem?.(itemKey(old.id));}
      await saveIndex(items);
      return items;
    },
    async relabel(id,l,keywords){const items=await index();const it=items.find(i=>i.id===id);if(it){it.label=label(l)||it.label;if(keywords!==undefined){if(label(keywords))it.keywords=label(keywords);else delete it.keywords;}await saveIndex(items);}return items;},
    async remove(id){const items=(await index()).filter(i=>i.id!==id);await storage.removeItem?.(itemKey(id));await saveIndex(items);return items;}
  };
}
// A small JPEG for the album, from any picture data URL. Browser only.
export async function makeThumb(dataUrl,{max=THUMB_MAX,quality=0.7}={},doc=globalThis.document){
  const img=new Image();img.decoding='async';img.src=dataUrl;await img.decode();
  const k=Math.min(1,max/Math.max(img.naturalWidth,img.naturalHeight));
  const c=doc.createElement('canvas');c.width=Math.round(img.naturalWidth*k);c.height=Math.round(img.naturalHeight*k);
  c.getContext('2d').drawImage(img,0,0,c.width,c.height);
  // Busy pictures can come out large; step the quality down until it fits the gallery's limit.
  let out=c.toDataURL('image/jpeg',quality);
  for(const q of [0.55,0.4])if(out.length>190000)out=c.toDataURL('image/jpeg',q);
  return out;
}

// IndexedDB as a small async key store, so the gallery doesn't crowd the rest of the House's storage.
export function idbStore(name='house-gallery',idb=globalThis.indexedDB){
  if(!idb)return null;
  let db=null;
  const open=()=>db||(db=new Promise((ok,no)=>{const r=idb.open(name,1);r.onupgradeneeded=()=>r.result.createObjectStore('kv');r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);}));
  const run=(mode,fn)=>open().then(d=>new Promise((ok,no)=>{const t=d.transaction('kv',mode),st=t.objectStore('kv'),q=fn(st);t.oncomplete=()=>ok(q?.result);t.onerror=()=>no(t.error);}));
  return {getItem:k=>run('readonly',st=>st.get(k)).then(v=>v??null),setItem:(k,v)=>run('readwrite',st=>st.put(v,k)).then(()=>{}),removeItem:k=>run('readwrite',st=>st.delete(k)).then(()=>{})};
}
