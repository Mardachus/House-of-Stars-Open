// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus and Aurelian
// Writing in Google: drafts, sends and Drive files, asked for by the resident and shown to you first.
// Every action waits on an approve card with its exact words and recipients, unless you have
// turned on auto-approve for that kind of action. Auto-approve starts off for all of them.
// A never-send list blocks addresses or whole domains for drafts and sends, approved or not.
// Nothing here can delete, trash or move anything.
import {PERSON,RES} from './house-names.js';

export const actTools=['gmail_draft','gmail_send','drive_create','drive_edit'];
export const actLabels={gmail_draft:'Draft an email',gmail_send:'Send an email',drive_create:'Make a Drive document',drive_edit:'Change a Drive document'};
export const actSlot='house.google-acts.v1';
export const actDefaults=()=>({auto:{gmail_draft:false,gmail_send:false,drive_create:false,drive_edit:false},never:[]});

export const emailPattern=/^[^\s@<>(),;:"[\]\\]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63})+$/;
// "Robin <robin@example.org>, sam@example.org" → ['robin@example.org','sam@example.org']; anything else stays unresolved.
export function addresses(value){
  const out=[],unresolved=[];
  for(const piece of String(value??'').split(/[,;\n]+/).map(s=>s.trim()).filter(Boolean)){
    const inside=piece.match(/<([^<>]+)>\s*$/);
    const address=(inside?inside[1]:piece).trim();
    if(emailPattern.test(address))out.push(address.toLowerCase());else unresolved.push(piece);
  }
  return {list:[...new Set(out)],unresolved};
}

const cleanEntry=v=>String(v??'').trim().toLowerCase().replace(/^mailto:/,'');
export function readActSettings(storage=globalThis.localStorage){
  const base=actDefaults();
  try{
    const v=JSON.parse(storage?.getItem(actSlot)||'null');
    if(v&&typeof v==='object'){
      for(const t of actTools)base.auto[t]=v.auto?.[t]===true;
      if(Array.isArray(v.never))base.never=[...new Set(v.never.map(cleanEntry).filter(Boolean))].slice(0,500);
    }
  }catch{}
  return base;
}
export function saveActSettings(next,storage=globalThis.localStorage){
  const v=readActSettings({getItem:()=>JSON.stringify(next)});
  try{storage?.setItem(actSlot,JSON.stringify(v));}catch{}
  return v;
}
// An entry is a whole address (sam@example.org) or a domain (@example.org or example.org, which also covers its subdomains).
export function neverSend(address,never=[]){
  const a=cleanEntry(address);const domain=a.split('@')[1]||'';
  return never.some(raw=>{
    const e=cleanEntry(raw);if(!e)return false;
    if(e.includes('@')&&!e.startsWith('@'))return e===a;
    const d=e.replace(/^@/,'');
    return domain===d||domain.endsWith('.'+d);
  });
}

const allowed={
  gmail_draft:['tool','to','cc','subject','body','reply'],
  gmail_send:['tool','to','cc','subject','body','reply'],
  drive_create:['tool','name','body'],
  drive_edit:['tool','ref','mode','body']
};
export function parseAction(text){
  if(typeof text!=='string'||text.length>40000)return null;
  const raw=text.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i,'$1');
  if(!raw.startsWith('{'))return null;
  let v;try{v=JSON.parse(raw);}catch{return null;}
  if(!v||typeof v!=='object'||!actTools.includes(v.tool))return null;
  if(Object.keys(v).some(k=>!allowed[v.tool].includes(k)))return null;
  for(const k of Object.keys(v))if(typeof v[k]!=='string')return null;
  const body=String(v.body||'');
  if(!body.trim()||body.length>30000)return null;
  if(v.tool.startsWith('gmail')){
    if((v.to||'').length>600||(v.cc||'').length>600||(v.subject||'').length>250)return null;
    if(v.reply&&!/^M[a-z]{5}[1-9]\d{0,5}$/.test(v.reply))return null;
    if(!v.reply&&!String(v.to||'').trim())return null;
    return {tool:v.tool,to:String(v.to||'').trim(),cc:String(v.cc||'').trim(),subject:String(v.subject||'').trim(),body,reply:v.reply||''};
  }
  if(v.tool==='drive_create'){
    if(!String(v.name||'').trim()||v.name.length>200)return null;
    return {tool:v.tool,name:v.name.trim(),body};
  }
  if(!/^G[a-z]{5}[1-9]\d{0,5}$/.test(v.ref||''))return null;
  const mode=v.mode||'append';if(!['append','replace'].includes(mode))return null;
  return {tool:v.tool,ref:v.ref,mode,body};
}
// Like a lookup, the request can follow a sentence: the last valid action in the reply counts.
export function findAction(text){
  if(typeof text!=='string')return null;
  const whole=parseAction(text);if(whole)return whole;
  const blocks=[...text.slice(0,60000).matchAll(/```(?:json)?\s*(\{[\s\S]*?\})\s*```|(\{[^{}]*"tool"\s*:\s*"(?:gmail_draft|gmail_send|drive_create|drive_edit)"[^{}]*\})/g)].map(m=>m[1]||m[2]);
  for(const b of blocks.reverse()){const a=parseAction(b);if(a)return a;}
  return null;
}
// The scrub shows names to the model as [Visitor] and [Resident]; what goes out uses the real names.
export const restoreNames=(text,{person=PERSON,resident=RES}={})=>String(text??'').replaceAll('[Visitor]',person).replaceAll('[Resident]',resident);
// Placeholders the scrub left in the words. The card points them out, and auto-approve holds back.
export const placeholders=text=>[...new Set(String(text).match(/\[(?:email|link|number|postal|network|coordinates|handle|id|place|private|redacted)\]/g)||[])];

// Everything an approve card shows and an approval sends, with the reasons it can't go yet.
export function prepare(action,{to,cc,reply=null,file=null,never=[]}={}){
  const out={tool:action.tool,label:actLabels[action.tool],body:restoreNames(action.body),problems:[]};
  if(action.tool.startsWith('gmail')){
    const toList=addresses(to??(reply?(reply.replyTo||reply.from):action.to));
    const ccList=addresses(cc??action.cc);
    out.to=toList.list;out.cc=ccList.list;
    out.subject=restoreNames(action.subject||(reply?(/^re:/i.test(reply.subject||'')?reply.subject:'Re: '+(reply.subject||'')):''));
    if(reply){out.threadId=reply.threadId||'';out.inReplyTo=reply.messageId||'';out.references=reply.references||'';}
    if(!out.to.length)out.problems.push('Add the address it goes to.');
    if(toList.unresolved.length||ccList.unresolved.length)out.problems.push('Not an address yet: '+[...toList.unresolved,...ccList.unresolved].join(', ')+'.');
    const blocked=[...out.to,...out.cc].filter(a=>neverSend(a,never));
    if(blocked.length){out.blocked=blocked;out.problems.push('On your never-send list: '+blocked.join(', ')+'. This can’t go.');}
  }else if(action.tool==='drive_create'){out.name=restoreNames(action.name);}
  else{
    out.mode=action.mode;
    if(!file)out.problems.push(action.ref+' is not a Drive file from this unlock. '+RES+' needs to search Drive again for a fresh ref.');
    else out.name=file.name;
  }
  out.placeholders=placeholders(out.body+' '+(out.subject||''));
  return out;
}
// Auto-approve is a choice per kind of action, and it never covers a blocked or unfinished one.
export function mayAuto(prepared,settings){
  return Boolean(settings?.auto?.[prepared.tool])&&!prepared.problems.length&&!prepared.placeholders.length;
}
export async function perform(prepared,{google,file}){
  if(prepared.problems.length)throw Error(prepared.problems[0]);
  if(prepared.tool==='gmail_draft'||prepared.tool==='gmail_send'){
    const message={to:prepared.to,cc:prepared.cc,subject:prepared.subject,body:prepared.body,threadId:prepared.threadId,inReplyTo:prepared.inReplyTo,references:prepared.references};
    if(prepared.tool==='gmail_draft'){await google.mailDraft(message);return 'drafted in Gmail to '+prepared.to.join(', ')+(prepared.subject?' · "'+prepared.subject.slice(0,60)+'"':'')+'. It waits in Drafts, not sent';}
    await google.mailSend(message);return 'sent to '+prepared.to.join(', ')+(prepared.cc.length?' (cc '+prepared.cc.join(', ')+')':'')+(prepared.subject?' · "'+prepared.subject.slice(0,60)+'"':'');
  }
  if(prepared.tool==='drive_create'){const made=await google.driveCreate({name:prepared.name,body:prepared.body});return 'made "'+made.name+'" in Drive';}
  const made=await google.driveEdit(file,{body:prepared.body,mode:prepared.mode});
  return (prepared.mode==='replace'?'replaced the text of "':'added to "')+made.name+'" in Drive';
}
// A receipt for the resident. Addresses stay out of it, because the model never sees them.
export const actReceipt=(prepared,{done='',error='',declined=false,auto=false}={})=>{
  const what=prepared.tool+(prepared.name?' "'+String(prepared.name).slice(0,60)+'"':prepared.subject?' "'+String(prepared.subject).slice(0,60)+'"':'');
  const state=declined?'declined by '+PERSON+', nothing was done':error?'failed: '+String(error).slice(0,140):(auto?'auto-approved, ':'approved by '+PERSON+', ')+String(done).replace(/ to [^·]+/,' ').replace(/\s+/g,' ').trim();
  return (what+' · '+state).slice(0,400);
};

export const actInstructions=({mail=false,drive=false}={})=>[
  'You can also ask to write in Google. Output ONLY one JSON object, then wait. '+PERSON+' sees the exact words and who it goes to, and approves or declines it, unless they have chosen to let that kind go on its own.',
  mail?'{"tool":"gmail_draft","reply":"Mabcde1","body":"…"} drafts a reply to an email you read; it waits in Drafts. {"tool":"gmail_send","reply":"Mabcde1","body":"…"} sends that reply. For a new email use "to" with a name or the address '+PERSON+' gave you, and a "subject"; '+PERSON+' fills in or checks the address. Optional "cc".':'',
  drive?'{"tool":"drive_create","name":"Title","body":"…"} makes a new Google Doc. {"tool":"drive_edit","ref":"Gabcde1","mode":"append","body":"…"} adds to a Drive file the House made ("replace" swaps its text). The House can’t change or delete files it didn’t make.':'',
  'Each one comes back with a receipt that says whether it was done. Until a receipt says sent or made, it wasn’t. Write the words as you mean them: they go out as they are.'
].filter(Boolean).join('\n');
