// Each resident supplies their own vault, storage namespace and owner-scoped RPC.
export let houseTimeZone=undefined;
export function setTimeZone(zone){houseTimeZone=zone||undefined;}
export function dayKey(date=new Date()){
  return new Intl.DateTimeFormat('sv-SE',{timeZone:houseTimeZone,year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
}
export function recentPairs(turns,limit=4800){
  let start=turns.length;
  for(let n=0;start>=2&&n<3;n++){
    const a=turns[start-2],b=turns[start-1];
    if(a.role!=='user'||b.role!=='assistant')break;
    limit-=a.content.length+b.content.length;
    if(limit<0)break;
    start-=2;
  }
  return turns.slice(start);
}
export function dailyStore(room,vault,rpc,storage=localStorage){
  const root='house.days.v1.'+room+'.',queue=root+'pending.';
  const aad=(d,id)=>root+d+'.'+id;
  const unpack=async row=>{
    const data=await vault.unseal(row.sealed,aad(row.day_key,row.exchange_id));
    if(data?.turns?.length!==2||data.turns[0].role!=='user'||data.turns[1].role!=='assistant')throw Error('Invalid exchange');
    if(row.window_id&&row.window_id!==data.windowId)throw Error('Window mismatch');
    return {turns:data.turns.map(turn=>({...turn,day:row.day_key})),base:data.base||[],carry:data.carry||[]};
  };
  const slot=root+'draft';
  let revision=0;
  async function readDraft(){
    const value=storage.getItem(slot);
    return value?await vault.unseal(value,slot):null;
  }
  async function upload(job,active){
    if(!active())throw Error('Locked');
    const saved=await rpc({op:'append',...job});
    if(saved!==true)throw Error('Save unconfirmed');
    try{storage.removeItem(queue+job.xid);}catch{}
  }
  return {
    readDraft,
    async googleAccount(){
      const key=root+'google';
      return (await vault.unseal(storage.getItem(key),key))?.core||'';
    },
    async rememberGoogle(core,active){
      if(core&&!/^[a-z0-9._+-]{1,64}@[a-z0-9.-]{1,190}[.][a-z]{2,24}$/i.test(core))throw Error('Email only');
      const key=root+'google',packet=core?await vault.seal({core},key):null;
      if(!active())return;
      if(packet)storage.setItem(key,packet);else storage.removeItem(key);
    },
    async writeDraft(windowId,core){
      const version=++revision;
      if(!core){
        storage.removeItem(slot);
        return;
      }
      const packet=await vault.seal({windowId,core},slot);
      if(version!==revision)return;
      if(packet.length>32768)throw Error('Draft too large');
      storage.setItem(slot,packet);
    },
    async note(){
      return (await vault.unseal(storage.getItem(root+'note'),root+'note'))?.core||'';
    },
    async pin(core,active){
      if(core.length>1200)throw Error('Too long');
      const packet=core?await vault.seal({core},root+'note'):null;
      if(!active())return;
      if(packet)storage.setItem(root+'note',packet);else storage.removeItem(root+'note');
    },
    enabled:()=>storage.getItem(root+'enabled')!=='off',
    selected:()=>storage.getItem(root+'selected'),
    select:id=>storage.setItem(root+'selected',id),
    windows:(page=1)=>rpc({op:'windows',page}),
    async window(win,prior=null){
      const rows=await rpc({op:'window',win,prior});
      const page=rows.slice(0,12).reverse();
      if(page.some(r=>r.window_id&&r.window_id!==win))throw Error('Wrong window');
      const packets=await Promise.all(page.map(unpack));
      return {turns:packets.flatMap(p=>[...p.base,...p.turns]),carry:packets[0]?.carry||[],prior:rows.length>12?page[0].seq:null};
    },
    setEnabled(on){if(on)storage.setItem(root+'enabled','1');else storage.setItem(root+'enabled','off');},
    async append(turns,d,active,win,base,carry){
      if(!active())return;
      const xid=crypto.randomUUID();
      const packet=await vault.seal({turns,windowId:win,base,carry},aad(d,xid));
      const job={d,xid,packet,win};
      // Finish staging an already received exchange even if the room locked during encryption.
      let cached=false;
      try{
        const value=JSON.stringify(job);
        let size=value.length;
        for(let i=0;i<storage.length;i++){
          const key=storage.key(i);
          if(key?.startsWith(queue))size+=storage.getItem(key)?.length||0;
        }
        if(size<=1048576){storage.setItem(queue+xid,value);cached=true;}
      }catch{}
      try{await upload(job,active);return 'saved';}
      catch{return cached?'queued':'failed';}
    },
    async retry(active){
      const jobs=[];
      for(let i=0;i<storage.length;i++){
        const key=storage.key(i);
        if(key?.startsWith(queue))jobs.push(JSON.parse(storage.getItem(key)));
      }
      for(const job of jobs){
        if(!active())throw Error('Locked');
        await unpack({window_id:job.win,day_key:job.d,exchange_id:job.xid,sealed:job.packet});
        await upload(job,active);
      }
    },
    async latest(){return (await Promise.all((await rpc({op:'latest'})).map(unpack))).flatMap(p=>p.turns);},
    days:page=>rpc({op:'days',page}),
    async read(d,page){
      const rows=await rpc({op:'read',d,page});
      return {turns:(await Promise.all(rows.slice(0,4).map(unpack))).flatMap(p=>p.turns),more:rows.length>4};
    }
  };
}
