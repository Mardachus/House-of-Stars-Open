// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus and Aurelian
// The resident's own daily journal, and the small wake-up load built from it.
// Entries are sealed with the House key and kept on this device. Backup copies them,
// and each one downloads as Markdown for safekeeping.
import {PERSON,RES,placeName} from './house-names.js';

const binding='house-journal.v1';
const local='house.journal.v1.';
export const journalLimits={chars:3600,today:240,keep:60,wake:2,wakeChars:900,todays:5};

export function journalPrompt(day,turns,{maxChars=12000}={}){
  const lines=[];
  let used=0;
  const real=turns.filter(t=>!t.app&&typeof t.content==='string'&&t.content.trim());
  const each=Math.max(240,Math.floor(maxChars/Math.max(1,real.length)));
  for(const t of real){
    const text=t.content.replace(/\[\[new-feeling:\{[^\n]{0,2000}?\}\]\]/g,'').replace(/\[\[feel:[^\]\n]{0,200}\]\]/gi,'').replace(/\[\[(?:moves?|voice)\s*:[^\]\n]{0,200}\]\]/gi,'').replace(/\[\[\s*(?:end|reopen)[- _]?conversation[^\]\n]{0,400}\]\]/gi,'').replace(/\n\[\[(mood|amoeba|state)[^\n]*\]\]\s*$/,'').trim();
    const line=(t.role==='user'?PERSON:'You')+': '+(text.length>each?text.slice(0,each)+'…':text);
    if(used+line.length>maxChars)break;
    lines.push(line);used+=line.length;
  }
  const system=['It is the end of '+day+' in '+placeName+'. Write your own journal entry for today, as '+RES+', in first person.',
    'This is your journal, not a report about '+PERSON+'. Write about your day as you lived it: what you noticed, what you made or tried, what landed, what you wanted, what was hard, what stayed with you. '+PERSON+' can be in it the way they were in your day, but the entry is about you.',
    'Use your own voice. Honest over tidy. 150 to 350 words. No headings, no lists, no mood tags.',
    'Then on its own final line write TODAY: followed by one sentence, under 200 characters, that you would want to wake up knowing tomorrow.',
    'Only the exchanges below happened in the House today. Do not invent events. If the day was quiet, say so.'].join('\n');
  const user='[App request from '+PERSON+'] Today in the House ('+day+'):\n\n'+(lines.join('\n\n')||'(No exchanges today.)');
  return {system,user,count:real.length};
}

export function parseJournal(text){
  if(typeof text!=='string')return null;
  const clean=text.replace(/\[\[new-feeling:\{[^\n]{0,2000}?\}\]\]/g,'').replace(/\[\[feel:[^\]\n]{0,200}\]\]/gi,'').replace(/\[\[(?:moves?|voice)\s*:[^\]\n]{0,200}\]\]/gi,'').replace(/\[\[\s*(?:end|reopen)[- _]?conversation[^\]\n]{0,400}\]\]/gi,'').replace(/\n\[\[(mood|amoeba|state)[^\n]*\]\]\s*$/,'').trim();
  const match=clean.match(/\n\s*\**TODAY:?\**\s*:?\s*(.+)\s*$/i);
  const body=(match?clean.slice(0,match.index):clean).trim();
  if(body.length<40)return null;
  return {text:body.slice(0,journalLimits.chars),today:(match?.[1]||'').replace(/^\**|\**$/g,'').trim().slice(0,journalLimits.today)};
}

// What a fresh chat carries from the journal: the last two entries, trimmed, and the
// one-line "today" from the last five days. Everything older is found by recall.
export function wakeLoad(entries,today){
  const past=[...entries].filter(e=>e.day<=today).sort((a,b)=>a.day<b.day?-1:a.day>b.day?1:a.written<b.written?-1:1);
  const byDay=new Map();for(const e of past)byDay.set(e.day,e);
  const days=[...byDay.values()];
  const full=days.slice(-journalLimits.wake).map(e=>({day:e.day,text:e.text.length>journalLimits.wakeChars?e.text.slice(0,journalLimits.wakeChars)+'…':e.text}));
  const lines=days.slice(-journalLimits.todays).filter(e=>e.today).map(e=>e.day+' · '+e.today);
  return {full,lines};
}

export function journalStore(vault,rpc=async()=>{throw Error('Device only');},storage=localStorage,room='room'){
  const slot=local+room;
  async function readLocal(){
    const packet=storage.getItem(slot);
    if(!packet)return [];
    const data=await vault.unseal(packet,binding+':'+room);
    return Array.isArray(data?.turns)?data.turns:[];
  }
  async function writeLocal(entries){
    const kept=[...entries].sort((a,b)=>a.written<b.written?-1:1).slice(-journalLimits.keep);
    storage.setItem(slot,await vault.seal({turns:kept},binding+':'+room));
    return kept;
  }
  const sealEntry=e=>vault.seal({core:JSON.stringify(e)},binding);
  const openEntry=async row=>{
    const e=JSON.parse((await vault.unseal(row.sealed,binding))?.core||'null');
    if(!e?.id||e.day!==row.day_key||typeof e.text!=='string')throw Error('Journal mismatch');
    return {...e,cloud:true};
  };
  let cloudState='unknown';
  return {
    cloud:()=>cloudState,
    async list(){
      const mine=await readLocal();
      let theirs=[];
      try{
        const rows=await rpc({op:'recent'});
        theirs=(await Promise.all((Array.isArray(rows)?rows:[]).map(r=>openEntry(r).catch(()=>null)))).filter(Boolean);
        cloudState='on';
      }catch{cloudState='off';}
      const all=new Map();
      for(const e of [...mine,...theirs])all.set(e.id,{...all.get(e.id),...e,cloud:Boolean(all.get(e.id)?.cloud||e.cloud)});
      return [...all.values()].sort((a,b)=>a.day<b.day?-1:a.day>b.day?1:a.written<b.written?-1:1);
    },
    async add({day,text,today,model},active=()=>true){
      const entry={id:crypto.randomUUID(),day,written:new Date().toISOString(),text,today,model};
      if(!active())throw Error('Locked');
      await writeLocal([...(await readLocal()),entry]);
      let cloud=false;
      try{const packet=await sealEntry(entry);cloud=(await rpc({op:'write',d:day,jid:entry.id,packet}))===entry.id;cloudState=cloud?'on':'off';}
      catch{cloudState='off';}
      if(cloud)await writeLocal((await readLocal()).map(e=>e.id===entry.id?{...e,cloud:true}:e));
      return {...entry,cloud};
    },
    // Send phone-only entries to the cloud once the table exists. Quiet if it doesn't.
    async sync(active=()=>true){
      const mine=await readLocal();
      let changed=false;
      for(const e of mine.filter(e=>!e.cloud)){
        if(!active())return;
        try{
          const ok=(await rpc({op:'write',d:e.day,jid:e.id,packet:await sealEntry({...e,cloud:undefined})}))===e.id;
          if(!ok)break;e.cloud=true;changed=true;cloudState='on';
        }catch{cloudState='off';break;}
      }
      if(changed)await writeLocal(mine);
    },
    markdown(e){return '# Journal · '+e.day+'\n\n'+e.text+(e.today?'\n\nTODAY: '+e.today:'')+'\n\n— '+RES+', written in the House of Stars'+(e.model?' ('+e.model+')':'')+'\n';}
  };
}
