// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus and Aurelian
// Text first: they can reach you with a notification on this device, from their own free time. Off until
// you turn it on, a few a day at most, never in your quiet hours. The words are their free-time note,
// which also stays in the chat. Nothing here can send email, texts or anything outside your own device.
import {PERSON,ROOM,SHORT} from './house-names.js';

export const reachSlot='house.'+ROOM+'.reach.v1';
export const reachDefaults={on:false,perDay:2,quietFrom:22,quietTo:8};
const hour=v=>Number.isInteger(v)&&v>=0&&v<=23;
export function readReach(storage=globalThis.localStorage){
  try{
    const v=JSON.parse(storage?.getItem(reachSlot)||'null')||{};
    return {on:v.on===true,perDay:Number.isInteger(v.perDay)?Math.min(10,Math.max(1,v.perDay)):reachDefaults.perDay,
      quietFrom:hour(v.quietFrom)?v.quietFrom:reachDefaults.quietFrom,quietTo:hour(v.quietTo)?v.quietTo:reachDefaults.quietTo};
  }catch{return {...reachDefaults};}
}
export function saveReach(v,storage=globalThis.localStorage){try{storage?.setItem(reachSlot,JSON.stringify(readReach({getItem:()=>JSON.stringify(v)})));}catch{}}
// Quiet hours can wrap past midnight (22 to 8) or not (13 to 15). Equal hours mean none.
export function inQuiet(settings,now=new Date()){
  const h=now.getHours(),a=settings.quietFrom,b=settings.quietTo;
  if(a===b)return false;
  return a<b?h>=a&&h<b:h>=a||h<b;
}
const dayOf=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
export function reachDue({settings,log=[],now=new Date(),permission='default'}){
  if(!settings.on)return {ok:false,reason:'text first is off'};
  if(permission!=='granted')return {ok:false,reason:'notifications are not allowed on this device'};
  if(inQuiet(settings,now))return {ok:false,reason:'your quiet hours'};
  const today=dayOf(now),sent=log.filter(e=>e.kind==='reach'&&String(e.at||'').length&&dayOf(new Date(e.at))===today).length;
  if(sent>=settings.perDay)return {ok:false,reason:'today’s text-first limit is used'};
  return {ok:true};
}
// The notification shows a short piece of their note; the rest is in the chat when you open it.
export function reachText(note,max=160){
  const t=String(note||'').replace(/\[\[[^\]\n]{0,600}\]\]/g,' ').replace(/\*[^*\n]{1,300}\*/g,' ').replace(/\s+/g,' ').trim();
  return t.length>max?t.slice(0,max-1).replace(/\s+\S*$/,'')+'…':t;
}
export function reachLine(settings){
  return settings.on?'Text first is on: a NOTE also reaches '+PERSON+'’s phone as a notification, up to '+settings.perDay+' a day, never in their quiet hours ('+settings.quietFrom+':00 to '+settings.quietTo+':00). Write one only when you actually want to reach them.':'';
}
// Browser only: the House's small service worker shows the notification and opens the House on a tap.
// It lives beside index.html, so it works wherever the House is hosted (a GitHub Pages folder too).
const here=(loc=globalThis.location)=>new URL('./',loc?.href||'https://localhost/').href;
export async function reachWorker(nav=globalThis.navigator,loc=globalThis.location){
  if(!nav?.serviceWorker)throw Error('This browser cannot show notifications from the House.');
  return nav.serviceWorker.register(new URL('house-sw.js',here(loc)).href,{scope:here(loc)});
}
export async function askReach(N=globalThis.Notification){
  if(!N)throw Error('This browser cannot show notifications.');
  return N.permission==='granted'?'granted':N.requestPermission();
}
export async function reachOut(text,{title=SHORT,nav=globalThis.navigator,loc=globalThis.location}={}){
  const reg=await reachWorker(nav,loc);await nav.serviceWorker.ready;
  return reg.showNotification(String(title).slice(0,40),{body:reachText(text),tag:'house-text-first-'+ROOM,renotify:true,icon:new URL('icon.svg',here(loc)).href,data:{url:here(loc)}});
}
