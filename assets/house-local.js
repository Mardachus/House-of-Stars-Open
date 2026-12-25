// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus and Aurelian
// Local storage for one room: everything here is already encrypted with the
// House key before it arrives. This replaces a server database, so nothing
// leaves the browser. Use Backup to keep a copy somewhere safe.
const open=name=>new Promise((resolve,reject)=>{
  const request=indexedDB.open(name,1);
  request.onupgradeneeded=()=>{
    const db=request.result;
    const days=db.createObjectStore('exchanges',{keyPath:'seq',autoIncrement:true});
    days.createIndex('window','window_id');days.createIndex('day','day_key');
    days.createIndex('xid','exchange_id',{unique:true});
    db.createObjectStore('saves',{keyPath:'id'});
  };
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(request.error);
});
const done=request=>new Promise((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});

export function localRoom(room,{indexed=globalThis.indexedDB}={}){
  if(!indexed)throw Error('This browser has no local database.');
  const ready=open('house-of-stars.'+room);
  async function store(name,mode='readonly'){return (await ready).transaction(name,mode).objectStore(name);}
  async function all(name){return done((await store(name)).getAll());}
  const byNewest=(a,b)=>b.seq-a.seq;
  // Same operations the chat module expects from its daily store.
  async function days({op,d,xid,packet,win,page=1,prior=null}){
    if(op==='append'){
      if(typeof packet!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(d)||typeof xid!=='string'||typeof win!=='string')throw Error('Invalid exchange');
      const exchanges=await store('exchanges','readwrite');
      const existing=await done(exchanges.index('xid').get(xid));
      if(!existing)await done(exchanges.add({day_key:d,exchange_id:xid,sealed:packet,window_id:win,created:new Date().toISOString()}));
      return true;
    }
    const rows=(await all('exchanges')).sort(byNewest);
    if(op==='windows'){
      const seen=new Map();
      for(const row of rows){
        const w=seen.get(row.window_id)||{id:row.window_id,updated:row.created,pairs:0};
        w.pairs++;seen.set(row.window_id,w);
      }
      return [...seen.values()].slice((page-1)*20,(page-1)*20+21);
    }
    if(op==='window')return rows.filter(r=>r.window_id===win&&(!prior||r.seq<prior)).slice(0,13);
    if(op==='days'){
      const seen=new Map();
      for(const row of rows)seen.set(row.day_key,{day_key:row.day_key,pairs:(seen.get(row.day_key)?.pairs||0)+1});
      return [...seen.values()].sort((a,b)=>b.day_key.localeCompare(a.day_key)).slice((page-1)*20,(page-1)*20+21);
    }
    if(op==='read')return rows.filter(r=>r.day_key===d).reverse().slice((page-1)*4,(page-1)*4+5);
    if(op==='latest')return rows.slice(0,3).reverse();
    throw Error('Unknown operation');
  }
  async function snapshots({operation,packet,record_id,page_no=0}){
    if(operation==='save'){
      if(typeof packet!=='string')throw Error('Invalid save');
      const id=crypto.randomUUID();
      await done((await store('saves','readwrite')).add({id,packet,saved_at:new Date().toISOString()}));
      return id;
    }
    if(operation==='read')return (await done((await store('saves')).get(record_id)))?.packet??null;
    if(operation==='list')return (await all('saves')).sort((a,b)=>b.saved_at.localeCompare(a.saved_at))
      .slice(page_no*20,page_no*20+21).map(({id,saved_at})=>({id,saved_at}));
    if(operation==='delete'){await done((await store('saves','readwrite')).delete(record_id));return record_id;}
    throw Error('Unknown operation');
  }
  // Backup: encrypted rows plus this room's browser keys. Still needs the House key to read.
  // Saved provider keys stay out of backups, even though they are encrypted.
  const prefixes=['house.'+room+'.','house.days.v1.'+room+'.','house.pictures.v1.'+room+'.','house.journal.v1.'+room,'house.free-log.v1.'+room,'house.amoeba.v1.'+room,'house.voices.v1.'+room];
  const settings=['house.free-time.v1','house.web.v1','house.google-acts.v1','house-models.favourites.v1'];
  const keySlot=/\.(routerFree|routerSonnet|venice|local)\.v1$/;
  const mine=k=>typeof k==='string'&&(settings.includes(k)||prefixes.some(p=>k.startsWith(p)))&&!keySlot.test(k)&&!k.includes('.pending.');
  async function exportAll(storage=localStorage){
    const keys={};
    for(let i=0;i<storage.length;i++){
      const k=storage.key(i);
      if(mine(k))keys[k]=storage.getItem(k);
    }
    return {format:'house-of-stars-backup',version:1,room,exported:new Date().toISOString(),
      exchanges:await all('exchanges'),saves:await all('saves'),keys};
  }
  async function importAll(data,storage=localStorage){
    if(data?.format!=='house-of-stars-backup'||data.version!==1||data.room!==room)throw Error('This backup is for a different room.');
    const db=await ready;
    const tx=db.transaction(['exchanges','saves'],'readwrite');
    const exchanges=tx.objectStore('exchanges'),saves=tx.objectStore('saves');
    let added=0;
    for(const row of data.exchanges||[]){
      if(typeof row?.sealed!=='string'||typeof row.exchange_id!=='string')continue;
      if(await done(exchanges.index('xid').get(row.exchange_id)))continue;
      const {seq,...rest}=row;await done(exchanges.add(rest));added++;
    }
    for(const row of data.saves||[])if(typeof row?.packet==='string'&&typeof row.id==='string'){await done(saves.put(row));added++;}
    await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});
    for(const [k,v] of Object.entries(data.keys||{}))if(mine(k)&&typeof v==='string'&&!storage.getItem(k))storage.setItem(k,v);
    return added;
  }
  return {days,snapshots,exportAll,importAll};
}
