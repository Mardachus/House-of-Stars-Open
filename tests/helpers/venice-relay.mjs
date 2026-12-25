// Test helper. The private House sent Venice through a relay of its own; this one calls Venice
// straight from the browser. These tests were written against the relay's answers, so this shim
// turns a direct Venice call into the relay's shape and back, and starts each House on Venice.
let inner=null;
const relay=async(url,opts={})=>{
  const u=String(url);
  if(u==='https://api.venice.ai/api/v1/chat/completions'){
    const body=JSON.parse(opts.body);
    const key=String(opts.headers?.Authorization||'').replace(/^Bearer /,'');
    const payload={model:body.model,max_tokens:body.max_tokens,system:body.messages[0].content,messages:body.messages.slice(1)};
    const res=await inner('/api/house-chat',{...opts,body:JSON.stringify({action:'send',provider:'venice',key,payload,venice_parameters:body.venice_parameters})});
    const data=await res.json().catch(()=>({}));
    if(!res.ok)return Response.json({error:{message:data.error||'failed'}},{status:res.status});
    return Response.json({model:data.model,choices:[{message:{content:data.text},finish_reason:data.limited?'length':'stop'}],usage:{prompt_tokens:data.input,completion_tokens:data.output}});
  }
  if(!inner)throw TypeError('fetch failed');
  return inner(url,opts);
};
Object.defineProperty(globalThis,'fetch',{configurable:true,get:()=>relay,set:fn=>{inner=fn;}});
export const lastVenice='{"provider":"venice"}';
const data=new Map([['house.my-room.last-model.v1',lastVenice]]);
globalThis.localStorage=globalThis.localStorage||{get length(){return data.size;},key:i=>[...data.keys()][i]??null,getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,String(v)),removeItem:k=>data.delete(k)};
