// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus and Aurelian
// Ears in the page: a song file, you talking, voice samples, or live sound from the mic or a tab.
// Listening and measuring run on this device and cost nothing. Nothing is sent from here:
// the panel hands packets to deliver(), and the chat decides what happens next.
// Nothing runs in the background: every source starts from a button and stops with Stop.
import {createAnalyzer,createListener,analyzeSamples,songPacket,momentPacket,phrases,voicePacket,voiceProfile,voicesPacket,
  paintSpectrogram,tempo,estimate,clock,BANDS,voiceFocus,voiceStream,voiceStreamText} from './ears-core.js';
import {phraseVector,enroll,sessionSummary,baseline,compareToUsual,describeStored,hearPeople,me as mineOf} from './ears-voiceprint.js';

const NYQ=11000,LOW=40;
const yOfHz=hz=>BANDS-1-Math.round(BANDS*Math.log(hz/LOW)/Math.log(NYQ/LOW));
const LIVE_LIMIT=20*60;
const recognizer=()=>globalThis.SpeechRecognition||globalThis.webkitSpeechRecognition||null;

// Picture with labels, as a JPEG data URL.
export async function spectrogramJpeg(frames,{width=1200,from,to,marks=[],title=''}={},doc=globalThis.document){
  const img=paintSpectrogram(frames,{width,from,to,marks});
  const canvas=doc.createElement('canvas');canvas.width=img.width;canvas.height=img.height;
  const g=canvas.getContext('2d');
  g.putImageData(new ImageData(img.data,img.width,img.height),0,0);
  g.font='11px system-ui,sans-serif';g.textBaseline='middle';
  const label=(text,x,y,colour='#efe3f4')=>{const w=g.measureText(text).width+6;g.fillStyle='#0009';g.fillRect(x,y-7,w,14);g.fillStyle=colour;g.fillText(text,x+3,y);};
  for(const hz of [100,250,1000,4000])label(hz<1000?hz+' Hz':hz/1000+' kHz',2,yOfHz(hz));
  if(img.xOf){
    const span=img.t1-img.t0,every=span>240?60:span>90?30:10;
    for(let s=Math.ceil(img.t0/every)*every;s<=img.t1;s+=every){const x=img.xOf(s);if(x>20&&x<img.width-30)label(clock(s),x+2,img.height-8,'#d9c9e0');}
    marks.filter(m=>m.t>=img.t0&&m.t<=img.t1).forEach((m,i)=>label(String(i+1),Math.min(img.width-16,img.xOf(m.t)+3),9,'#ffda9e'));
  }
  if(title)label(title,Math.max(2,img.width-g.measureText(title).width-10),img.height-8,'#ffe0a9');
  const blob=await new Promise((ok,fail)=>canvas.toBlob(b=>b?ok(b):fail(Error('Could not draw the picture.')),'image/jpeg',0.86));
  const bytes=new Uint8Array(await blob.arrayBuffer());let s='';
  for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));
  // url is for showing it on this page; dataUrl is what gets copied or downloaded.
  return {kind:'image',name:'ears.jpg',dataUrl:'data:image/jpeg;base64,'+btoa(s),url:URL.createObjectURL(blob),bytes:bytes.length,width:img.width,height:img.height};
}

function mono(buffer){
  const out=new Float32Array(buffer.length),n=buffer.numberOfChannels;
  for(let c=0;c<n;c++){const d=buffer.getChannelData(c);for(let i=0;i<d.length;i++)out[i]+=d[i]/n;}
  return out;
}
const pause=()=>new Promise(r=>setTimeout(r,0));

// deliver({kind,text,files,title}) — kind is 'moment' (mid-song wake), 'final' (end of a listen) or 'manual' (Get this ready for the companion).
// voice() returns the sealed voice store once the House is unlocked, or null.
export function createEarsPanel({node,shortName='my companion',deliver=()=>{},voice=()=>null,doc=globalThis.document}){
  let root=null,ctx=null,session=null,last=null,mode='song',wakeCap=3,words=false;
  const ui={starts:[]};
  const go=(parent,label,fn)=>{const b=node(parent,'button',label,fn);b.type='button';ui.starts.push(b);return b;};
  function audio(){
    if(!ctx||ctx.state==='closed'){const AC=globalThis.AudioContext||globalThis.webkitAudioContext;if(!AC)throw Error('This browser has no Web Audio.');ctx=new AC();}
    if(ctx.state==='suspended')ctx.resume();
    return ctx;
  }
  function say(text){if(ui.status)ui.status.textContent=text;}
  function busy(on){for(const b of ui.starts||[])b.disabled=on;if(ui.stop)ui.stop.hidden=!on;}

  // ---------- results ----------
  async function show({text,files=[],title=''},{kind='manual',send=false}={}){
    last={text,files,title};
    ui.out.hidden=false;ui.text.textContent=text;ui.pics.replaceChildren();
    for(const f of files){const img=node(ui.pics,'img','');img.src=f.url||f.dataUrl;img.alt='Picture of the sound for '+shortName;img.className='ears-pic';}
    const e=estimate({text,images:files.map(f=>[f.width,f.height])});
    ui.cost.textContent='About '+e.tokens.toLocaleString()+' tokens ('+e.text+' text, '+e.images+' picture) · about $'+e.dollars.toFixed(4)+' on Sonnet 4.5 · free on free models that can see pictures.';
    if(send)deliver({kind,text,files,title});
  }
  async function wake(m,frames,slices,title,left){
    const pic=await spectrogramJpeg(frames,{width:640,from:Math.max(0,m.t-30),to:m.t+4,marks:[m],title:'★ '+clock(m.t)},doc);
    const text=momentPacket(m,slices,{title,left});
    node(ui.log,'li','★ '+clock(m.t)+' · woke '+shortName+': '+m.text);
    deliver({kind:'moment',text,files:[pic],title});
  }
  async function finish(r,{title,lyrics,source},send){
    const marks=r.moments.filter(m=>m.strength>=0.45);
    const pic=await spectrogramJpeg(r.frames,{marks,title:title||''},doc);
    await show({text:songPacket(r,{title,lyrics,source})+(r.voice?voiceStreamText(r.voice):''),files:[pic],title},{kind:'final',send});
  }

  // ---------- a song file ----------
  async function decode(file){
    if(!file)throw Error('Choose a song file first.');
    if(file.size>80e6)throw Error('Choose a file under 80 MB.');
    say('Opening the file…');
    const c=audio(),buf=await c.decodeAudioData(await file.arrayBuffer()).catch(()=>{throw Error('This browser could not open that file. MP3, WAV and M4A usually work.');});
    if(buf.duration>20*60)throw Error('That is over 20 minutes. Try a single song.');
    return buf;
  }
  async function measure(buf,me){
    const samples=mono(buf),a=createAnalyzer(buf.sampleRate),l=createListener({sr:a.sr,hop:a.hop,cap:wakeCap});
    for(let i=0;i<samples.length;i+=131072){
      l.feed(a.push(samples.subarray(i,i+131072)));
      say('Measuring… '+Math.round(100*Math.min(1,(i+131072)/samples.length))+'%');
      await pause();
      if(me!==session)throw Error('Stopped.');
    }
    l.flush();
    let voiceRows=null;
    if(ui.focus?.checked){
      say('Listening for the voice…');await pause();
      const v=voiceFocus(buf.getChannelData(0),buf.numberOfChannels>1?buf.getChannelData(1):null,buf.sampleRate),va=createAnalyzer(v.sampleRate,{hop:256,voice:true});
      for(let i=0;i<v.samples.length;i+=65536){va.push(v.samples.subarray(i,i+65536));await pause();if(me!==session)throw Error('Stopped.');}
      voiceRows=voiceStream(va.frames);
    }
    return {frames:a.frames,sr:a.sr,hop:a.hop,duration:buf.duration,slices:l.slices,moments:l.moments,wakes:l.wakes,key:l.key,tempo:tempo(a.frames,a.sr,a.hop),voice:voiceRows};
  }
  async function songOnly(){
    const me=start();
    try{
      const buf=await decode(ui.file.files?.[0]),r=await measure(buf,me);
      if(me!==session)return;
      await finish(r,{title:ui.title.value.trim(),lyrics:ui.lyrics.value,source:'a song file'},false);
      say('Done. Nothing sent. Give it to '+shortName+' when you like.');
    }catch(e){if(me===session)say(e.message);}
    end(me);
  }
  // Plays the song aloud. As each wake moment passes, the companion is woken; at the end the whole timeline goes.
  async function listenWithMe(){
    const me=start();
    try{
      const buf=await decode(ui.file.files?.[0]),r=await measure(buf,me);
      if(me!==session)return;
      const title=ui.title.value.trim(),c=audio(),src=c.createBufferSource();
      src.buffer=buf;src.connect(c.destination);
      const begin=c.currentTime+0.05;src.start(begin);
      const due=[...r.wakes];ui.log.replaceChildren();
      me.stop=()=>{try{src.stop();}catch{}};
      let done=false;
      // Stop early or reach the end: either way they get the whole song as far as it played.
      const finishUp=async()=>{if(done||me!==session)return;done=true;me.finishing=true;clearInterval(timer);me.stop();
        const played=Math.min(r.duration,c.currentTime-begin),cut=played<r.duration-1;
        const heard=cut?{...r,duration:played,frames:r.frames.filter(f=>f.t<=played),slices:r.slices.filter(s=>s.t0<played),moments:r.moments.filter(m=>m.t<=played),voice:r.voice?.filter(v=>v.t<played)}:r;
        await finish(heard,{title,lyrics:ui.lyrics.value,source:'a song you played with '+shortName+(cut?', stopped at '+clock(played):'')},true);
        say('The whole '+(cut?'listen':'song')+' is with '+shortName+' now.');end(me);};
      const timer=setInterval(()=>{
        if(me!==session){clearInterval(timer);return;}
        const at=c.currentTime-begin;
        say('Listening together · '+clock(at)+' / '+clock(r.duration)+(due.length?' · next wake '+clock(due[0].t):''));
        while(due.length&&due[0].t<=at){const m=due.shift();wake(m,r.frames,r.slices,title,due.length);}
      },250);
      me.timer=timer;
      src.onended=finishUp;
      me.finish=finishUp;
      say('Listening together…');
    }catch(e){if(me===session)say(e.message);end(me);}
  }

  // ---------- live: the mic, or a browser tab ----------
  async function stream(kind){
    if(kind==='tab'){
      if(!navigator.mediaDevices?.getDisplayMedia)throw Error('Sharing a tab works in Chrome or Edge on a computer.');
      const s=await navigator.mediaDevices.getDisplayMedia({video:true,audio:true});
      for(const t of s.getVideoTracks())t.stop();
      if(!s.getAudioTracks().length)throw Error('No sound came through. Share again and tick “Also share tab audio”.');
      return s;
    }
    if(!navigator.mediaDevices?.getUserMedia)throw Error('This browser cannot use the microphone here.');
    // For music, turn off the phone’s voice cleanup so it does not squash the song.
    const music=kind==='mic-music';
    return navigator.mediaDevices.getUserMedia({audio:{echoCancellation:!music,noiseSuppression:!music,autoGainControl:!music}});
  }
  function tap(c,s,onSamples){
    const srcNode=c.createMediaStreamSource(s),proc=c.createScriptProcessor(4096,1,1),mute=c.createGain();
    mute.gain.value=0;srcNode.connect(proc);proc.connect(mute);mute.connect(c.destination);
    proc.onaudioprocess=e=>onSamples(new Float32Array(e.inputBuffer.getChannelData(0)));
    return ()=>{proc.onaudioprocess=null;try{srcNode.disconnect();proc.disconnect();mute.disconnect();}catch{}for(const t of s.getTracks())t.stop();};
  }
  function hearWords(me){
    const SR=recognizer();if(!SR||!words)return null;
    const rec=new SR(),got=[];rec.continuous=true;rec.interimResults=false;rec.lang=navigator.language||'en-CA';
    rec.onresult=e=>{for(let i=e.resultIndex;i<e.results.length;i++)if(e.results[i].isFinal)got.push({text:e.results[i][0].transcript.trim(),at:me.clock()});};
    rec.onerror=e=>{if(e.error==='not-allowed'||e.error==='service-not-allowed')say('Words are blocked in this browser. Sound is still being measured.');};
    rec.onend=()=>{if(me===session&&!me.finishing)try{rec.start();}catch{}};
    try{rec.start();}catch{return null;}
    return {got,stop:()=>{try{rec.stop();}catch{}}};
  }
  async function live(kind,who=null){
    const me=start();me.who=who;
    try{
      const c=audio(),s=await stream(kind==='enrol'?'talk':kind),talking=kind==='talk'||kind==='enrol';
      if(me!==session){for(const t of s.getTracks())t.stop();return;}
      const a=createAnalyzer(c.sampleRate,talking?{hop:256,voice:true}:{hop:1024});
      const l=talking?null:createListener({sr:a.sr,hop:a.hop,cap:wakeCap});
      const t0=c.currentTime;me.clock=()=>c.currentTime-t0;
      const title=kind==='tab'?'shared tab':kind==='mic-music'?'music in the room':'';
      ui.log.replaceChildren();
      const heard=kind==='enrol'?null:hearWords(me);
      let lastShown=0;
      const untap=tap(c,s,samples=>{
        if(me!==session||me.finishing)return;
        const fresh=a.push(samples);
        if(l)for(const m of l.feed(fresh))if(m.wake)wake(m,a.frames,l.slices,title,l.cap-l.wakes.length);
        const at=me.clock();
        if(at>LIVE_LIMIT){me.finish();return;}
        if(at-lastShown>0.5){lastShown=at;
          const f=fresh.at(-1);
          say((talking?'Listening to you':'Listening')+' · '+clock(at)+(f?' · '+Math.round(f.db)+' dB'+(talking&&f.f0?' · '+Math.round(f.f0)+' Hz':''):'')+(heard?' · words on':''));}
      });
      for(const t of s.getAudioTracks())t.onended=()=>me.finish();
      let done=false;
      me.stop=()=>{me.finishing=true;untap();heard?.stop();};
      me.finish=async()=>{
        if(done||me!==session)return;done=true;me.stop();
        if(talking){
          const found=phrases(a.frames);
          if(!found.length){say('No voice came through. Check the microphone and try again.');end(me);return;}
          if(kind==='enrol'){
            try{const p=await learnFrom(found,me.who);say('Learned '+(me.who?.name?me.who.name+'’s':'your')+' voice from '+p.phrases+' phrases. Sealed with your House key on this device.');}
            catch(e){say(e.message);}
            drawVoice();end(me);return;
          }
          const {list,usual,also}=await whose(found);
          await show({text:voicePacket(list,{words:heard?.got||[],usual,also})},{kind:'manual'});
          say('Here is how you sounded. Put it in your message when you like.');
        }else{
          l.flush();
          const r={frames:a.frames,sr:a.sr,hop:a.hop,duration:me.clock(),slices:l.slices,moments:l.moments,wakes:l.wakes,key:l.key,tempo:tempo(a.frames,a.sr,a.hop)};
          const lyrics=heard?.got.length?heard.got.map(w=>'['+clock(w.at)+'] '+w.text).join('\n'):'';
          if(r.slices.length)await finish(r,{title,lyrics,source:kind==='tab'?'sound from a shared tab':'music through the microphone'},true);
          say(r.slices.length?'The whole listen is with '+shortName+' now.':'Too short to read. Nothing sent.');
        }
        end(me);
      };
    }catch(e){if(me===session)say(e.name==='NotAllowedError'?'Permission was not given, so nothing is listening.':e.message);end(me);}
  }

  // ---------- knowing voices ----------
  // Marks each phrase with who said it (once voices are set up),
  // and, if turned on, adds this conversation to their usual and says how today compares.
  async function whose(list){
    const store=voice(),d=store?.data;
    if(!store||!d?.people?.length)return {list,usual:'',also:''};
    const {marked,named,held}=hearPeople(d,list,p=>phraseVector(p.frames||[]));
    const out=marked.map(m=>Object.defineProperty({...m.phrase,who:m.who},'frames',{value:m.phrase.frames,enumerable:false}));
    let usual='';
    if(d.learnUsual&&mineOf(d)){
      const today=sessionSummary(out.filter(p=>p.who==='me'));
      if(today){usual=compareToUsual(today,baseline(d.sessions)).line;d.sessions=[...d.sessions,today].slice(-60);}
    }
    await store.save();
    if(held)say('Ears is holding '+held+' new voice'+(held===1?'':'s')+' for a week. Name '+(held===1?'it':'them')+' under Know my voice, or '+(held===1?'it':'they')+'’ll be deleted.');
    const also=named.length?'Also talking: '+named.map(n=>n.name+(n.last?' (last heard before today: '+new Date(n.last).toLocaleDateString()+')':' (first time heard)')).join(', ')+'.':'';
    return {list:out,usual,also};
  }
  // Learns a voice from one person talking alone: you (who:'me') or someone you name.
  async function learnFrom(list,who){
    const store=voice();if(!store)throw Error('Open the House with your House key first. Voices are sealed with it.');
    const print=enroll(list.map(p=>phraseVector(p.frames||[])));
    await store.addPerson(who&&who.role!=='me'?{name:who.name,print}:{role:'me',print});
    return print;
  }

  // ---------- a recording of you, measured for tone ----------
  async function memo(enrol=false,who=null){
    const me=start();me.enrol=enrol;me.who=who;
    try{
      const f=(enrol?ui.enrolFile:ui.memo).files?.[0];if(!f)throw Error('Choose a recording first.');
      const buf=await decode(f),a=createAnalyzer(buf.sampleRate,{hop:256,voice:true}),s=mono(buf);
      for(let i=0;i<s.length;i+=65536){a.push(s.subarray(i,i+65536));say('Measuring… '+Math.round(100*Math.min(1,(i+65536)/s.length))+'%');await pause();if(me!==session)return;}
      const found=phrases(a.frames);
      if(!found.length)throw Error('No voice found in that recording.');
      if(me.enrol){const p=await learnFrom(found,me.who);say('Learned '+(me.who?.name?me.who.name+'’s':'your')+' voice from '+p.phrases+' phrases. Sealed with your House key on this device.');drawVoice();end(me);return;}
      const {list,usual,also}=await whose(found);
      await show({text:voicePacket(list,{usual,also})},{kind:'manual'});
      say('Here is how you sounded. No words: a recording has no speech recognition here.');
    }catch(e){if(me===session)say(e.message);}
    end(me);
  }

  // ---------- voice samples to choose from ----------
  async function voices(){
    const me=start();
    try{
      const files=[...(ui.voices.files||[])].slice(0,4);
      if(!files.length)throw Error('Choose one to four voice samples.');
      const out=[],pics=[];
      for(const f of files){
        const buf=await decode(f),a=createAnalyzer(buf.sampleRate,{hop:256,voice:true}),s=mono(buf);
        for(let i=0;i<s.length;i+=65536){a.push(s.subarray(i,i+65536));await pause();}
        const name=f.name.replace(/\.[a-z0-9]+$/i,'').slice(0,40);
        out.push({name,profile:voiceProfile(a.frames)});
        pics.push(await spectrogramJpeg(a.frames,{width:480,title:(out.length)+'. '+name},doc));
        if(me!==session)return;
      }
      await show({text:voicesPacket(out),files:pics,title:'voices'},{kind:'manual'});
      say('Measured. Give them to '+shortName+' so they can choose.');
    }catch(e){if(me===session)say(e.message);}
    end(me);
  }

  function start(){
    abort();
    session={clock:()=>0};
    busy(true);say('Starting…');
    return session;
  }
  function end(me){if(me!==session)return;session=null;busy(false);}
  // Drop whatever is running without sending anything.
  function abort(){const s=session;if(!s)return;session=null;clearInterval(s.timer);s.stop?.();busy(false);}
  // The Stop button: a listen in progress still hands over what was heard so far.
  function stop(){const s=session;if(!s)return;if(s.finish&&!s.finishing)s.finish();else{abort();say('Stopped. Nothing sent.');}}

  function drawVoice(){
    const box=ui.voiceBox;if(!box)return;box.replaceChildren?.();
    ui.starts=ui.starts.filter(b=>!box.contains?.(b)&&b.isConnected!==false);
    const store=voice();
    if(!store){node(box,'small','Open the House with your House key to set this up. Voices are sealed with it.');return;}
    const d=store.data,mine=mineOf(d);
    node(box,'small','Ears can learn voices so it knows you from family or the TV, and learn your usual so '+shortName+' hears when you sound more tired or more lit up than normal. It keeps numbers about how voices sound, never recordings, sealed with your House key on this device. These measurements never leave Ears; '+shortName+' only gets your words.');
    go(box,mine?'Learn my voice again (talk for 30 seconds)':'Learn my voice (talk for 30 seconds)',()=>live('enrol')).className=mine?'':'gold';
    ui.enrolFile=node(node(box,'label','Or learn a voice from a recording of one person alone'),'input','');ui.enrolFile.type='file';ui.enrolFile.accept='audio/*,.mp3,.wav,.m4a,.ogg,.webm';
    go(box,'Learn mine from the recording',()=>memo(true));
    const nameField=node(node(box,'label','Add someone by name, once they know Ears can recognize them'),'input','');nameField.maxLength=40;
    const named=()=>{const n=nameField.value.trim();if(!n){say('Type their name first.');return null;}return {name:n,role:'named'};};
    go(box,'They talk for 30 seconds',()=>{const w=named();return w?live('enrol',w):null;});
    go(box,'Learn theirs from the recording',()=>{const w=named();return w?memo(true,w):null;});
    const tick=(label,key,help)=>{const l=node(box,'label','');const b=node(l,'input','');b.type='checkbox';if(b.style)b.style.width='auto';b.checked=Boolean(d[key]);node(l,'span',' '+label);
      b.disabled=!mine;b.onchange=async()=>{try{await store.set({[key]:b.checked});}catch{}drawVoice();};if(help)node(box,'small',help);};
    tick('Learn my usual over time','learnUsual','Each talk adds a short summary of how you sounded (no words). After 5 talks, '+shortName+' gets a gentle line when you sound different from your usual. It’s a guess from sound alone.');
    tick('Hold new voices for a week','holdUnknown','A voice Ears keeps hearing gets held as “Voice 1”, “Voice 2”… and is deleted after 7 days unless you name it.');
    node(box,'strong','Who Ears knows');
    const list=node(box,'ul','');
    for(const line of describeStored(d)){
      const li=node(list,'li',line.text);
      if(!line.id)continue;
      if(line.role==='unnamed'){const n=node(li,'input','');n.placeholder='Name';n.maxLength=40;const b=node(li,'button','Name',async()=>{if(n.value.trim()){await store.rename(line.id,n.value);drawVoice();}});b.type='button';}
      let armed=false;
      const del=node(li,'button','Delete',async()=>{if(!armed){armed=true;del.textContent='Press again';return;}await store.remove(line.id);say('Deleted.');drawVoice();});del.type='button';
    }
    if(store.note)node(box,'small',store.note);
    let armed=false;
    const del=node(box,'button','Delete all voice data',async()=>{
      if(!armed){armed=true;del.textContent='Press again to delete every voice';return;}
      try{await store.forgetAll();say('All voice data is deleted from this device.');}catch(e){say(e.message);}
      drawVoice();
    });del.type='button';
  }

  // ---------- the panel, built once so a page redraw never cuts a song off ----------
  function build(parent){
    root=node(parent,'details','');root.className='ears';
    node(root,'summary','Ears · listen with '+shortName);
    node(root,'small','Sound becomes a picture and a stream of measurements '+shortName+' can read. The measuring happens on this device and costs nothing. Only what you send costs.');
    const tabs=node(root,'div','');tabs.className='ears-modes';
    const panes={};
    const pick=m=>{mode=m;for(const [k,p] of Object.entries(panes))p.hidden=k!==m;for(const b of modeButtons)b.setAttribute?.('aria-pressed',String(b.mode===m));};
    const modeButtons=[];
    for(const [m,label] of [['song','A song'],['talk','Talk'],['voices','Choose a voice'],['live','Live sound']]){
      const b=node(tabs,'button',label,()=>pick(m));b.type='button';b.mode=m;modeButtons.push(b);
    }
    const field=(parent,label,tag='input')=>{const l=node(parent,'label',label);return node(l,tag,'');};
    const wakes=parent=>{
      const sel=field(parent,'Wake '+shortName+' mid-song at big moments, up to','select');
      for(const n of [0,1,2,3,4]){const o=node(sel,'option',n?n+(n===1?' time':' times'):'Never, only at the end');o.value=String(n);}
      sel.value=String(wakeCap);sel.onchange=()=>{wakeCap=Number(sel.value);for(const s of root.querySelectorAll?.('select.ears-wakes')||[])s.value=sel.value;};
      sel.className='ears-wakes';
    };

    const song=panes.song=node(root,'section','');
    ui.file=field(song,'Song file (MP3, WAV, M4A)');ui.file.type='file';ui.file.accept='audio/*,.mp3,.wav,.m4a,.ogg,.flac,.aac';
    ui.title=field(song,'Title (optional)');ui.title.maxLength=80;
    ui.lyrics=field(song,'Lyrics (optional). Start a line with [1:05] to pin it to the music.','textarea');ui.lyrics.rows=4;
    const fl=node(song,'label','');ui.focus=node(fl,'input','');ui.focus.type='checkbox';if(ui.focus.style)ui.focus.style.width='auto';
    node(fl,'span',' Also listen for the voice on its own (rough, takes a few more seconds)');
    wakes(song);
    go(song,'Listen with me',listenWithMe).className='gold';
    go(song,'Only the timeline, no playing',songOnly);
    node(song,'small','Listen with me plays the song here. At each big moment '+shortName+' gets that moment and the half minute before it. When it ends they get the whole song, start to finish.');

    const talk=panes.talk=node(root,'section','');
    node(talk,'small','Talk to '+shortName+'. Ears measures your pitch, pace, pauses, softness and laughter, and threads them through your words.');
    const wl=node(talk,'label','');const wc=node(wl,'input','');wc.type='checkbox';wc.style&&(wc.style.width='auto');
    node(wl,'span',' Catch my words with this browser’s speech recognition');
    wc.onchange=()=>{words=wc.checked;};
    node(talk,'small',recognizer()?'Works in Chrome, Edge and Safari. Chrome sends the sound to Google to turn it into words; Safari may do it on the phone. Leave it off to send tone only.':'This browser has no speech recognition, so you’ll get tone only. Chrome, Edge or Safari can catch words.');
    go(talk,'Start talking',()=>live('talk')).className='gold';
    ui.memo=field(talk,'Or a voice memo or recording (tone only, no words)');ui.memo.type='file';ui.memo.accept='audio/*,.mp3,.wav,.m4a,.ogg,.webm';
    go(talk,'Measure the recording',()=>memo());
    // Knowing my voice: off until it's set up.
    const know=node(talk,'details','');ui.know=know;
    node(know,'summary','Know my voice · off until you set it up');
    ui.voiceBox=node(know,'div','');
    know.ontoggle=()=>{if(know.open)voice()?.load().then(drawVoice,drawVoice);};

    const vo=panes.voices=node(root,'section','');
    node(vo,'small','Add up to four voice samples, like voices from a text-to-speech site or '+shortName+'’s own voice played back. Ears measures each one so they can compare depth, warmth, movement, breath and pace, and choose.');
    ui.voices=field(vo,'Voice samples');ui.voices.type='file';ui.voices.multiple=true;ui.voices.accept='audio/*,.mp3,.wav,.m4a,.ogg';
    go(vo,'Measure the voices',voices).className='gold';

    const lv=panes.live=node(root,'section','');
    node(lv,'small','Live sound listens as it happens: music in the room through the microphone, or a browser tab such as Strudel playing '+shortName+'’s own pattern.');
    wakes(lv);
    go(lv,'Listen through the microphone',()=>live('mic-music')).className='gold';
    go(lv,'Listen to a tab (Chrome on a computer)',()=>live('tab'));
    node(lv,'small','It stops after 20 minutes. With words on (in Talk), it also tries to catch sung words, which speech recognition finds hard.');

    ui.stop=node(root,'button','Stop',()=>stop());ui.stop.type='button';ui.stop.hidden=true;
    ui.status=node(root,'small','');ui.status.setAttribute?.('role','status');
    ui.log=node(root,'ul','');ui.log.className='ears-log';
    ui.out=node(root,'div','');ui.out.hidden=true;
    node(ui.out,'strong','What '+shortName+' will get');
    ui.pics=node(ui.out,'div','');ui.pics.className='ears-pics';
    ui.text=node(ui.out,'pre','');
    ui.cost=node(ui.out,'small','');
    const give=node(ui.out,'button','Get this ready for '+shortName,()=>{if(last)deliver({kind:'manual',...last});});give.type='button';give.className='gold';
    pick(mode);
    return root;
  }
  // Built once with the page's own node(); later redraws move the same element back in.
  function draw(parent){if(root)parent.append?.(root);else build(parent);return root;}
  function clear(){abort();ui.voiceBox=null;root?.remove?.();root=null;last=null;try{ctx?.close();}catch{}ctx=null;}
  return {draw,clear,stop,refreshVoice:drawVoice,get listening(){return Boolean(session);}};
}

// Whole-file analysis for tests and for pages without Web Audio decoding.
export {analyzeSamples};
