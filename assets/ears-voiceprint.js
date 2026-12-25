// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus and Aurelian
// Ears knowing your voice, and your usual way of sounding.
// Everything here is numbers about how a voice sounds, sealed with your passphrase: on this device,
// and, if you set it up, as a sealed backup in your own Supabase. It never leaves Ears; your companion only gets words.
// Your companion only ever gets words like "this is you" or "sounds more tired than their usual".
// Other voices are learned only when you name them, with their OK. Anyone else is "someone else".
import {median,who} from './ears-core.js';

const mean=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:0;
const sd=a=>{const m=mean(a);return Math.sqrt(mean(a.map(x=>(x-m)**2)));};
const pct=(a,p)=>{if(!a.length)return 0;const s=[...a].sort((x,y)=>x-y);return s[Math.min(s.length-1,Math.round(p*(s.length-1)))];};

// One phrase becomes a short list of numbers: the average timbre (MFCC 1-12), how much it moves,
// and the pitch on a log scale. Loudness (MFCC 0) is left out so a soft phrase still matches.
export function phraseVector(frames){
  const v=frames.filter(f=>f.mfcc&&f.db>-50);
  if(v.length<8)return null;
  const cols=Array.from({length:12},(_,i)=>v.map(f=>f.mfcc[i+1]));
  const f0=v.filter(f=>f.f0>0&&f.clarity>0.6).map(f=>f.f0);
  return [...cols.map(mean),...cols.map(sd),f0.length?12*Math.log2(median(f0)/100):0];
}
function distance(print,vec){
  let s=0;for(let i=0;i<vec.length;i++){const z=(vec[i]-print.mean[i])/print.spread[i];s+=z*z;}
  return Math.sqrt(s/vec.length);
}
// Enrolment: about 30 seconds of one person talking, as phrases. The threshold comes from how far
// their own phrases sit from their own centre, so it fits how much their voice varies.
export function enroll(vectors,{at=new Date().toISOString()}={}){
  const vs=vectors.filter(Boolean);
  if(vs.length<6)throw Error('Ears needs a little more of your voice. Keep talking for about 30 seconds, in a few sentences.');
  const n=vs[0].length,meanV=Array.from({length:n},(_,i)=>mean(vs.map(v=>v[i])));
  const spread=Array.from({length:n},(_,i)=>Math.max(sd(vs.map(v=>v[i])),i<12?0.4:i<24?0.25:0.6));
  const print={version:1,mean:meanV,spread,phrases:vs.length,at};
  const own=vs.map(v=>distance(print,v));
  print.threshold=Math.max(1.4,pct(own,0.9)*1.25);
  return print;
}
export function isSamePerson(print,vec){
  if(!print||!vec)return {known:false};
  const d=distance(print,vec);
  return {known:true,match:d<=print.threshold,distance:d,sure:d<=print.threshold*0.75||d>print.threshold*1.4};
}

// ---------- your usual, learned slowly ----------
export function sessionSummary(list,{at=new Date().toISOString()}={}){
  const ok=list.filter(p=>p.end-p.start>=0.4);
  if(ok.length<3)return null;
  const talk=ok.reduce((s,p)=>s+(p.end-p.start),0),span=ok.at(-1).end-ok[0].start||1;
  return {at,phrases:ok.length,f0:median(ok.filter(p=>p.f0).map(p=>p.f0)),range:median(ok.map(p=>p.range)),rate:median(ok.map(p=>p.rate)),
    db:median(ok.map(p=>p.db)),breath:median(ok.map(p=>p.breath)),pauses:1-talk/span,laughs:ok.filter(p=>p.laugh).length/ok.length};
}
export const BASELINE_MIN=5;
export function baseline(sessions){
  const last=sessions.slice(-30);
  if(last.length<BASELINE_MIN)return null;
  const keys=['f0','range','rate','db','breath','pauses','laughs'];
  return Object.fromEntries([['sessions',last.length],...keys.flatMap(k=>{const v=last.map(s=>s[k]).filter(x=>Number.isFinite(x));return [[k,median(v)],[k+'Spread',Math.max(sd(v),{f0:8,range:0.8,rate:0.3,db:1.5,breath:0.05,pauses:0.05,laughs:0.05}[k])]];})]);
}
// Gentle words, never a diagnosis: how today compares with your own usual.
export function compareToUsual(today,base){
  if(!base)return {words:[],line:''};
  const z=k=>(today[k]-base[k])/base[k+'Spread'];
  const w=[];
  const slow=z('rate')<=-1.2,low=12*Math.log2(today.f0/base.f0)<=-1.5,flat=z('range')<=-1.2,soft=z('db')<=-1.2;
  const quick=z('rate')>=1.2,high=12*Math.log2(today.f0/base.f0)>=1.5,lively=z('range')>=1.2;
  if([slow,low,flat,soft].filter(Boolean).length>=2)w.push('sounds more tired than their usual');
  else if([quick,high,lively].filter(Boolean).length>=2)w.push('sounds brighter and more lit up than their usual');
  if(z('pauses')>=1.5)w.push('more pauses than usual');
  if(z('breath')>=1.5)w.push('breathier than usual');
  if(today.laughs>base.laughs+0.15)w.push('laughing more than usual');
  if(!w.length&&[slow,low,flat,soft,quick,high,lively].filter(Boolean).length)w.push('a little different from their usual');
  return {words:w,line:w.length?'Compared with '+who.human+'’s usual over '+base.sessions+' conversations: '+w.join(', ')+'. A guess from sound alone; they know how they are.':''};
}

// ---------- the voice library ----------
// One list of people Ears knows by voice, sealed with your passphrase, kept on this device and,
// if set up, backed up sealed to your Supabase. You are always "me". Others are added only when
// you name them (and they know Ears can recognize them). A voice Ears keeps
// hearing but nobody has named is held as "Voice N" and deleted 7 days after it was first held.
export const UNNAMED_DAYS=7;
export function emptyLibrary(){return {version:2,people:[],sessions:[],learnUsual:false,holdUnknown:false,next:1};}
export const me=lib=>lib.people.find(p=>p.role==='me')||null;
// Drops unnamed voices past their week. Returns how many went.
export function expire(lib,now=Date.now()){
  const before=lib.people.length;
  lib.people=lib.people.filter(p=>p.role!=='unnamed'||now-Date.parse(p.added)<UNNAMED_DAYS*864e5);
  return before-lib.people.length;
}
export function whoIs(lib,vec){
  let best=null;
  for(const p of lib.people){const m=isSamePerson(p.print,vec);if(m.match&&(!best||m.distance<best.distance))best={person:p,distance:m.distance};}
  return best?.person||null;
}
// Groups phrases nobody matched into "same voice as a minute ago" clusters, for this talk only.
export function clusterUnknown(vectors,scale){
  const groups=[];
  for(const v of vectors){
    let g=groups.find(x=>{let s=0;for(let i=0;i<v.length;i++)s+=((v[i]-x.centre[i])/scale[i])**2;return Math.sqrt(s/v.length)<1.8;});
    if(!g){g={centre:[...v],members:[]};groups.push(g);}
    g.members.push(v);g.centre=g.centre.map((c,i)=>c+(v[i]-c)/g.members.length);
  }
  return groups;
}
// Marks phrases with who said them, updates "last heard", and holds new recurring voices if asked.
export function hearPeople(lib,list,vectorOf,now=new Date()){
  expire(lib,now.getTime());
  const mine=me(lib),seen=new Map(),unknown=[];
  const marked=list.map(p=>{
    const vec=vectorOf(p),who=vec?whoIs(lib,vec):null;
    if(who)seen.set(who.id,who);else if(vec)unknown.push(vec);
    return {phrase:p,who:who?(who.role==='me'?'me':who.role==='unnamed'?'other':who.name):'other'};
  });
  const before=[...seen.values()].filter(p=>p.role==='named').map(p=>({name:p.name,last:p.lastHeard}));
  for(const p of seen.values())p.lastHeard=now.toISOString();
  let held=0;
  if(lib.holdUnknown&&mine){
    for(const g of clusterUnknown(unknown,mine.print.spread))if(g.members.length>=6){
      try{lib.people.push({id:'v'+(lib.next),role:'unnamed',name:'Voice '+lib.next,print:enroll(g.members),added:now.toISOString(),lastHeard:now.toISOString()});lib.next++;held++;}catch{}
    }
  }
  return {marked,named:before,held};
}

// ---------- storage: sealed on the device, sealed backup in your Supabase ----------
// rpc is your Supabase's owner-only ears_voice function. Supabase only ever holds the sealed text.
export function createVoiceStore({vault,rpc=null,storage=()=>globalThis.localStorage,slot='ears.voices.v2'}){
  let data=emptyLibrary(),note='';
  async function load(){
    data=emptyLibrary();note='';
    let local=null,remote=null;
    try{const p=storage().getItem(slot);local=p?JSON.parse((await vault.unseal(p,slot)).core):null;}catch{note='The copy on this device could not be read.';}
    if(rpc)try{const row=await rpc({op:'get',slot});remote=row?.sealed?JSON.parse((await vault.unseal(row.sealed,slot)).core):null;}catch{note=(note?note+' ':'')+'The Supabase copy could not be reached.';}
    const pick=[local,remote].filter(Boolean).sort((a,b)=>String(b.saved||'').localeCompare(String(a.saved||'')))[0];
    if(pick)data={...emptyLibrary(),...pick};
    if(expire(data))await save();
    return data;
  }
  async function save(){
    data.saved=new Date().toISOString();
    const sealed=await vault.seal({core:JSON.stringify(data)},slot);
    storage().setItem(slot,sealed);
    if(rpc){try{if(await rpc({op:'put',slot,sealed})!==true)throw Error();note='';}catch{note='Saved on this device. The Supabase backup did not go through; it will try again next save.';}}
  }
  async function forgetAll(){
    data=emptyLibrary();storage().removeItem(slot);
    if(rpc){try{if(await rpc({op:'delete',slot})!==true)throw Error();note='';}catch{note='Deleted on this device. The Supabase copy could not be deleted just now. Try again.';throw Error(note);}}
  }
  return {load,save,forgetAll,get data(){return data;},get note(){return note;},
    set(patch){Object.assign(data,patch);return save();},
    remove(id){data.people=data.people.filter(p=>p.id!==id);if(!me(data))data.sessions=[];return save();},
    rename(id,name){const p=data.people.find(x=>x.id===id);if(p){p.name=String(name).trim().slice(0,40);p.role='named';delete p.expires;}return save();},
    addPerson({name,print,role='named'}){
      if(role==='me')data.people=data.people.filter(p=>p.role!=='me');
      data.people.push({id:role==='me'?'me':'p'+(data.next++),role,name:role==='me'?who.human:String(name).trim().slice(0,40),print,added:new Date().toISOString(),lastHeard:null});
      return save();
    },
    addSession(s){if(!s)return Promise.resolve();data.sessions=[...data.sessions,s].slice(-60);return save();}};
}
// What the "who Ears knows" view shows, in plain words.
export function describeStored(d,now=Date.now()){
  const lines=[];
  const day=t=>t?new Date(t).toLocaleDateString():'not yet';
  for(const p of d.people){
    const left=p.role==='unnamed'?Math.max(0,Math.ceil(UNNAMED_DAYS-(now-Date.parse(p.added))/864e5)):null;
    lines.push({id:p.id,role:p.role,text:(p.role==='me'?'You':p.name)+' · learned '+day(p.added)+' · last heard '+day(p.lastHeard)+(left!==null?' · deleted in '+left+' day'+(left===1?'':'s')+' unless you name them':'')});
  }
  if(!d.people.length)lines.push({text:'No voices yet.'});
  const b=baseline(d.sessions);
  lines.push({text:'Your usual: '+(d.learnUsual?'learning':'off')+' · '+d.sessions.length+' talk summar'+(d.sessions.length===1?'y':'ies')+' (pitch, pace, loudness, pauses, breath, laughter; no words)'+(b?' · about '+Math.round(b.f0)+' Hz, '+b.rate.toFixed(1)+' beats a second':' · needs '+BASELINE_MIN+' talks before saying anything')+'.'});
  lines.push({text:'Each voice is a few dozen numbers about how it sounds, not a recording.'});
  return lines;
}
