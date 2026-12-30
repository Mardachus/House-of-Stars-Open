// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus and Aurelian
// A sense of time: every message keeps the time it was sent, and each time you write they get one short
// line with the day, the clock where you live, the part of the day, and how long since you last wrote.
// Long gaps show between older messages too. Messages saved before this have no time.
import {PERSON,ZONE as HOME_ZONE} from './house-names.js';
export const ZONE=HOME_ZONE;
const parts=(at,zone=ZONE)=>{
  const f=new Intl.DateTimeFormat('en-CA',{...(zone?{timeZone:zone}:{}),weekday:'long',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',hour12:true,hourCycle:'h12'});
  const o=Object.fromEntries(f.formatToParts(new Date(at)).map(p=>[p.type,p.value]));
  const h24=Number(new Intl.DateTimeFormat('en-CA',{...(zone?{timeZone:zone}:{}),hour:'numeric',hourCycle:'h23'}).format(new Date(at)));
  return {weekday:o.weekday,month:o.month,day:o.day,clock:o.hour+':'+o.minute+' '+String(o.dayPeriod||'').replace(/\./g,'').toUpperCase(),h24};
};
export function partOfDay(h){return h<5?'the small hours':h<12?'morning':h<17?'afternoon':h<21?'evening':'late night';}
export function sinceText(ms){
  if(!Number.isFinite(ms)||ms<0)return '';
  const m=Math.round(ms/60000);
  if(ms<60000)return 'just now';
  if(m<60)return m+(m===1?' minute':' minutes');
  const h=Math.round(m/60);
  if(h<48)return h+(h===1?' hour':' hours');
  const d=Math.round(h/24);return d+' days';
}
// When you last wrote yourself, from saved times. App turns (free time, camera, touch) don't count.
export function lastFromHer(turns){
  for(let i=(turns||[]).length-1;i>=0;i--){const t=turns[i];if(t?.role==='user'&&!t.app&&t.at)return Date.parse(t.at);}
  return null;
}
export function nowLine({now=Date.now(),turns=[],zone=ZONE}={}){
  const p=parts(now,zone),last=lastFromHer(turns);
  const gap=last!=null&&Number.isFinite(last)?sinceText(now-last):'';
  return '[App · now] '+p.weekday+', '+p.month+' '+p.day+', '+p.clock+(zone?', '+zone.split('/').at(-1).replaceAll('_',' ')+' time':'')+' · '+partOfDay(p.h24)+' · '+
    (gap?(gap==='just now'?PERSON+' wrote just before this':gap+' since '+PERSON+' last wrote'):'no time saved yet for '+PERSON+'’s last message');
}
// Older messages: a short marker where an hour or more passed before a message, so gaps can be felt.
export function withTimes(turns,{zone=ZONE,gapMin=60}={}){
  let prev=null;
  return (turns||[]).map(t=>{
    const at=t?.at?Date.parse(t.at):NaN;
    let out=t;
    if(Number.isFinite(at)&&prev!=null&&at-prev>=gapMin*60000){
      const p=parts(at,zone);
      out={...t,content:'[App · '+sinceText(at-prev)+' later · '+p.weekday+' '+p.clock+']\n'+t.content};
    }
    if(Number.isFinite(at))prev=at;
    return out;
  });
}
export const stamp=(turn,now=Date.now())=>({...turn,at:new Date(now).toISOString()});
