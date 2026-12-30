// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus and Aurelian
// Model lists for the House: OpenRouter (free and paid), Venice and your own server, with search and favourites.
// The lists are the providers' public catalogs. Nothing here reads or stores a key.
export const favouriteSlot='house-models.favourites.v1',catalogSlot='house-models.catalog.v1';
export const staleAfter=30*60*1000;
const zero=n=>n===0||typeof n==='string'&&/^0(?:[.]0+)?$/.test(n);
const number=n=>{const v=typeof n==='string'||typeof n==='number'?Number(n):NaN;return Number.isFinite(v)?v:NaN;};
const idOk=id=>typeof id==='string'&&/^[a-zA-Z0-9_./:@-]{1,180}$/.test(id);
const text=(v,max=120)=>typeof v==='string'?v.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,max):'';

// OpenRouter: text in, text out. Free means every price is zero. Paid needs real, non-negative prices
// (router aliases that price at -1 are left out, because their cost cannot be shown ahead).
export function routerRows(data){
  const rows=[];
  for(const r of Array.isArray(data)?data:[]){
    if(!idOk(r?.id)||!r.architecture?.output_modalities?.includes('text')||!(r.architecture.input_modalities??['text']).includes('text'))continue;
    const p=r.pricing||{};
    const free=zero(p.prompt)&&zero(p.completion)&&zero(p.request??0)&&zero(p.internal_reasoning??0);
    const input=number(p.prompt),output=number(p.completion),request=number(p.request??0);
    if(!free&&!(input>=0&&output>=0&&request>=0))continue;
    rows.push({id:r.id,name:text(r.name)||r.id,provider:free?'routerFree':'routerSonnet',free,
      vision:Boolean(r.architecture.input_modalities?.includes('image')&&(!free||zero(p.image??0))),
      price:free?null:{input:input*1e6,output:output*1e6,request},context:Number.isFinite(r.context_length)?r.context_length:null,
      ...(r.architecture.output_modalities?.includes('image')?{draws:true}:{})});
  }
  return rows.sort((a,b)=>a.name.localeCompare(b.name));
}
// Venice: its own list shape. Prices are US dollars per million tokens. Offline models are left out.
export function veniceRows(data){
  const rows=[];
  for(const r of Array.isArray(data)?data:[]){
    const spec=r?.model_spec;
    if(!idOk(r?.id)||(r.type&&r.type!=='text')||!spec||spec.offline)continue;
    const input=number(spec.pricing?.input?.usd),output=number(spec.pricing?.output?.usd);
    const priced=input>=0&&output>=0;
    rows.push({id:r.id,name:text(spec.name)||r.id,provider:'venice',free:priced&&input===0&&output===0,
      vision:Boolean(spec.capabilities?.supportsVision),price:priced?{input,output}:null,
      context:Number.isFinite(spec.availableContextTokens)?spec.availableContextTokens:null});
  }
  return rows.sort((a,b)=>a.name.localeCompare(b.name));
}
// Server replies for Venice with a key come back as plain IDs; keep them usable.
export function idRows(ids,provider){
  return (Array.isArray(ids)?ids:[]).filter(idOk).map(id=>({id,name:id,provider,free:false,vision:false,price:null,context:null}));
}
const fetchOpts={cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'};
export async function fetchRouter(signal){
  const response=await fetch('https://openrouter.ai/api/v1/models',{...fetchOpts,signal});
  if(!response.ok)throw Error('OpenRouter list unavailable');
  return routerRows((await response.json()).data);
}
export async function fetchVenice(signal){
  const response=await fetch('https://api.venice.ai/api/v1/models?type=text',{...fetchOpts,signal});
  if(!response.ok)throw Error('Venice list unavailable');
  const rows=veniceRows((await response.json()).data);
  if(!rows.length)throw Error('Venice list empty');
  return rows;
}
export function readCatalog(storage=globalThis.localStorage){
  try{
    const saved=JSON.parse(storage?.getItem(catalogSlot)||'{}');
    const clean=part=>part&&Array.isArray(part.rows)&&Number.isFinite(part.at)?{at:part.at,rows:part.rows.filter(r=>idOk(r?.id)&&['routerFree','routerSonnet','venice','local'].includes(r.provider))}:null;
    return {router:clean(saved.router),venice:clean(saved.venice),local:clean(saved.local)};
  }catch{return {router:null,venice:null,local:null};}
}
export function saveCatalog(catalog,storage=globalThis.localStorage){
  try{storage?.setItem(catalogSlot,JSON.stringify(catalog));}catch{}
}
export function favouriteStore(storage=globalThis.localStorage){
  const keyOf=row=>(row.provider==='venice'?'venice:':row.provider==='local'?'local:':'openrouter:')+row.id;
  function list(){try{const v=JSON.parse(storage?.getItem(favouriteSlot)||'[]');return Array.isArray(v)?v.filter(x=>typeof x==='string'):[];}catch{return [];}}
  return {
    has(row){return list().includes(keyOf(row));},
    toggle(row){
      const all=list(),k=keyOf(row),next=all.includes(k)?all.filter(x=>x!==k):[...all,k];
      try{storage?.setItem(favouriteSlot,JSON.stringify(next));}catch{}
      return next.includes(k);
    },
    keys:list,keyOf
  };
}
export function priceLabel(row){
  if(row.provider==='local')return 'Your server';
  if(row.free)return 'Free';
  if(!row.price)return 'Paid';
  const f=n=>n===0?'0':n<0.01?'<0.01':n<10?n.toFixed(2).replace(/\.?0+$/,''):String(Math.round(n));
  return '$'+f(row.price.input)+' in · $'+f(row.price.output)+' out /M';
}
export function matches(row,query){
  const words=query.toLowerCase().split(/\s+/).filter(Boolean);
  if(!words.length)return true;
  const hay=(row.name+' '+row.id+' '+(row.free?'free':'paid')+' '+(row.provider==='venice'?'venice':row.provider==='local'?'local my server own':'openrouter')+(row.vision?' vision 👁':'')).toLowerCase();
  return words.every(w=>hay.includes(w));
}
export const groupNames={local:'My server',routerFree:'OpenRouter · Free',routerSonnet:'OpenRouter · Paid',veniceFree:'Venice · Free',venice:'Venice · Paid'};
export function groupOf(row){return row.provider==='venice'?(row.free?'veniceFree':'venice'):row.provider;}

// The list itself. A search box, then favourites, then each provider group. Only the list redraws
// while typing, so the keyboard stays up on a phone.
export function drawPicker(parent,{node,rows,current,favourites,onPick,state={},status=''}){
  const box=node(parent,'section','');box.className='models';
  const search=node(box,'input','');search.type='search';search.placeholder='Search models · try "free", "vision", "claude"';
  search.autocomplete='off';search.spellcheck=false;search.setAttribute('autocapitalize','none');search.setAttribute('aria-label','Search models');
  search.value=state.query||'';
  const report=node(box,'small',status);report.setAttribute('role','status');
  const list=node(box,'div','');list.className='model-list';
  const isCurrent=row=>current&&row.provider===current.provider&&row.id===current.id;
  function line(group,row){
    const item=node(group,'div','');item.className='model-row'+(isCurrent(row)?' now':'');
    const pick=node(item,'button','',()=>onPick(row));pick.className='pick';
    node(pick,'span',row.name+(row.vision?' 👁':'')+(isCurrent(row)?' · in use':''));
    node(pick,'small',priceLabel(row)+' · '+row.id);
    const fav=favourites.has(row);
    const star=node(item,'button',fav?'★':'☆',()=>{
      const on=favourites.toggle(row);
      star.textContent=on?'★':'☆';star.setAttribute('aria-pressed',String(on));
      draw();
    });
    star.className='star';star.setAttribute('aria-pressed',String(fav));
    star.setAttribute('aria-label',(fav?'Remove ':'Add ')+row.name+(fav?' from':' to')+' favourites');
  }
  function draw(){
    list.replaceChildren();
    const query=search.value.trim();state.query=search.value;
    const shown=rows.filter(r=>matches(r,query));
    const favs=shown.filter(r=>favourites.has(r));
    if(favs.length){
      const head=node(list,'strong','★ Favourites');head.className='model-group';
      for(const row of favs)line(list,row);
    }
    for(const group of ['local','routerFree','routerSonnet','veniceFree','venice']){
      const inGroup=shown.filter(r=>groupOf(r)===group);
      if(!inGroup.length)continue;
      const fold=node(list,'details','');fold.className='model-fold';
      fold.open=Boolean(query)||Boolean(state.open?.[group])||inGroup.some(isCurrent);
      fold.ontoggle=()=>{state.open={...state.open,[group]:fold.open};};
      node(fold,'summary',groupNames[group]+' · '+inGroup.length);
      for(const row of inGroup)line(fold,row);
    }
    if(!shown.length)node(list,'p',query?'No models match "'+query+'".':'No model lists loaded yet. Tap Refresh lists, or paste an exact ID in Settings.');
  }
  search.oninput=draw;
  draw();
  return {box,search,report,draw};
}
