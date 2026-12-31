// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus and Aurelian
// Gmail and Drive for the House, straight from this browser to Google.
// Google's own sign-in window issues a one-hour token. The token stays in this tab's
// memory, is never saved, never goes to a model provider and clears on Lock.
// Reading is always on once connected. Writing is asked for only when you tick it:
// Gmail drafts and sends (gmail.compose) and Drive files the House makes (drive.file).
// Nothing here deletes or trashes anything, and drive.file can't touch files the House didn't make.

import {PERSON} from './house-names.js';
// A Drive folder's ID, from its link (…/folders/ID) or the ID itself.
export function folderId(v){const t=String(v||'').trim(),m=t.match(/\/folders\/([\w-]{10,120})/);const id=m?m[1]:t;return /^[\w-]{10,120}$/.test(id)?id:'';}
export const scopes=['https://www.googleapis.com/auth/gmail.readonly','https://www.googleapis.com/auth/drive.readonly'];
export const writeScopes={mail:'https://www.googleapis.com/auth/gmail.compose',drive:'https://www.googleapis.com/auth/drive.file'};
// Calendar is its own optional grant, read only: they can see events, never add, change or answer one.
export const calendarScopes=['https://www.googleapis.com/auth/calendar.readonly'];
export const channelName='house-google.v1';
export const handoffKey='house-google.handoff.v1';
const clientPattern=/^[0-9]{6,30}-[a-z0-9]{10,64}\.apps\.googleusercontent\.com$/;
export const validClientId=id=>typeof id==='string'&&clientPattern.test(id.trim());

export function authUrl({clientId,redirectUri,state,loginHint='',write=false,calendar=false}){
  if(!validClientId(clientId))throw Error('Paste the OAuth client ID from Google Cloud. It ends in .apps.googleusercontent.com.');
  const url=new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search=new URLSearchParams({client_id:clientId.trim(),redirect_uri:redirectUri,response_type:'token',
    scope:[...scopes,...(write?Object.values(writeScopes):[]),...(calendar?calendarScopes:[])].join(' '),include_granted_scopes:'true',state,prompt:loginHint?'consent':'select_account consent',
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

// One plain-text email in the shape Gmail takes. Header values can't carry new lines,
// so nothing in a subject or address can add a header of its own.
const oneLine=v=>String(v??'').replace(/[\r\n]+/g,' ').trim();
const word=v=>/^[\x20-\x7e]*$/.test(v)?v:'=?UTF-8?B?'+btoa(String.fromCharCode(...new TextEncoder().encode(v)))+'?=';
export function mime({to=[],cc=[],subject='',body='',inReplyTo='',references=''}){
  const list=v=>(Array.isArray(v)?v:[v]).map(oneLine).filter(Boolean).join(', ');
  if(!list(to))throw Error('An email needs at least one address to go to.');
  const lines=['To: '+list(to)];
  if(list(cc))lines.push('Cc: '+list(cc));
  lines.push('Subject: '+word(oneLine(subject)),'MIME-Version: 1.0','Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64');
  if(oneLine(inReplyTo)){lines.push('In-Reply-To: '+oneLine(inReplyTo),'References: '+[oneLine(references),oneLine(inReplyTo)].filter(Boolean).join(' '));}
  const bytes=new TextEncoder().encode(String(body).replace(/\r?\n/g,'\r\n'));
  let bin='';for(const b of bytes)bin+=String.fromCharCode(b);
  const encoded=btoa(bin).replace(/.{1,76}/g,'$&\r\n');
  const raw=lines.join('\r\n')+'\r\n\r\n'+encoded;
  let all='';for(const b of new TextEncoder().encode(raw))all+=String.fromCharCode(b);
  return btoa(all).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}

export function googleClient({fetch:http=globalThis.fetch.bind(globalThis)}={}){
  let token=null,expires=0,account='',can={mail:false,drive:false,calendar:false};
  const live=()=>Boolean(token)&&Date.now()<expires-30000;
  async function call(url,{raw=false,method='GET',body,type,write=false}={}){
    if(!live())throw Error('Google is not connected in this unlock. Ask '+PERSON+' to tap Connect Google.');
    const what=write?'change':'read';
    let res;
    const headers={Authorization:'Bearer '+token};if(type)headers['Content-Type']=type;
    try{res=await http(url,{method,headers,body,cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(write?45000:20000)});}
    catch{throw Error('Could not reach Google. Check the connection.'+(write?' It may still have gone through, so check Google before trying again.':''));}
    if(res.status===401){token=null;throw Error('Google sign-in expired. Ask '+PERSON+' to tap Connect Google again.');}
    if(res.status===403)throw Error(write?'Google refused this change. Writing may not be allowed for this sign-in, or the House can only edit Drive files it made.':'Google refused this read. The Gmail or Drive API may be off in Google Cloud, or this account did not allow it.');
    if(res.status===404)throw Error(write?'Google could not find that item. The House can only edit Drive files it made.':'Google could not find that item.');
    if(!res.ok)throw Error('Google could not complete the '+what+' ('+res.status+').');
    return raw==='blob'?res.blob():raw?res.text():res.json();
  }
  const get=(url,opt={})=>call(url,opt);
  const send=(url,body,type='application/json',method='POST')=>call(url,{method,body,type,write:true});
  const needMail=()=>{if(!can.mail)throw Error('Gmail writing is not allowed in this sign-in. '+PERSON+' can tick Allow writing and connect Google again.');};
  const needDrive=()=>{if(!can.drive)throw Error('Drive writing is not allowed in this sign-in. '+PERSON+' can tick Allow writing and connect Google again.');};
  return {
    connected:live,
    account:()=>live()?account:'',
    canWrite:()=>live()?{mail:can.mail,drive:can.drive}:{mail:false,drive:false},
    canCalendar:()=>live()&&can.calendar===true,
    // Your events in a window of time, from the calendars you show in Google Calendar. Read only.
    async calendarEvents({from,to,q='',max=25}){
      if(!can.calendar)throw Error('Google was connected without the calendar. '+PERSON+' can tick Calendar and tap Connect Google again.');
      const cals=await get('https://www.googleapis.com/calendar/v3/users/me/calendarList?'+new URLSearchParams({minAccessRole:'reader',maxResults:'20'}));
      const shown=(cals.items||[]).filter(c=>c.selected!==false&&!c.hidden).slice(0,8);
      const rows=[];
      for(const c of shown){
        const list=await get('https://www.googleapis.com/calendar/v3/calendars/'+encodeURIComponent(c.id)+'/events?'+new URLSearchParams({timeMin:new Date(from).toISOString(),timeMax:new Date(to).toISOString(),singleEvents:'true',orderBy:'startTime',maxResults:String(max),...(q?{q}:{})}));
        for(const e of list.items||[])if(e.status!=='cancelled')rows.push({calendar:c.summaryOverride||c.summary||'',title:e.summary||'(no title)',start:e.start?.dateTime||e.start?.date||'',end:e.end?.dateTime||e.end?.date||'',allDay:Boolean(e.start?.date&&!e.start?.dateTime),where:e.location||''});
      }
      return rows.sort((a,b)=>Date.parse(a.start)-Date.parse(b.start)).slice(0,max);
    },
    set({token:t,expires:e,scope=''},email=''){
      const granted=scope.split(' ');
      if(!scopes.every(s=>granted.includes(s)))throw Error('Google gave only part of the access. Tap Connect Google and allow both Gmail and Drive reading.');
      token=t;expires=e;account=email;
      can={mail:granted.includes(writeScopes.mail),drive:granted.includes(writeScopes.drive),calendar:calendarScopes.every(c=>granted.includes(c))};
    },
    clear(){token=null;expires=0;account='';can={mail:false,drive:false,calendar:false};},
    // Drafts and sends. Each one is built here from exactly what the approval card showed.
    async mailDraft(message){
      needMail();
      const made=await send('https://gmail.googleapis.com/gmail/v1/users/me/drafts',JSON.stringify({message:{raw:mime(message),...(message.threadId?{threadId:message.threadId}:{})}}));
      return {id:made.id||'',messageId:made.message?.id||''};
    },
    async mailSend(message){
      needMail();
      const sent=await send('https://gmail.googleapis.com/gmail/v1/users/me/messages/send',JSON.stringify({raw:mime(message),...(message.threadId?{threadId:message.threadId}:{})}));
      return {id:sent.id||'',threadId:sent.threadId||''};
    },
    // A new Google Doc (or plain text file), made by the House so the House may edit it later.
    async driveCreate({name,body,plain=false}){
      needDrive();
      const boundary='house'+Math.random().toString(36).slice(2);
      const meta={name:String(name).slice(0,200),mimeType:plain?'text/plain':'application/vnd.google-apps.document'};
      const parts='--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+JSON.stringify(meta)+'\r\n--'+boundary+'\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n'+String(body)+'\r\n--'+boundary+'--';
      const made=await send('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,webViewLink',parts,'multipart/related; boundary='+boundary);
      return {id:made.id||'',name:made.name||meta.name,mimeType:made.mimeType||meta.mimeType,link:made.webViewLink||''};
    },
    // Replace or add to a file the House made. drive.file refuses any other file.
    async driveEdit(file,{body,mode='append'}){
      needDrive();
      let text=String(body);
      if(mode==='append'){
        const old=await this.driveRead(file);
        text=String(old).replace(/\s+$/,'')+'\n\n'+text;
      }
      const made=await send('https://www.googleapis.com/upload/drive/v3/files/'+encodeURIComponent(file.id)+'?uploadType=media&fields=id,name,mimeType,webViewLink',text,'text/plain; charset=UTF-8','PATCH');
      return {id:made.id||file.id,name:made.name||file.name,link:made.webViewLink||''};
    },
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
      return {subject:header(m,'subject')||'(no subject)',from:header(m,'from'),date:header(m,'date'),text:mailBody(m.payload)||m.snippet||'',
        replyTo:header(m,'reply-to'),messageId:header(m,'message-id'),references:header(m,'references'),threadId:m.threadId||''};
    },
    // Pictures in one Drive folder you choose, newest first, read only, for bringing into the gallery.
    async driveFolderImages(folder,max=40,pageToken=''){
      const id=folderId(folder);if(!id)throw Error('That doesn’t look like a Drive folder link.');
      const list=await get('https://www.googleapis.com/drive/v3/files?'+new URLSearchParams({q:quote(id)+" in parents and mimeType contains 'image/' and trashed=false",pageSize:String(max),orderBy:'createdTime desc',
        fields:'nextPageToken,files(id,name,mimeType,createdTime,size)',includeItemsFromAllDrives:'true',supportsAllDrives:'true',...(pageToken?{pageToken}:{})}));
      return {files:(list.files||[]).map(f=>({id:f.id,name:f.name,mimeType:f.mimeType,created:(f.createdTime||'').slice(0,10),size:Number(f.size)||0})),next:list.nextPageToken||''};
    },
    async driveImage(id){if(!/^[\w-]{10,120}$/.test(String(id)))throw Error('Not a Drive file ID');return get('https://www.googleapis.com/drive/v3/files/'+encodeURIComponent(id)+'?alt=media&supportsAllDrives=true',{raw:'blob'});},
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
