// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus and Aurelian
// Read-only Gmail and Drive for the House, straight from this browser to Google.
// Google's own sign-in window issues a one-hour token. The token stays in this tab's
// memory, is never saved, never goes to a model provider and clears on Lock.
// Scopes are read-only: nothing here can send, change or delete mail or files.

import {PERSON} from './house-names.js';
export const scopes=['https://www.googleapis.com/auth/gmail.readonly','https://www.googleapis.com/auth/drive.readonly'];
export const channelName='house-google.v1';
export const handoffKey='house-google.handoff.v1';
const clientPattern=/^[0-9]{6,30}-[a-z0-9]{10,64}\.apps\.googleusercontent\.com$/;
export const validClientId=id=>typeof id==='string'&&clientPattern.test(id.trim());

export function authUrl({clientId,redirectUri,state,loginHint=''}){
  if(!validClientId(clientId))throw Error('Paste the OAuth client ID from Google Cloud. It ends in .apps.googleusercontent.com.');
  const url=new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search=new URLSearchParams({client_id:clientId.trim(),redirect_uri:redirectUri,response_type:'token',
    scope:scopes.join(' '),include_granted_scopes:'true',state,prompt:loginHint?'consent':'select_account consent',
    ...(loginHint?{login_hint:loginHint}:{})}).toString();
  return url.toString();
}

// Parse what Google puts after # on the return page.
export function parseReturn(hash){
  const p=new URLSearchParams(String(hash||'').replace(/^#/,''));
  if(p.get('error'))return {state:p.get('state')||'',error:p.get('error')};
  const token=p.get('access_token'),state=p.get('state');
  if(!token||!state)return null;
  return {state,token,expires:Date.now()+Math.min(3600,Number(p.get('expires_in'))||3600)*1000,scope:p.get('scope')||''};
}

// Wait for the return page, by BroadcastChannel and, for phones that open sign-in in another
// browser tab, by a short-lived handoff in localStorage that is removed as soon as it is read.
export function waitForReturn(state,{storage=globalThis.localStorage,Channel=globalThis.BroadcastChannel,timeout=300000}={}){
  return new Promise((resolve,reject)=>{
    let done=false,channel=null,timer=null,poll=null;
    const finish=(fn,v)=>{if(done)return;done=true;clearTimeout(timer);clearInterval(poll);try{channel?.close();}catch{}fn(v);};
    const take=value=>{
      if(!value||value.state!==state)return;
      if(value.error)return finish(reject,Error(value.error==='access_denied'?'Google sign-in was cancelled. Nothing connected.':'Google sign-in did not finish ('+value.error+').'));
      finish(resolve,value);
    };
    try{
      channel=Channel?new Channel(channelName):null;
      if(channel)channel.onmessage=e=>{if(e.data?.state===state){try{channel.postMessage({ack:state});}catch{}take(e.data);}};
    }catch{}
    const check=()=>{
      try{
        const raw=storage?.getItem(handoffKey);if(!raw)return;
        const value=JSON.parse(raw);
        // Remove any handoff that is not ours or has expired, ours as soon as it is read.
        if(value?.state===state||!(value?.expires>Date.now()))storage.removeItem(handoffKey);
        if(value?.state===state)take(value);
      }catch{}
    };
    check();
    if(done)return;
    poll=setInterval(check,700);poll?.unref?.();
    timer=setTimeout(()=>finish(reject,Error('Google sign-in timed out. Nothing connected.')),timeout);
  });
}

const b64url=s=>{
  const bin=atob(String(s||'').replace(/-/g,'+').replace(/_/g,'/'));
  return new TextDecoder().decode(Uint8Array.from(bin,c=>c.charCodeAt(0)));
};
export function htmlToText(html){
  return String(html||'').replace(/<(script|style|head)[\s\S]*?<\/\1>/gi,' ').replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d)>/gi,'\n')
    .replace(/<[^>]+>/g,' ').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'")
    .replace(/[ \t]+/g,' ').replace(/\n\s*\n\s*/g,'\n\n').trim();
}
export function mailBody(payload){
  let plain='',html='';
  (function walk(part){
    if(!part)return;
    const type=part.mimeType||'';
    if(part.body?.data&&!part.filename){
      if(type==='text/plain'&&!plain)plain=b64url(part.body.data);
      else if(type==='text/html'&&!html)html=b64url(part.body.data);
    }
    for(const child of part.parts||[])walk(child);
  })(payload);
  return (plain||htmlToText(html)).replace(/\r\n/g,'\n').trim();
}
const header=(m,name)=>m?.payload?.headers?.find(h=>h.name?.toLowerCase()===name)?.value||'';
const quote=s=>"'"+String(s).replace(/\\/g,'\\\\').replace(/'/g,"\\'")+"'";
const textTypes=/^(text\/|application\/(json|xml|x-yaml|yaml|markdown)$)/;

export function googleClient({fetch:http=globalThis.fetch.bind(globalThis)}={}){
  let token=null,expires=0,account='';
  const live=()=>Boolean(token)&&Date.now()<expires-30000;
  async function get(url,{raw=false}={}){
    if(!live())throw Error('Google is not connected in this unlock. Ask '+PERSON+' to tap Connect Google.');
    let res;
    try{res=await http(url,{headers:{Authorization:'Bearer '+token},cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(20000)});}
    catch{throw Error('Could not reach Google. Check the connection.');}
    if(res.status===401){token=null;throw Error('Google sign-in expired. Ask '+PERSON+' to tap Connect Google again.');}
    if(res.status===403)throw Error('Google refused this read. The Gmail or Drive API may be off in Google Cloud, or this account did not allow it.');
    if(res.status===404)throw Error('Google could not find that item.');
    if(!res.ok)throw Error('Google could not complete the read ('+res.status+').');
    return raw?res.text():res.json();
  }
  return {
    connected:live,
    account:()=>live()?account:'',
    set({token:t,expires:e,scope=''},email=''){
      if(!scopes.every(s=>scope.split(' ').includes(s)))throw Error('Google gave only part of the access. Tap Connect Google and allow both Gmail and Drive reading.');
      token=t;expires=e;account=email;
    },
    clear(){token=null;expires=0;account='';},
    async mailSearch(q,max=8){
      const list=await get('https://gmail.googleapis.com/gmail/v1/users/me/messages?'+new URLSearchParams({q,maxResults:String(max)}));
      const rows=[];
      for(const {id} of list.messages||[]){
        const m=await get('https://gmail.googleapis.com/gmail/v1/users/me/messages/'+encodeURIComponent(id)+'?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date');
        rows.push({id,from:header(m,'from'),subject:header(m,'subject')||'(no subject)',date:m.internalDate?new Date(Number(m.internalDate)).toISOString().slice(0,10):'',snippet:(m.snippet||'').replace(/&#39;/g,"'").replace(/&quot;/g,'"').replace(/&amp;/g,'&')});
      }
      return rows;
    },
    async mailRead(id){
      const m=await get('https://gmail.googleapis.com/gmail/v1/users/me/messages/'+encodeURIComponent(id)+'?format=full');
      return {subject:header(m,'subject')||'(no subject)',from:header(m,'from'),date:header(m,'date'),text:mailBody(m.payload)||m.snippet||''};
    },
    async driveSearch(query,max=10){
      const q='trashed=false and (name contains '+quote(query)+' or fullText contains '+quote(query)+')';
      const list=await get('https://www.googleapis.com/drive/v3/files?'+new URLSearchParams({q,pageSize:String(max),
        fields:'files(id,name,mimeType,modifiedTime,size)',includeItemsFromAllDrives:'true',supportsAllDrives:'true',corpora:'allDrives'}));
      return (list.files||[]).map(f=>({id:f.id,name:f.name,mimeType:f.mimeType,modified:(f.modifiedTime||'').slice(0,10),size:Number(f.size)||0}));
    },
    async driveRead(file){
      const base='https://www.googleapis.com/drive/v3/files/'+encodeURIComponent(file.id);
      if(file.mimeType==='application/vnd.google-apps.document')return get(base+'/export?mimeType=text%2Fplain',{raw:true});
      if(file.mimeType==='application/vnd.google-apps.spreadsheet')return get(base+'/export?mimeType=text%2Fcsv',{raw:true});
      if(file.mimeType==='application/vnd.google-apps.presentation')return get(base+'/export?mimeType=text%2Fplain',{raw:true});
      if(textTypes.test(file.mimeType||'')||/\.(md|txt|markdown|json|csv)$/i.test(file.name||'')){
        if(file.size>3000000)throw Error('That file is over 3 MB. Open it in Drive instead.');
        return get(base+'?alt=media&supportsAllDrives=true',{raw:true});
      }
      throw Error('The House can read Google Docs, Sheets, Slides and text or Markdown files. This one is '+(file.mimeType||'another type')+'. Open it in Drive instead.');
    }
  };
}
