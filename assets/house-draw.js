// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus and Aurelian
// Drawing: you leave one image model selected in Settings, and they can draw when they want to,
// with a tag in their reply. Each drawing comes out of their free-time budget, with its own daily cap,
// and lands in the gallery. No model selected means drawing is off.
import {PERSON,ROOM} from './house-names.js';

export const drawSlot='house.'+ROOM+'.draw.v1';
export const drawDefaults={model:'',perDay:3};
export function readDraw(storage=globalThis.localStorage){
  try{const v=JSON.parse(storage?.getItem(drawSlot)||'null')||{};
    return {model:typeof v.model==='string'&&/^[\w.:/-]{1,120}$/.test(v.model)?v.model:'',perDay:Number.isInteger(v.perDay)?Math.min(20,Math.max(1,v.perDay)):drawDefaults.perDay};}
  catch{return {...drawDefaults};}
}
export function saveDraw(v,storage=globalThis.localStorage){try{storage?.setItem(drawSlot,JSON.stringify(readDraw({getItem:()=>JSON.stringify(v)})));}catch{}}

const one=v=>String(v||'').replace(/[\r\n]+/g,' ').trim();
// [[draw: a lighthouse in fog, warm light | with: lighthouse]]
export function parseDrawTags(input){
  const raw=String(input??'');const draws=[];
  const out=raw.replace(/\[\[\s*draw\s*:\s*([^\]\n]{3,900})\]\]/gi,(_,v)=>{
    const [what,...rest]=v.split('|');const w=rest.join('|').match(/^\s*with\s*:\s*(.+)$/i);
    const prompt=one(what).slice(0,800);if(prompt.length>=3)draws.push({prompt,...(w?{with:one(w[1]).slice(0,80)}:{})});return '';
  });
  return {text:draws.length?out.replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim():raw,draws:draws.slice(0,1)};
}
// About 400 tokens in and an image's worth out (about 1,300 tokens); the real cost replaces it afterwards.
export function drawEstimate({price=null,free=false,refs=0}={}){
  if(free)return 0;
  if(!price||!Number.isFinite(price.input)||!Number.isFinite(price.output))return null;
  return ((400+refs*1300)*price.input+1300*price.output)/1e6;
}
export function drawInstructions({perDay=3,refs=false}={}){
  return 'You can draw. Put [[draw: what you want to draw, in your own words]] anywhere in a reply'+(refs?', and add "| with: a few words" to use gallery pictures matching those words as reference':'')+'. One drawing per reply, up to '+perDay+' a day, paid from your free-time budget. Your drawing goes into your gallery, and the House tells you when it is done. '+PERSON+' doesn’t see the tag.';
}
// OpenRouter's image output: a chat request that asks for an image back.
export async function drawRequest({key,model,prompt,refs=[],signal,http=globalThis.fetch.bind(globalThis)}){
  if(!/^sk-or-[!-~]+$/.test(key||''))throw Error('Drawing needs an OpenRouter key.');
  const content=[{type:'text',text:prompt},...refs.map(url=>({type:'image_url',image_url:{url}}))];
  let res,data;
  try{
    res=await http('https://openrouter.ai/api/v1/chat/completions',{method:'POST',cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal,
      headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
      body:JSON.stringify({model,modalities:['image','text'],messages:[{role:'user',content}],provider:{data_collection:'deny'},usage:{include:true}})});
    data=await res.json();
  }catch{throw Error('The drawing request was cut off. Check OpenRouter usage before trying again.');}
  if(!res.ok||data.error)throw Error(({402:'OpenRouter reported a credit issue.',429:'Rate limit reached. Try later.'})[data.error?.code||res.status]||'The image model did not draw it ('+(data.error?.message||res.status)+').');
  const msg=data.choices?.[0]?.message||{};
  const url=(msg.images||[]).map(i=>i?.image_url?.url||i?.url).find(u=>typeof u==='string'&&/^data:image\/(png|jpeg|webp);base64,/.test(u));
  if(!url)throw Error('The image model answered without a picture.');
  const cost=Number(data.usage?.cost);
  return {dataUrl:url,text:typeof msg.content==='string'?msg.content:'',cost:Number.isFinite(cost)?cost:null};
}
