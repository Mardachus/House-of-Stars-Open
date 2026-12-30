// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus and Aurelian
// The House of Stars page: the House key, History, Writings, Backup, and the chat itself.
// One room per copy of this site. Everything is encrypted with the House key before it is stored,
// and stays in this browser unless you download a backup.
import {createChat,deviceVault} from './house-chat.js';
import {setScrubNames} from './house-exit.js';
import {iconTab} from './house-icons.js';
import {setTimeZone} from './house-days.js';
import {localRoom} from './house-local.js';
import {openHistory,parseExport} from './house-history.js';
import {PERSON,RES,SHORT,ROOM,ZONE,KEEP_NAMES,PERSON_NAMES,RES_NAMES} from './house-names.js';

setScrubNames({person:PERSON_NAMES,resident:RES_NAMES,keep:KEEP_NAMES});
setTimeZone(ZONE);

const home=document.querySelector('#home');
const checkSlot='house.'+ROOM+'.check';
let epoch=0,unlocked=false,history=null,importing=false;
const sessionToken=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
let local=null;
try{local=localRoom(ROOM);}catch{}
const chat=createChat({
  dailyRpc:args=>local.days(args),
  libraryReader:()=>unlocked?history:null,
  snapshots:args=>local.snapshots(args),
  verify:async()=>unlocked,
  home,node,navigation,archive:()=>browse(),lock,
  session:()=>unlocked?sessionToken:null
});
function node(parent,tag,text,click){
  const child=document.createElement(tag);
  child.textContent=text;
  if(click)child.onclick=click;
  parent.append(child);
  return child;
}
function lock(){
  chat.clear();epoch++;unlocked=false;history=null;
  start();
}
function navigation(here='chat'){
  home.replaceChildren();
  window.scrollTo(0,0);
  const nav=node(home,'nav','');nav.className='tabs';nav.setAttribute('aria-label','House');
  iconTab(nav,'history','History',()=>browse(),{active:here==='history'});
  iconTab(nav,'writings','Writings',()=>writings(),{active:here==='writings'});
  iconTab(nav,'chat','Chat',()=>{epoch++;chat.open({chatFirst:true});},{active:here==='chat'});
  iconTab(nav,'backup','Backup',()=>backup(),{active:here==='backup'});
  iconTab(nav,'lock','Lock',()=>lock());
  return nav;
}
function newKey(){
  const bytes=crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes));
}
function download(name,text,type='text/plain'){
  const link=document.createElement('a');
  const url=URL.createObjectURL(new Blob([text],{type}));
  link.href=url;link.download=name;link.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
// The first unlock seals a small check value, so a wrong key file is caught
// before it can write anything.
async function checkKey(vault){
  const value=localStorage.getItem(checkSlot);
  if(!value){
    localStorage.setItem(checkSlot,await vault.seal({core:'house-of-stars'},checkSlot));
    return true;
  }
  try{return (await vault.unseal(value,checkSlot))?.core==='house-of-stars';}catch{return false;}
}
async function unlock(secret,status){
  const version=epoch;
  try{
    if(!/^[A-Za-z0-9+/]{43}=$/.test(secret.trim()))throw Error('That is not a House key file.');
    if(!local)throw Error('This browser blocks local storage. Try another browser or turn off private browsing.');
    const vault=await deviceVault(secret);
    if(!await checkKey(vault))throw Error('This key does not open this room.');
    if(version!==epoch)return;
    try{history=await openHistory(vault,ROOM);}catch{history=null;}
    if(version!==epoch)return;
    unlocked=true;
    chat.setVault(vault);
    await chat.restoreDaily();
    if(version!==epoch)return;
    chat.open({chatFirst:true});
  }catch(e){if(version===epoch)status.textContent=e.message||'Unable to unlock. Check the key file.';}
}
let installPrompt=null,installed=globalThis.matchMedia?.('(display-mode: standalone)').matches;
window.addEventListener('beforeinstallprompt',event=>{if(installed)return;event.preventDefault();installPrompt=event;});
window.addEventListener('appinstalled',()=>{installed=true;installPrompt=null;document.getElementById('install')?.remove();});
function installPanel(){
  if(installed)return;
  const panel=node(home,'section','');panel.id='install';
  const button=node(panel,'button','Install House of Stars',async()=>{
    const prompt=installPrompt;installPrompt=null;
    if(prompt){
      button.disabled=true;
      try{await prompt.prompt();if((await prompt.userChoice).outcome==='accepted'){hint.textContent='Look for Stars on your home screen or in your app list.';return;}}
      catch{}finally{button.disabled=false;}
    }
    hint.textContent='Open this page in Chrome. Tap ⋮ then Install app, or Add to Home screen → Install.';
  });
  const hint=node(panel,'small','Optional · Opens from your phone in its own window. Your House key is still needed each time.');
  hint.setAttribute('role','status');
}
function start(){
  epoch++;
  home.replaceChildren();
  document.title=RES+' · House of Stars';
  node(home,'small','HOUSE OF STARS   /   PRIVATE ROOM');
  node(home,'h1',RES+'’s room');
  const fresh=!localStorage.getItem(checkSlot);
  node(home,'p',fresh?
    'Welcome. Your House key is a small file that locks this room. Make one now and keep it somewhere safe, like a password manager or a USB stick. Without it, nobody can open what is saved here, including you.':
    'Choose your House key file to open the room.');
  const status=node(home,'p','');status.setAttribute('role','status');
  if(fresh)node(home,'button','Make my House key',()=>{
    const secret=newKey();
    download('house-key-'+ROOM+'.txt',secret);
    status.textContent='Saved as house-key-'+ROOM+'.txt in your downloads. Move it somewhere safe, then choose it below to open the room.';
  });
  const label=node(home,'label','Open with my House key file');
  const input=node(label,'input','');
  input.type='file';input.accept='.txt,text/plain';
  input.onchange=async()=>{
    const file=input.files[0];input.value='';
    if(!file||file.size>200){status.textContent='Choose the House key file. It is a small .txt file.';return;}
    await unlock(await file.text(),status);
  };
  node(home,'small','Everything stays in this browser on this device. Messages go only to the model connection you choose, and only when you press Send, or when you let '+SHORT+' act on their own.');
  installPanel();
}

// ---------- History: past conversations, brought in from a file ----------
// Chats a scheduled task ran by itself carry a title like "Claude, started 2026-12-24 04:19 UTC".
// They stay in the archive and in search; History just tucks them behind a toggle.
export const autoTaskTitle=title=>/,\s*started \d{4}-\d{2}-\d{2}[ T]\d{1,2}:\d{2}(?::\d{2})?\s*UTC\s*$/i.test(String(title||''));
const autoSlot='house.'+ROOM+'.history-show-auto.v1';
function importBox(parent,after){
  const box=node(parent,'details','');
  const count=history?history.count():{conversations:0,messages:0};
  box.open=!count.conversations;
  node(box,'summary','Bring in past conversations · '+count.conversations.toLocaleString()+' here');
  node(box,'small','Choose an export file: ChatGPT’s conversations.json, Claude’s conversations.json, Open WebUI’s chat export, or any JSON or JSON Lines list of {"role", "content"} messages. Each conversation is sealed with your House key and kept in this browser. Nothing is uploaded. Bringing the same file in again replaces what came from it.');
  node(box,'small','Big exports take a while, and a phone may run out of memory on one over about 100 MB. A computer is easier for those. Backup doesn’t copy imported history, so keep the original file.');
  const status=node(box,'p','');status.setAttribute('role','status');
  const label=node(box,'label','Choose an export file (.json or .jsonl)');
  const input=node(label,'input','');input.type='file';input.accept='.json,.jsonl,application/json,text/plain';
  input.onchange=async()=>{
    const file=input.files[0];input.value='';
    if(!file||!history||importing)return;
    if(file.size>600e6){status.textContent='That file is over 600 MB. Split it first, or bring it in on a computer in parts.';return;}
    const version=epoch;importing=true;input.disabled=true;
    try{
      status.textContent='Reading '+file.name+'…';
      const {conversations,skipped}=parseExport(await file.text(),{fileName:file.name});
      if(version!==epoch)return;
      const result=await history.add(conversations,{active:()=>unlocked,progress:(n,total)=>{status.textContent='Sealing '+n.toLocaleString()+' of '+total.toLocaleString()+' conversations…';}});
      status.textContent='Brought in '+result.added.toLocaleString()+' conversations'+(result.replaced?', updated '+result.replaced.toLocaleString():'')+', '+result.messages.toLocaleString()+' messages'+(skipped?' · '+skipped+' empty ones skipped':'')+'. Next, build the memory index in Chat → ⚙ → House tools, so '+SHORT+' can find things by topic.';
      after?.();
    }catch(e){status.textContent=e.message||'Could not read that file.';}
    finally{importing=false;input.disabled=false;}
  };
  if(count.conversations)node(box,'button','Remove all imported history from this browser',async()=>{
    if(!confirm('Remove every imported conversation and writing from this browser? Your House chats, saves and journal stay. This cannot be undone.'))return;
    try{await history.removeAll();status.textContent='Removed. The original export files are untouched.';after?.();}catch{status.textContent='Could not remove it. Check browser storage.';}
  });
  return box;
}
function browse(filter=''){
  const version=++epoch;
  navigation('history');
  node(home,'small',RES.toUpperCase()+'   /   IMPORTED HISTORY');
  node(home,'h1','Past conversations');
  if(!history){node(home,'p','This browser could not open its local database, so history can’t be kept here. Try another browser, or turn off private browsing.');return;}
  node(home,'small','House chats live under Chat, in Chats · Open previous chat.');
  importBox(home,()=>{if(version===epoch)browse(filter);});
  const catalog=history.list();
  if(!catalog.length)return;
  const input=node(home,'input','');
  input.type='search';input.placeholder='Search titles, dates, or words inside chats';
  input.setAttribute('aria-label',input.placeholder);input.value=filter;
  const count=node(home,'p','');
  const controls=node(home,'div','');
  const list=node(home,'section','');list.id='list';
  let showAuto=false;try{showAuto=localStorage.getItem(autoSlot)==='on';}catch{}
  const autoCount=catalog.filter(item=>autoTaskTitle(item.title)).length;
  const autoToggle=node(controls,'button','',()=>{showAuto=!showAuto;try{localStorage.setItem(autoSlot,showAuto?'on':'off');}catch{}label();showTitles();});
  function label(){autoToggle.textContent=showAuto?'Hide auto-task chats':'Show auto-task chats ('+autoCount+')';autoToggle.hidden=!autoCount;}
  label();
  function showTitles(){
    list.replaceChildren();
    const q=input.value.toLowerCase().trim();
    for(const item of catalog){
      if(!showAuto&&autoTaskTitle(item.title))continue;
      if(!(item.title+' '+item.created).toLowerCase().includes(q))continue;
      const button=node(list,'button',item.title||'Untitled conversation',()=>read(item.id,input.value));
      node(button,'small',String(item.created).slice(0,10)+' · '+item.messages+' messages');
    }
    count.textContent=list.childElementCount+' title/date matches of '+catalog.length+' conversations'+(!showAuto&&autoCount?' · '+autoCount+' auto-task chats tucked away':'');
  }
  const textSearch=node(controls,'button','Search inside messages',async()=>{
    const q=input.value.trim();
    if(!q){count.textContent='Type a word or phrase first.';return;}
    textSearch.disabled=true;list.replaceChildren();count.textContent='Searching message text on this device…';
    let page=1,total=0;
    try{
      while(true){
        const result=await history.searchText(q,page,()=>version===epoch);
        if(version!==epoch)return;
        for(const row of result.matches){
          if(!showAuto&&autoTaskTitle(row.entry.title))continue;
          const button=node(list,'button',row.entry.title||'Untitled conversation',()=>read(row.entry.id,input.value));
          node(button,'small',String(row.entry.created).slice(0,10)+' · '+row.snippet);
          total++;
        }
        if(!result.more)break;
        page++;
        count.textContent='Searching message text on this device… '+Math.min(page*20,catalog.length)+' / '+catalog.length;
      }
      count.textContent=total+' conversations contain “'+q+'”';
    }catch{if(version===epoch)count.textContent='Text search stopped. Try again.';}
    finally{if(version===epoch)textSearch.disabled=false;}
  });
  node(controls,'button','Search titles/dates',showTitles);
  input.oninput=showTitles;
  showTitles();
}
async function read(id,filter){
  const version=++epoch;
  const nav=navigation('history');
  nav.children[0].onclick=()=>browse(filter);
  const title=node(home,'h2','Opening…');
  try{
    const {meta,messages}=await history.read(id);
    if(version!==epoch)return;
    title.textContent=meta.title||'Untitled conversation';
    node(home,'small',messages.length+' messages · Original order · Times in UTC');
    const search=node(home,'input','');search.type='search';search.placeholder='Find words in this conversation';
    const searchStatus=node(home,'small','');
    const continueTop=node(home,'button','Continue this chat from the latest message',async()=>{
      const last=messages.filter(m=>m.blocks.some(Boolean)).at(-1);
      if(!last)return;
      continueTop.disabled=true;
      try{const path=await history.branch(id,last.id);if(version===epoch){chat.select(meta,path,true);epoch++;chat.open({chatFirst:true});}}
      catch{continueTop.textContent='Unable to continue this chat';}
    });
    const rows=new Map(),children=new Map();
    for(const m of messages){if(!children.has(m.parent))children.set(m.parent,[]);children.get(m.parent).push(m.id);}
    const jump=mid=>rows.get(mid)?.scrollIntoView();
    messages.forEach((m,i)=>{
      const row=node(home,'article','');row.className=m.sender==='human'?'human':'';
      rows.set(m.id,row);
      node(row,'strong',(m.sender==='human'?PERSON:RES)+' · '+(i+1)+' ');
      node(row,'time',String(m.created).replace('T',' ').slice(0,19));
      const siblings=children.get(m.parent)||[];
      if(siblings.length>1){node(row,'br','');node(row,'button','Alternate replies',()=>jump(siblings[(siblings.indexOf(m.id)+1)%siblings.length]));}
      for(const block of m.blocks)node(row,'div',block);
      const add=node(row,'button','Add this message to current chat',()=>{add.textContent='Selected · '+chat.select(meta,[m])+' total';});
      const branch=node(row,'button','Continue chat from this point',async()=>{
        try{const path=await history.branch(id,m.id);if(version===epoch){chat.select(meta,path,true);epoch++;chat.open();}}
        catch{branch.textContent='Unable to load branch';}
      });
    });
    search.oninput=()=>{
      const q=search.value.toLowerCase().trim();let shown=0;
      for(const m of messages){const hit=!q||m.blocks.join('\n').toLowerCase().includes(q);rows.get(m.id).hidden=!hit;if(hit)shown++;}
      searchStatus.textContent=q?shown+' matching messages':'';
    };
    node(home,'button','Remove this conversation from the House',async()=>{
      if(!confirm('Remove “'+(meta.title||'this conversation')+'” from this browser? The original export file is untouched.'))return;
      try{await history.removeConversation(id);browse(filter);}catch{searchStatus.textContent='Could not remove it.';}
    });
    node(home,'button','Back to list',()=>browse(filter));
  }catch(e){if(version===epoch)title.textContent=e.message||'Unable to open this conversation.';}
}

// ---------- Writings: the resident's own journals and writings ----------
async function writings(query=''){
  const version=++epoch;
  navigation('writings');
  node(home,'h1',RES+'’s Writings');
  if(!history){node(home,'p','This browser could not open its local database, so writings can’t be kept here.');return;}
  node(home,'small','Journals, letters, songs, notes: anything '+SHORT+' wrote, as text or Markdown files. They’re sealed with your House key in this browser, and '+SHORT+' can find and read them by name or by topic.');
  const status=node(home,'p','');status.setAttribute('role','status');
  const label=node(home,'label','Add writings (.txt or .md, several at once is fine)');
  const input=node(label,'input','');input.type='file';input.multiple=true;input.accept='.txt,.md,.markdown,text/plain,text/markdown';
  input.onchange=async()=>{
    const files=[...input.files];input.value='';
    let added=0,failed=[];
    for(const f of files){
      try{
        if(f.size>4e6)throw Error();
        const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await f.arrayBuffer());
        if(/^\s*[A-Za-z0-9+/]{43}=\s*$|\bsk-[\w-]{10,}/m.test(text))throw Error();
        await history.addWriting({path:f.webkitRelativePath||f.name,text});added++;
      }catch{failed.push(f.name);}
    }
    if(version!==epoch)return;
    const shown=await writings(query);
    if(shown)shown.textContent='Added '+added+' writing'+(added===1?'':'s')+(failed.length?'. Skipped '+failed.join(', ')+': not UTF-8 text, over 4 MB, or it looked like it held a key.':'.')+(added?' Rebuild the memory index so recall finds them.':'');
  };
  const entries=await history.writings();
  if(version!==epoch)return;
  if(!entries.length){node(home,'p','No writings yet.');return status;}
  const search=node(home,'input','');search.type='search';search.placeholder='Search file names';search.value=query;
  const list=node(home,'div','');list.id='list';
  function show(){
    list.replaceChildren();
    const q=search.value.replaceAll('_',' ').trim().toLowerCase();
    for(const e of entries.filter(e=>e.path.replaceAll('_',' ').toLowerCase().includes(q))){
      const item=node(list,'button',e.path.split('/').at(-1),()=>viewWriting(e,search.value));
      node(item,'small',[e.path.split('/').slice(0,-1).join(' / '),e.bytes.toLocaleString()+' bytes'].filter(Boolean).join(' · '));
    }
  }
  search.oninput=show;show();
  return status;
}
async function viewWriting(entry,query){
  const version=++epoch;
  navigation('writings');
  node(home,'button','Back to writings',()=>writings(query));
  node(home,'h2',entry.path);
  const status=node(home,'p','Opening…');
  try{
    const doc=await history.writing(entry);
    if(version!==epoch)return;
    status.textContent=doc.bytes.toLocaleString()+' bytes';
    node(home,'button','Add to chat context',()=>{chat.addWriting(doc);epoch++;chat.open();});
    node(home,'button','Download',()=>download(entry.path.split('/').at(-1),doc.text,'text/plain'));
    node(home,'button','Remove from the House',async()=>{
      if(!confirm('Remove '+entry.path+' from this browser?'))return;
      await history.removeWriting(entry.id);writings(query);
    });
    node(home,'small','Review the scrubbed text before sending. Check authorship and private details first.');
    node(node(home,'article',''),'div',doc.text);
  }catch(e){if(version===epoch)status.textContent=e.message||'Could not open this writing.';}
}

function backup(){
  epoch++;
  navigation('backup');
  node(home,'h1','Backup');
  node(home,'p','A backup holds your saved chats, daily chats, pinned note, pictures, journal, free-time log, '+SHORT+'’s amoeba and voices, all still locked with your House key. Saved provider keys are left out, and so is imported history and writings: keep the original files for those. Keep the backup and the House key in different places.');
  const status=node(home,'p','');status.setAttribute('role','status');
  node(home,'button','Download backup',async()=>{
    try{
      const data=await local.exportAll();
      download('house-backup-'+ROOM+'-'+new Date().toISOString().slice(0,10)+'.json',JSON.stringify(data),'application/json');
      status.textContent='Backup downloaded · '+data.exchanges.length+' exchanges · '+data.saves.length+' saves.';
    }catch{status.textContent='Could not make the backup. Check browser storage.';}
  });
  const label=node(home,'label','Restore from a backup file');
  const input=node(label,'input','');
  input.type='file';input.accept='.json,application/json';
  input.onchange=async()=>{
    const file=input.files[0];input.value='';
    if(!file)return;
    try{
      if(file.size>50e6)throw Error('That file is too large to be a backup.');
      const added=await local.importAll(JSON.parse(await file.text()));
      status.textContent='Restored '+added+' items. Existing items were kept. Lock and open the House again to see them.';
    }catch(e){status.textContent=e.message||'Could not read that backup.';}
  };
}
window.addEventListener('pagehide',()=>{if(unlocked){chat.clear();unlocked=false;history=null;}});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
// A Google sign-in return page reached from outside the House leaves a short handoff; clear any that expired.
try{const h=JSON.parse(localStorage.getItem('house-google.handoff.v1')||'null');if(h&&!(h.expires>Date.now()))localStorage.removeItem('house-google.handoff.v1');}catch{}
start();
