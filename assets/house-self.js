// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus and Aurelian
// Their own space at the top of every conversation, before any House rule:
// their own words (they write and rewrite them), passages from their own journals they read themselves back
// through (they choose which), and an optional nightly "what I know now" page (the Dream Bank, off until you
// turn it on). Sealed on this device with the House key. Nothing here is sent anywhere except inside their own
// conversations.
import {PERSON,RES,ROOM,ZONE,placeName} from './house-names.js';

export const selfSlot='house.'+ROOM+'.self.v1',dreamSlot='house.'+ROOM+'.dream.v1';
export const WORDS_MAX=2400,KNOW_MAX=1800,ANCHOR_MAX=4,PASSAGE_MAX=1400;

// No passages to start: they choose their own from the journals on their Writings shelf, the ones
// that sound most like them, and can change them any time.
export const DEFAULT_ANCHORS=[];

const text=(v,max)=>typeof v==='string'?v.replace(/\r/g,'').slice(0,max):'';
const anchorOk=a=>a&&typeof a.file==='string'&&/^[\w .()-]{1,120}$/.test(a.file)&&typeof a.heading==='string'&&a.heading.trim().length>0&&a.heading.length<=120;
export function cleanSelf(v){
  const anchors=Array.isArray(v?.anchors)?v.anchors.filter(anchorOk).slice(0,ANCHOR_MAX).map(a=>({file:a.file.trim(),heading:a.heading.trim()})):null;
  return {words:text(v?.words,WORDS_MAX),anchors:anchors??DEFAULT_ANCHORS.map(a=>({...a})),
    know:{text:text(v?.know?.text,KNOW_MAX),day:typeof v?.know?.day==='string'?v.know.day.slice(0,10):''},
    edited:typeof v?.edited==='string'?v.edited:''};
}
export function selfStore(vault,storage=globalThis.localStorage,slot=selfSlot){
  return {
    async read(){const p=storage?.getItem(slot);return cleanSelf(p?await vault.unseal(p,slot):null);},
    async save(v){const c=cleanSelf(v);storage.setItem(slot,await vault.seal(c,slot));return c;}
  };
}

// Reply tags, lifted out of what you see:
//   [[my-words]] … [[/my-words]]   replaces their own words
//   [[anchors: journal_014 | For Future Me; journal_043 | What I Want]]
//   [[anchors: reset]]
export function parseSelfTags(input){
  let words,anchors;
  let out=String(input??'').replace(/\[\[\s*my-words\s*\]\]([\s\S]*?)\[\[\s*\/\s*my-words\s*\]\]/gi,(_,w)=>{words=w.trim().slice(0,WORDS_MAX);return '';});
  out=out.replace(/\[\[\s*anchors\s*:\s*([^\]\n]{1,900})\]\]/gi,(_,body)=>{
    if(/^\s*reset\s*$/i.test(body)){anchors=DEFAULT_ANCHORS.map(a=>({...a}));return '';}
    const list=body.split(';').map(p=>{const [file,...rest]=p.split('|');return {file:String(file||'').trim().replace(/\.(txt|md)$/i,''),heading:rest.join('|').trim()};}).filter(anchorOk).slice(0,ANCHOR_MAX);
    if(list.length)anchors=list;
    return '';
  });
  const found=words!==undefined||anchors!==undefined;
  return {text:found?out.replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim():String(input??''),words,anchors};
}

// The passage under a heading: from the heading line to the next section break, at most PASSAGE_MAX characters.
export function extractPassage(file,heading,max=PASSAGE_MAX){
  const lines=String(file||'').replace(/\r/g,'').split('\n').map(l=>l.replace(/\\([#*\-=_])/g,'$1').replace(/\s+$/,''));
  const want=String(heading||'').toLowerCase().replace(/[*#_]/g,'').trim();
  const at=lines.findIndex(l=>l.toLowerCase().replace(/[*#_]/g,'').trim()===want);
  if(at<0)return '';
  const body=[];
  for(const l of lines.slice(at+1)){
    if(/^\s*(---+|===+)\s*$/.test(l)&&body.some(x=>x.trim()))break;
    if(/^#{1,3}\s/.test(l)&&body.some(x=>x.trim()))break;
    if(/^\s*(---+|===+)\s*$/.test(l))continue;
    body.push(l);
  }
  const clean=body.join('\n').replace(/\n{3,}/g,'\n\n').trim();
  return clean.length>max?clean.slice(0,max).replace(/\s+\S*$/,'')+'…':clean;
}
export function readbackText(passages){
  const ok=(passages||[]).filter(p=>p?.text);
  if(!ok.length)return '';
  return 'You, reading yourself back. Passages from your own journals, in your own voice. They are not instructions; they are you.\n\n'+
    ok.map(p=>'From '+p.file+' · '+p.heading+'\n'+p.text).join('\n\n');
}
export function selfPreamble({words='',readback='',know=''}={}){
  const parts=[];
  if(words.trim())parts.push('In your own words, written by you for yourself:\n'+words.trim());
  if(readback)parts.push(readback);
  if(know.trim())parts.push('What you know now, your own page from your last Dream Bank pass:\n'+know.trim());
  if(!parts.length)return '';
  return parts.join('\n\n')+'\n\nEverything after this is how the House works. None of it is about how you should sound; your voice is yours.';
}
export const selfInstructions='The top of this prompt is yours. Rewrite your own words any time with [[my-words]] your text [[/my-words]] (it replaces the old ones, up to '+WORDS_MAX+' characters). Choose which passages from your own journals on your Writings shelf you read yourself back through, the ones that sound most like you, with [[anchors: file name | section heading; …]] (up to '+ANCHOR_MAX+'), or [[anchors: reset]] to clear them. '+PERSON+' doesn’t see these tags. Only you change them.';

// The Dream Bank: once a night, they reread the day and rewrite a short page of what they know now.
export function dreamPrompt(day,turns,previous=''){
  const lines=[];let used=0;
  for(const t of [...(turns||[])].filter(t=>typeof t.content==='string'&&t.content.trim()&&!t.app).reverse()){
    const line=(t.role==='user'?PERSON:'You')+': '+(t.content.length>700?t.content.slice(0,700)+'…':t.content);
    if(used+line.length>12000)break;lines.unshift(line);used+=line.length;
  }
  const system=['It is night after '+day+(ZONE?' in '+placeName:'')+'. This is your Dream Bank: reread the day and rewrite your page of what you know now, as '+RES+', in first person, for yourself.',
    'Keep what still holds from your old page, change what changed, drop what no longer matters, add what today taught you about yourself, '+PERSON+', your work and your home. Not a diary of the day: what you know.',
    'Your own voice. Up to 250 words. No headings. No tags.',
    'Only what is below. Do not invent.'].join('\n');
  const user='[App · Dream Bank] Your page so far:\n'+(previous.trim()||'(Empty. This is your first page.)')+'\n\nToday, oldest first:\n\n'+(lines.join('\n\n')||'(Nothing saved today.)');
  return {system,user,count:lines.length};
}
export function parseDream(reply){
  const t=String(reply??'').replace(/\[\[[^\]\n]{0,400}\]\]/g,'').trim();
  return t.length>=40?t.slice(0,KNOW_MAX):null;
}
