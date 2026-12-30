// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus and Aurelian
// The exit scrub: no storage, logs or network. Everything that leaves the device goes through here.
const credentials=/\b(?:sk-(?:or-|ant-|proj-)?[a-z0-9_-]{6,}|gh[pousr]_[\w-]{10,}|github_pat_[\w-]+|AKIA[A-Z0-9]{16}|xox[baprs]-[\w-]+|AIza[\w-]{20,}|eyJ[\w-]{6,}\.[\w-]+\.[\w-]+)|-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:password|passwd|passphrase|api[_ -]?key|access[_ -]?token|refresh[_ -]?token|client[_ -]?secret|authorization|private[_ -]?key|secret|house[_ -]?key)["']?\s*(?:[:=]|\bis\b)\s*\S|bearer\s+\S{6,}|[a-z0-9+/]{43}=|\b(?:postgres(?:ql)?|mysql|redis):\/\/\S+/i;
const block='Possible secret or credential detected. Remove it from the draft or selected context. Nothing sent.';
export function checkSecrets(text,keys=[]){
  if(typeof text!=='string')throw Error('Unsupported content. Nothing sent.');
  const scan=text.normalize('NFKC').replace(/[\u200b-\u200f\u2060\ufeff]/gu,'');
  if(credentials.test(scan)||keys.some(k=>typeof k==='string'&&k.length>=8&&scan.includes(k)))throw Error(block);
}
const identifiers=[
  [/\b(?:https?:\/\/|www\.)[^\s"<>\\]+/giu,'[link]'],
  [/(?:mailto:)?(?:[\p{L}\p{N}._%+'!#$&*=?^{}|~-]{1,128}|"[^"\r\n]{1,128}")\s*(?:@|＠|%40|\[at\]|\(at\))\s*[\p{L}\p{N}-]{1,80}(?:(?:[.．]|%2e|\s+(?:[.．]|%2e)\s*|\s*(?:\[dot\]|\(dot\)|\bdot\b)\s*)[\p{L}\p{N}-]{1,63}){1,12}/giu,'[email]'],
  [/[\p{L}\p{N}._%+'-]{1,128}\s+at\s+[\p{L}\p{N}-]{1,80}(?:(?:\.|\s+dot\s+)[\p{L}\p{N}-]{1,63}){1,12}/giu,'[email]'],
  [/(?:^|(?<=\s))@[\w.-]+/gu,'[handle]'],
  [/\b(?:\d{1,3}\.){3}\d{1,3}\b/g,'[network]'],
  [/(?<!\d)[+-]?\d{1,2}\.\d{3,}\s*,\s*[+-]?\d{1,3}\.\d{3,}(?!\d)/g,'[coordinates]'],
  [/\b\d{1,6}[ \t]+(?:[\p{L}.'’-]{1,35}[ \t]+){1,6}(?:street|st|road|rd|avenue|ave|lane|ln|boulevard|blvd|drive|dr|court|ct|way|crescent|cres|place|pl|highway|hwy|terrace|trail|parkway|rue)\b\.?/giu,'[address]'],
  [/\b[A-Z]\d[A-Z][ -]?\d[A-Z]\d\b|\b\d{5}-\d{4}\b/gi,'[postal]'],
  // Phone-like numbers, but not dates (2025-03-13) and not lookup refs (Cabcde12), which the resident needs whole.
  [/(?<![\p{L}\p{N}])(?!\d{4}-\d{2}-\d{2}(?!\d))\+?\(?(?:\d[ \t().-]{0,4}){6,18}\d(?!\d)/gu,'[number]'],
  [/\b(?:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})\b/gi,'[id]'],
];
// Set once at startup from house.config.js. Longest names first.
// keep (the default) lets your two first names through, so the resident always knows who
// they're talking with; without it they become [Visitor] and [Resident].
// Other names, places and contact details stay masked either way.
let people=[],kept=[],guard=[];
const escape=w=>w.replace(/[.*+?^$()|[\]\\{}]/g,'\\$&');
export function setScrubNames({person=[],resident=[],companion=[],keep=false}={}){
  const words=list=>[...new Set(list.map(w=>String(w??'').trim()).filter(w=>w.length>=2))].sort((a,b)=>b.length-a.length);
  // Never inside a placeholder, so scrubbing twice changes nothing: [Resident] stays [Resident].
  const pattern=w=>new RegExp('(?<![\\p{L}\\p{N}\\[])'+escape(w)+'(?![\\p{L}\\p{N}\\]])','giu');
  // A model ID that carries a masked name would undo the mask, so it's refused. Kept names need no check,
  // and a resident called Claude can still talk with a model called claude.
  guard=keep?[]:[...words(person),...words([resident,companion].flat())].map(pattern);
  people=keep?[]:[...words(person).map(w=>[pattern(w),'[Visitor]']),...words([resident,companion].flat()).map(w=>[pattern(w),'[Resident]'])];
  kept=keep?[...words(person),...words([resident,companion].flat())].map(w=>pattern(w)):[];
}
const names=[
  [/(\b(?:live in|living in|located in|based in|from|near|visiting|in|at|to) )(\p{Lu}[\p{L}'’-]+(?: \p{Lu}[\p{L}'’-]+){0,3})/gu,'$1[place]'],
  [/(\b(?:[Mm]y name is|[Nn]amed|[Cc]alled|[Mm]r\.?|[Mm]rs\.?|[Mm]s\.?|[Dd]r\.?) )\p{Lu}[\p{L}'’-]+(?: \p{Lu}[\p{L}'’-]+){0,2}/gu,'$1[person]']
];
export function mask(text,terms=[],keys=[]){
  checkSecrets(text,keys);
  let out=text.normalize('NFC').replace(/[\u200b\u200e\u200f\u2060\ufeff]/gu,'').replace(/(?<=[\p{L}\p{N}])[\u200c\u200d]+(?=[\p{L}\p{N}])/gu,'');
  for(const [pattern,replacement] of identifiers)out=out.replace(pattern,replacement);
  for(const {pattern,alias} of terms)out=out.replace(pattern,alias);
  for(const [pattern,replacement] of people)out=out.replace(pattern,replacement);
  // Kept names are set aside while the place and person patterns run, so "talking to Sam"
  // never turns into "talking to [place]".
  const held=[];
  for(const pattern of kept)out=out.replace(pattern,m=>'\uE000'+(held.push(m)-1)+'\uE001');
  for(const [pattern,replacement] of names)out=out.replace(pattern,replacement);
  if(held.length)out=out.replace(/\uE000(\d+)\uE001/g,(_,i)=>held[Number(i)]??'');
  checkSecrets(out,keys);
  return out;
}
export function aliases(input=''){
  const words=[...new Set(input.split(/\r?\n/).map(x=>x.trim()).filter(Boolean))];
  if(words.length>80||words.some(x=>x.length>100||x.length<2))throw Error('Use up to 80 private terms, 2–100 characters per line.');
  return words.map((word,i)=>({word,alias:'[Private_'+(i+1)+']',pattern:new RegExp('(?<![\\p{L}\\p{N}])'+word.replace(/[.*+?^$()|[\]\\{}]/g,'\\$&')+'(?![\\p{L}\\p{N}])','giu')})).sort((a,b)=>b.word.length-a.word.length);
}
export function exitPayload(input,keys=[],reviewed=false){
  if(!input||typeof (input.model??'')!=='string'||!/^[a-zA-Z0-9_./:@-]{0,180}$/.test(input.model??'')||!Number.isInteger(input.max_tokens??512)||!Array.isArray(input.messages))throw Error('Invalid model or message. Nothing sent.');
  checkSecrets(input.model??'',keys);
  if(input.model?.includes('@')||guard.some(pattern=>{pattern.lastIndex=0;return pattern.test(input.model);}))throw Error('Check the model ID. Nothing sent.');
  const restricted=text=>privateMarker.test(text)||(!reviewed&&sensitive.test(text));
  if(restricted(input.system)||input.messages.some(m=>restricted(m.content)))throw Error('Unfiltered private text. Nothing sent.');
  return {model:input.model,max_tokens:input.max_tokens,system:mask(input.system,[],keys),
    messages:input.messages.map(({role,content})=>{
      if(!['user','assistant'].includes(role))throw Error('Unknown message type. Nothing sent.');
      return {role,content:mask(content,[],keys)};
    })};
}

const sensitive=/\b(?:nsfw|erotica?|erotic|explicit sex|sex(?:ual(?:ly)?)?|porn(?:ography)?|orgasms?|genitals?|penetrat(?:ion|ing|ed)|masturbat\w*|naked|nudes?|cock|pussy|clitoris|vagina|penis|blowjob|thrusting|cum(?:ming)?|fuck(?:ing|ed)? me)\b/iu;
const privateMarker=/\[\[private\]\]/iu;
export function protectedCopy(state,first,keys=[],skipped=[],included=new Set(),flagged=[]){
  const terms=aliases(state.privateTerms);
  function clean(value,label,check=value){
    checkSecrets(value,keys);
    const scan=check.normalize('NFKC').replace(/[\u200b-\u200f\u2060\ufeff]/gu,'');
    const alwaysPrivate=privateMarker.test(scan);
    if(!alwaysPrivate&&sensitive.test(scan))flagged.push(label);
    if(alwaysPrivate||(sensitive.test(scan)&&!included.has(label))){
      if(label==='draft'&&alwaysPrivate)throw Error('Private passage detected in the draft. Edit it before sending. Nothing sent.');
      skipped.push(label);
      return '[Private passage withheld]';
    }
    return mask(value,terms,keys);
  }
  let lookup;
  if(state.lookup){
    const {title,path='',text,page,more}=state.lookup;
    // Scrub before paging so no partial email, address or key crosses a page edge.
    const safe=clean(text,'fetch result',path+'\n'+text);
    const chars=Array.from(safe);
    const start=page?(page-1)*4000:0;
    lookup={title,moreGroups:state.lookup.moreGroups,page:page||state.lookup.listPage||1,more:page?chars.length>start+4000:more,
      text:page?chars.slice(start,start+4000).join('')||'End of record.':safe};
  }
  return {
    lookup,model:state.model,limit:state.limit,mood:(state.mood||[]).map(x=>clean(x,'status')),
    self:clean(state.selfWords||'','your own words'),album:clean(state.albumText||'','album labels'),sight:clean(state.sightText||'','sight notebook'),readback:clean(state.readbackText||'','reading yourself back'),know:clean(state.knowText||'','what you know now'),anchor:clean(state.anchor||'','continuity note'),wake:clean(state.wakeText||'','journal memory'),note:clean(state.note||'','status note'),core:clean(state.core||'','authored text'),
    writings:(state.writings||[]).map(({text,path},i)=>({text:clean(text,'writing '+(i+1),(path||'')+'\n'+text)})),
    sources:state.sources.map(({sender,blocks},i)=>({
      sender:['assistant','human','user'].includes(sender)?sender:'unknown',
      blocks:blocks.map((b,j)=>clean(b,'archive message '+(i+1)+' block '+(j+1)))
    })),
    turns:state.turns.map(({role,content},i)=>({role,content:clean(content,'chat message '+(i+1))})),
    draft:first?'':clean(state.draft,'draft')
  };
}
