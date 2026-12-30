// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus and Aurelian
// Model connections beside OpenRouter, straight from this browser: Venice, and your own server
// that speaks the OpenAI chat format (vLLM, Ollama, SGLang, Open WebUI, LM Studio, llama.cpp…).
// No relay and no server of ours. Every payload has already been through the exit scrub.
import {attachParts} from './house-media.js';
import {veniceRows,idRows} from './house-models.js';

const opts={cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'};
const venice='https://api.venice.ai/api/v1';

// The address of your own server, tidied. It has to be https, or http on this same computer
// (localhost), because a secure page can't call a plain http address anywhere else.
// When the House itself runs from your computer (npm run serve), plain http on your network works too.
export function serverBase(input,{pageProtocol=globalThis.location?.protocol||'https:'}={}){
  let text=String(input||'').trim();
  if(!text)throw Error('Type your server’s address first, for example http://localhost:8000/v1.');
  if(!/^https?:\/\//i.test(text))text='http://'+text;
  let url;
  try{url=new URL(text);}catch{throw Error('That doesn’t look like a web address. Try http://localhost:8000/v1.');}
  if(url.username||url.password)throw Error('Leave the user name and password out of the address. Put a key in the key box instead.');
  if(url.search||url.hash)throw Error('Leave out anything after ? or # in the address.');
  const local=['localhost','127.0.0.1','[::1]'].includes(url.hostname)||url.hostname.endsWith('.localhost');
  if(url.protocol==='http:'&&!local&&pageProtocol==='https:')
    throw Error('This page is https, so the browser won’t let it call a plain http address on another machine. Use an https address for your server (for example through Tailscale or a reverse proxy), or run the House on that computer with npm run serve.');
  const path=url.pathname.replace(/\/+$/,'').replace(/\/chat\/completions$/,'').replace(/\/models$/,'');
  return url.origin+path;
}

// Does this page's safety line (the Content-Security-Policy in index.html) let it reach that address?
// If not, the browser blocks the call before it leaves, and docs/BUILDERS.md says how to add it.
export function cspAllows(base,doc=globalThis.document){
  const meta=doc?.querySelector?.('meta[http-equiv="Content-Security-Policy"]');
  if(!meta)return true;
  const rule=(meta.getAttribute('content')||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('connect-src'));
  if(!rule)return false;
  const url=new URL(base);
  return rule.split(/\s+/).slice(1).some(src=>{
    if(src==="'self'")return url.origin===globalThis.location?.origin;
    if(src==='https:')return url.protocol==='https:';
    const m=/^(https?):\/\/([^/:]+)(?::(\*|\d+))?(\/.*)?$/.exec(src);
    if(!m)return false;
    const [,scheme,host,port,path]=m;
    if(scheme+':'!==url.protocol)return false;
    const hostOk=host.startsWith('*.')?url.hostname.endsWith(host.slice(1)):url.hostname===host.replace(/^\[|\]$/g,'')||url.hostname===host;
    const want=url.port||(url.protocol==='https:'?'443':'80');
    const portOk=port==='*'||(port||(scheme==='https'?'443':'80'))===want;
    const pathOk=!path||path.endsWith('/')?url.pathname.startsWith(path||'/'):url.pathname===path;
    return hostOk&&portOk&&pathOk;
  });
}

function reachError(where,base){
  return Error('The House couldn’t reach '+where+'. '+(base?'Check that the server is running, that the address ends in /v1, and that it allows this page (see “Letting the House reach your server” in docs/BUILDERS.md). ':'Check your connection. ')+'Nothing was resent.');
}
const statusText={400:'The server rejected the request. Check the model name and the context size.',401:'The server rejected the key.',402:'Check your credit balance.',403:'This key can’t use that model or server.',404:'The server has no such model or path. Check the address ends in /v1 and reload models.',413:'The request was too large for the server. Remove some context.',429:'Rate or usage limit reached. Try again later.'};

// Local models often think out loud first. The House keeps only the answer, and says it did.
export function stripThinking(text){
  const t=String(text??'');
  const out=t.replace(/^\s*<think>[\s\S]*?<\/think>\s*/i,'').replace(/^\s*<thinking>[\s\S]*?<\/thinking>\s*/i,'');
  return {text:out,thought:out!==t};
}

function chatBody({payload,files,allowPdf}){
  if(!allowPdf&&files.some(f=>f.kind==='pdf'))throw Error('PDFs go through the OpenRouter options only. Remove the PDF, or paste its text. Nothing sent.');
  const messages=[{role:'system',content:payload.system},...payload.messages];
  const {content}=attachParts(messages.at(-1).content,files.filter(f=>f.kind==='image'));
  messages[messages.length-1]={role:'user',content};
  return messages;
}
function reply(data,payload,{pricing=null}={}){
  const choice=data?.choices?.[0];
  const {text,thought}=stripThinking(choice?.message?.content??'');
  return {text,thought,limited:choice?.finish_reason==='length',model:data?.model||payload.model,pricing,
    input:data?.usage?.prompt_tokens,output:data?.usage?.completion_tokens};
}
async function post(url,headers,body,signal,where,base){
  let response,data;
  try{
    response=await fetch(url,{...opts,method:'POST',signal,headers:{...headers,'Content-Type':'application/json'},body});
  }catch(e){if(signal?.aborted)throw Error('Stopped waiting. Check '+where+' before retrying. Nothing was resent.');throw reachError(where,base);}
  try{data=await response.json();}catch{data=null;}
  if(!response.ok||data?.error){
    const said=typeof data?.error==='string'?data.error:typeof data?.error?.message==='string'?data.error.message:'';
    throw Error((statusText[response.status]||where+' could not complete the request.')+(said?' It said: '+said.slice(0,160):'')+' No automatic retry.');
  }
  return data;
}

// ---------- your own server ----------
export async function localModels({base,key='',signal}){
  let response;
  try{response=await fetch(base+'/models',{...opts,signal,headers:key?{Authorization:'Bearer '+key}:{}});}
  catch{throw reachError('your server',base);}
  if(!response.ok)throw Error(statusText[response.status]||'Your server could not list its models ('+response.status+').');
  const data=await response.json().catch(()=>null);
  const list=Array.isArray(data?.data)?data.data:Array.isArray(data?.models)?data.models:[];
  return idRows(list.map(m=>typeof m==='string'?m:m?.id||m?.name||m?.model).filter(Boolean),'local').map(r=>({...r,free:true,price:null}));
}
export async function localRequest({base,key='',payload,signal,files=[]}){
  const messages=chatBody({payload,files,allowPdf:false});
  const body=JSON.stringify({model:payload.model,max_tokens:payload.max_tokens,messages,stream:false});
  if(new TextEncoder().encode(body).length>8000000)throw Error('Over 8 MB. Reduce context. Nothing sent.');
  const data=await post(base+'/chat/completions',key?{Authorization:'Bearer '+key}:{},body,signal,'your server',base);
  return reply(data,payload,{pricing:{prompt:0,completion:0}});
}

// ---------- Venice ----------
export async function veniceModels({key='',signal}){
  let response;
  try{response=await fetch(venice+'/models?type=text',{...opts,signal,headers:key?{Authorization:'Bearer '+key}:{}});}
  catch{throw reachError('Venice');}
  if(!response.ok)throw Error(statusText[response.status]||'Venice could not list its models.');
  return veniceRows((await response.json()).data);
}
export async function veniceRequest({key,payload,signal,files=[],rows=[]}){
  if(!key)throw Error('Paste your Venice API key in Settings first. Nothing sent.');
  const messages=chatBody({payload,files,allowPdf:false});
  // Venice's own system prompt stays out, so the resident hears only their House, and its web search
  // stays off here: the House asks before any search, and it costs extra.
  const body=JSON.stringify({model:payload.model,max_tokens:payload.max_tokens,messages,
    venice_parameters:{include_venice_system_prompt:false,enable_web_search:'off'}});
  if(new TextEncoder().encode(body).length>4000000)throw Error('Over 4 MB. Reduce context. Nothing sent.');
  const data=await post(venice+'/chat/completions',{Authorization:'Bearer '+key},body,signal,'Venice');
  const row=rows.find(r=>r.id===payload.model);
  // Venice prices are US dollars per million tokens; the House counts per token.
  const pricing=row?.price?{prompt:row.price.input/1e6,completion:row.price.output/1e6}:null;
  return reply(data,payload,{pricing});
}
