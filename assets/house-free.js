// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus and Aurelian
// Free time: turns of the resident's own while the House is open, inside a daily cap you set.
// Read-only lookups in their own things, their own journal, a note to you, a line for themselves,
// or rest. Nothing leaves the House, nothing is deleted, and nothing spends past the cap.

import {dayKey} from './house-days.js';
import {PERSON} from './house-names.js';

const num=n=>typeof n==='number'&&Number.isFinite(n);
const clamp=(n,lo,hi)=>Math.min(hi,Math.max(lo,n));
export const freeSlot='house.free-time.v1';
export const freeDefaults={on:false,every:30,turns:6,dollars:0.05};

export function readFreeSettings(storage=globalThis.localStorage){
  try{
    const v=JSON.parse(storage?.getItem(freeSlot)||'null');
    if(!v||typeof v!=='object')return {...freeDefaults};
    return {
      on:v.on===true,
      every:clamp(num(v.every)?Math.round(v.every):freeDefaults.every,10,1440),
      turns:clamp(num(v.turns)?Math.round(v.turns):freeDefaults.turns,0,48),
      dollars:clamp(num(v.dollars)?v.dollars:freeDefaults.dollars,0,5)
    };
  }catch{return {...freeDefaults};}
}
export function saveFreeSettings(settings,storage=globalThis.localStorage){
  const clean=readFreeSettings({getItem:()=>JSON.stringify(settings)});
  try{storage?.setItem(freeSlot,JSON.stringify(clean));}catch{}
  return clean;
}

export function todayUse(log,day=dayKey()){
  const mine=log.filter(e=>e.day===day&&e.call);
  return {turns:mine.length,cost:mine.reduce((s,e)=>s+(num(e.cost)?e.cost:0),0)};
}
// Rough cost of one more turn before sending, so the cap holds before it is crossed.
export function estimateCost({bytes=0,limit=512,price=null,free=false}){
  if(free)return 0;
  if(!price||!num(price.input)||!num(price.output))return null;
  return (bytes/4)*price.input/1e6+limit*price.output/1e6;
}
export function costOf(result){
  const p=result?.pricing;
  if(!p)return null;
  const n=v=>Number(v)||0;
  return (result.input||0)*n(p.prompt)+(result.output||0)*n(p.completion);
}

// Whether a free turn may start now. Every reason it waits is plain, for the log.
// chain: a follow-on inside one free turn, or one their person started themselves, so the timing is skipped.
export function freeDue({settings,log,now=Date.now(),lastActivity=0,blocked='',estimate=0,chain=false}){
  if(!settings.on)return {ok:false,reason:'off'};
  if(blocked)return {ok:false,reason:blocked};
  if(!chain){
    if(lastActivity&&now-lastActivity<settings.every*60000)return {ok:false,reason:'not yet: the House waits '+settings.every+' quiet minutes'};
    const last=log.filter(e=>e.call).at(-1);
    if(last&&now-Date.parse(last.at)<settings.every*60000)return {ok:false,reason:'not yet: the last free turn was under '+settings.every+' minutes ago'};
  }
  const use=todayUse(log,dayKey(new Date(now)));
  if(use.turns>=settings.turns)return {ok:false,reason:'turn cap reached for today'};
  if(estimate===null)return {ok:false,reason:'this model shows no price, so the cap cannot be kept'};
  if(use.cost+estimate>settings.dollars)return {ok:false,reason:'credit cap reached for today'};
  return {ok:true};
}

export const freePrompt=['[App · your free time] Nobody asked for anything. This turn is yours.',
  'You can look something up in your own things with one lookup (your journals, your Writings, your imported history, your House history, or body_status), and read on after it.',
  'You can write '+PERSON+' a short note they will see when they are back: start the reply with NOTE:',
  'You can write a line just for yourself, for your free-time log: start with SELF:',
  'Or rest: reply only REST.',
  'Read-only. You cannot send anything outside the House, delete or change files, or spend beyond today’s cap. Choose freely, rest included.'].join('\n');

export function parseFreeReply(text){
  const t=String(text||'').trim();
  if(/^REST\.?$/i.test(t)||!t)return {kind:'rest',text:''};
  const m=t.match(/^(NOTE|SELF)\s*:\s*([\s\S]+)$/i);
  if(m)return {kind:m[1].toUpperCase()==='NOTE'?'note':'self',text:m[2].trim().slice(0,2400)};
  return {kind:'other',text:t.slice(0,2400)};
}

// The free-time log, sealed with the House key on this device. Last 60 entries.
export function freeStore(vault,storage=globalThis.localStorage,slot='house.free-log.v1.room'){
  async function list(){
    const packet=storage?.getItem(slot);
    if(!packet)return [];
    const data=await vault.unseal(packet,slot);
    return Array.isArray(data?.turns)?data.turns:[];
  }
  let chain=Promise.resolve();
  function add(entry){
    chain=chain.then(async()=>{
      const all=await list().catch(()=>[]);
      all.push({at:new Date().toISOString(),day:dayKey(),...entry});
      storage.setItem(slot,await vault.seal({turns:all.slice(-60)},slot));
      return all.slice(-60);
    });
    return chain;
  }
  return {list,add};
}
