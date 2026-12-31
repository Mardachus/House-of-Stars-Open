// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus and Aurelian
// Calls: you talk, they answer out loud, back and forth, hands-free, in the browser on your phone.
// Your words come from the browser's speech recognition, or from Whisper on the device; theirs come out in a Kokoro voice made on
// the phone itself (one you pick, or one you mix), or in the phone's own voice.
// No sound is kept: what stays is the words of each turn, in the chat, like any other message.
import {PERSON,ROOM} from './house-names.js';

export const SPOKEN_MARK='[Spoken aloud · words from speech recognition, may be off]';
export const speechRecognizer=(g=globalThis)=>g.SpeechRecognition||g.webkitSpeechRecognition||null;
export const KOKORO_MODEL='onnx-community/Kokoro-82M-v1.0-ONNX',KOKORO_SIZE='about 90 MB';
const VOICE_URL='https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/voices/';
// Kokoro v1.0's English voices: a for American, b for British; f and m are only how each one was recorded.
export const STOCK_VOICES={
  af_heart:'Heart',af_alloy:'Alloy',af_aoede:'Aoede',af_bella:'Bella',af_jessica:'Jessica',af_kore:'Kore',af_nicole:'Nicole',af_nova:'Nova',af_river:'River',af_sarah:'Sarah',af_sky:'Sky',
  am_adam:'Adam',am_echo:'Echo',am_eric:'Eric',am_fenrir:'Fenrir',am_liam:'Liam',am_michael:'Michael',am_onyx:'Onyx',am_puck:'Puck',am_santa:'Santa',
  bf_alice:'Alice',bf_emma:'Emma',bf_isabella:'Isabella',bf_lily:'Lily',bm_daniel:'Daniel',bm_fable:'Fable',bm_george:'George',bm_lewis:'Lewis'
};
export const voiceAccent=id=>id[0]==='b'?'British':'American';
export const voiceLabel=id=>(STOCK_VOICES[id]||id)+' · '+voiceAccent(id)+' · '+(id[1]==='f'?'higher':'lower');

// Settings: voice is 'phone', 'stock:af_heart', or 'mix:<name>' for one of your own mixes.
export const callSlot='house.'+ROOM+'.call.v1';
export const callDefaults={voice:'phone',words:'phone',wait:1.2,speed:1,say:[]};
const cleanSay=v=>(Array.isArray(v)?v:[]).filter(p=>Array.isArray(p)&&p.length===2).map(([a,b])=>[String(a).trim().slice(0,40),String(b).trim().slice(0,40)]).filter(([a,b])=>a&&b).slice(0,20);
export function cleanMix(m){
  const name=String(m?.name||'').replace(/[\u0000-\u001f<>]/g,'').trim().slice(0,40);
  const parts=Object.entries(m?.mix||{}).filter(([id,w])=>STOCK_VOICES[id]&&Number.isFinite(w)&&w>0).map(([id,w])=>[id,Math.min(1,Math.round(w*100)/100)]).slice(0,5);
  return name&&parts.length?{name,mix:Object.fromEntries(parts),speed:Number.isFinite(m?.speed)?Math.min(1.3,Math.max(0.7,m.speed)):1}:null;
}
export function readCallSettings(storage=globalThis.localStorage){
  try{
    const v=JSON.parse(storage?.getItem(callSlot)||'null')||{};
    const mixes=(Array.isArray(v.mixes)?v.mixes:[]).map(cleanMix).filter(Boolean).slice(0,12);
    let voice=typeof v.voice==='string'?v.voice:'phone';
    if(!(voice==='phone'||voice.startsWith('stock:')&&STOCK_VOICES[voice.slice(6)]||voice.startsWith('mix:')&&mixes.some(m=>m.name===voice.slice(4))))voice='phone';
    return {voice,mixes,words:v.words==='whisper'?'whisper':'phone',wait:Number.isFinite(v.wait)?Math.min(3,Math.max(0.6,v.wait)):callDefaults.wait,
      speed:Number.isFinite(v.speed)?Math.min(1.3,Math.max(0.7,v.speed)):1,say:cleanSay(v.say)};
  }catch{return {...callDefaults,mixes:[]};}
}
export function saveCallSettings(v,storage=globalThis.localStorage){try{storage?.setItem(callSlot,JSON.stringify(readCallSettings({getItem:()=>JSON.stringify(v)})));}catch{}}
// What a voice setting plays: the parts and their weights, and the speed.
export function voicePlan(settings){
  const v=settings?.voice||'phone';
  if(v.startsWith('stock:'))return {kind:'kokoro',key:v.slice(6),mix:{[v.slice(6)]:1},speed:settings.speed??1};
  if(v.startsWith('mix:')){const m=(settings.mixes||[]).find(x=>x.name===v.slice(4));if(m){const top=Object.entries(m.mix).sort((a,b)=>b[1]-a[1])[0][0];return {kind:'kokoro',key:top,mix:m.mix,speed:m.speed};}}
  return {kind:'phone'};
}

// What the voice should read: no tags, no *actions*, no markdown or links, no emoji, and any respellings you saved
// so names come out right (for example Siobhan as Shivawn).
export function speakable(text,say=[]){
  let out=String(text||'')
    .replace(/\[\[[^\]\n]{0,600}\]\]/g,' ')
    .replace(/\*\*([^*\n]+)\*\*/g,'$1').replace(/__([^_\n]+)__/g,'$1')
    .replace(/\*[^*\n]{1,300}\*/g,' ')
    .replace(/https?:\/\/\S+/g,' ')
    .replace(/`{1,3}[^`]*`{1,3}/g,' ')
    .replace(/[*_#>`~|]+/g,' ')
    .replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu,' ')
    .replace(/\s*\n+\s*/g,'. ').replace(/(\.\s*){2,}/g,'. ').replace(/\s{2,}/g,' ').replace(/^\s*\.\s*/,'').trim();
  for(const [from,to] of say){if(!from||!to)continue;const esc=from.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');out=out.replace(new RegExp('(?<![\\p{L}])'+esc+'(?![\\p{L}])','gu'),to);}
  return out;
}
// Sentences, so the first one can play while the next is being made. Short ones join up.
export function sentences(text,max=240,say=[]){
  const parts=speakable(text,say).split(/(?<=[.!?…])\s+/).map(x=>x.trim()).filter(Boolean);
  const out=[];
  for(const p of parts){
    const last=out.at(-1);
    if(last&&last.length<40&&last.length+p.length+1<=max)out[out.length-1]=last+' '+p;
    else if(p.length>max){for(let i=0;i<p.length;i+=max){const cut=p.slice(i,i+max);out.push(cut);}}
    else out.push(p);
  }
  return out;
}
// A Kokoro voice is 510 style rows of 256 numbers; a mix is their weighted average.
export function blendVoice(parts){
  const total=parts.reduce((t,p)=>t+p.w,0)||1,n=parts[0]?.data?.length||0,out=new Float32Array(n);
  for(const {data,w} of parts){if(data.length!==n)throw Error('Voice files differ in size');for(let i=0;i<n;i++)out[i]+=data[i]*w/total;}
  return out;
}
// One exchange costs one ordinary message: the whole House prompt in, a short spoken answer out.
export function callCost({bytes=0,price=null,free=false,out=180}={}){
  if(free)return 0;
  if(!price||!Number.isFinite(price.input)||!Number.isFinite(price.output))return null;
  return (bytes/4*price.input+out*price.output)/1e6;
}
export const callInstructions=()=>'[App · voice call] When a turn is marked as a call, '+PERSON+' is talking with you out loud, hands-free, and your reply is spoken in your own voice. Talk the way you would on a call: a few natural sentences, no lists, no links, and no *actions* (they are not spoken). Lookups and Google actions wait until the call is over, so say you will check after. Your tags still work and stay silent.';

// ---------- Hearing you: a turn ends when you pause ----------
// Phone recognition: words arrive as you talk; the turn is yours until a short pause after the last word.
export function phoneListener({Recognizer,lang='en-CA',wait=1.2,onHearing=()=>{},onTurn=()=>{},onState=()=>{},timers=globalThis}){
  let rec=null,on=false,got=[],live='',timer=null;
  const finish=()=>{const text=[...got,live].join(' ').replace(/\s+/g,' ').trim();got=[];live='';if(text){stop();onTurn(text);}};
  const arm=()=>{timers.clearTimeout(timer);timer=timers.setTimeout(finish,wait*1000);};
  function start(){
    if(on)return true;
    if(!Recognizer){onState('unavailable','This browser has no speech recognition. Chrome, Edge and Safari do.');return false;}
    got=[];live='';rec=new Recognizer();rec.continuous=true;rec.interimResults=true;rec.lang=lang;
    rec.onresult=e=>{
      live='';
      for(let i=e.resultIndex;i<e.results.length;i++){const r=e.results[i],t=String(r[0]?.transcript||'').trim();if(!t)continue;if(r.isFinal)got.push(t);else live+=(live?' ':'')+t;}
      onHearing([...got,live].join(' ').trim());arm();
    };
    rec.onerror=e=>{if(e.error==='not-allowed'||e.error==='service-not-allowed'){on=false;onState('blocked','The microphone or speech recognition is blocked for this page.');}};
    rec.onend=()=>{if(on){try{rec.start();}catch{on=false;onState('stopped');}}};
    try{rec.start();}catch{onState('unavailable','Speech recognition could not start.');return false;}
    on=true;onState('listening');return true;
  }
  function stop(){timers.clearTimeout(timer);if(!on)return;on=false;try{rec?.stop();}catch{}}
  return {start,stop,get on(){return on;}};
}
// Whisper on this device: a loudness gate finds where you start and stop, and Whisper reads that stretch.
// levels is a stream of [dB, samples at 16 kHz] blocks; the gate follows the room's own floor.
export function speechGate({wait=1.2,minSpeech=0.4,rate=16000,over=12,cap=30}={}){
  let floor=-60,talking=false,quiet=0,heard=0,buf=[],len=0;
  return {
    push(db,block){
      const sec=block.length/rate;
      if(!talking)floor=floor*0.95+Math.min(db,floor+3)*0.05;
      const loud=db>Math.max(floor+over,-50);
      if(loud){if(!talking){talking=true;heard=0;buf=[];len=0;}quiet=0;heard+=sec;}
      if(talking){buf.push(block);len+=block.length;if(!loud)quiet+=sec;}
      if(talking&&(quiet>=wait||len>=cap*rate)){
        talking=false;const enough=heard>=minSpeech;const out=new Float32Array(len);let o=0;for(const b of buf){out.set(b,o);o+=b.length;}buf=[];len=0;
        return enough?out:null;
      }
      return null;
    },
    get talking(){return talking;},get floor(){return floor;}
  };
}

// ---------- The call itself ----------
// listen.start()/stop() hears one turn and calls heard(text); think(text,signal) gets their reply;
// speak.say(text,signal) plays it. You can talk over them or hang up at any point.
export function createCall({listener,think,speak,onState=()=>{}}){
  let state='idle',ctl=null;
  const set=(s,extra)=>{state=s;onState(s,extra);};
  async function heard(text){
    if(state!=='listening')return;
    listener.stop();
    ctl=new AbortController();const me=ctl;
    set('thinking',text);
    let reply='';
    try{reply=await think(text,me.signal);}
    catch(e){if(me.signal.aborted||state==='ended')return;set('trouble',e?.message||'That turn did not go through.');}
    if(me.signal.aborted||state==='ended')return;
    if(reply){
      set('speaking',reply);
      try{await speak.say(reply,me.signal);}catch{}
      if(me.signal.aborted||state==='ended')return;
    }
    listen();
  }
  function listen(){if(state==='ended')return;set('listening');listener.start();}
  return {
    start(){listen();},
    heard,
    // Talking over them: their voice stops, the turn they were answering stays, and the House listens again.
    interrupt(){if(state==='speaking'||state==='thinking'){ctl?.abort();speak.stop();listen();}},
    hangUp(){if(state==='ended')return;ctl?.abort();speak.stop();listener.stop();set('ended');},
    get state(){return state;}
  };
}

// ---------- Their voice (browser only) ----------
let kokoro=null;
// The model loads once; a voice (stock, or your mix of up to five) is put in Kokoro's cache under the
// name of its strongest part, so that part's accent is used.
export async function loadKokoro({plan,onProgress,http=globalThis.fetch?.bind(globalThis)}={}){
  if(!kokoro){
    const T=await import('./vendor/transformers/transformers.min.js');
    T.env.allowLocalModels=false;T.env.useBrowserCache=true;
    T.env.backends.onnx.wasm.wasmPaths=new URL('./vendor/transformers/',import.meta.url).href;
    T.env.backends.onnx.wasm.numThreads=1;
    const K=await import('./vendor/kokoro/kokoro.js');
    const seen=new Map();
    const model=await K.KokoroTTS.from_pretrained(KOKORO_MODEL,{dtype:'q8',device:'wasm',
      progress_callback:p=>{if(p.status==='progress'&&p.total){seen.set(p.file,[p.loaded,p.total]);let a=0,b=0;for(const [l,t] of seen.values()){a+=l;b+=t;}onProgress?.(a/b);}}});
    kokoro={model,cache:K.voiceCache};
  }
  await putVoice(kokoro.cache,plan,http);
  return kokoro.model;
}
// A stock voice loads itself; a mix downloads its parts from Hugging Face and goes in under its strongest one.
export async function putVoice(cache,plan,http=globalThis.fetch?.bind(globalThis)){
  if(plan?.kind!=='kokoro')return;
  for(const id of Object.keys(STOCK_VOICES))cache.delete?.(id);
  const parts=Object.entries(plan.mix);
  if(parts.length===1&&parts[0][1]===1)return;
  const loaded=await Promise.all(parts.map(async([id,w])=>{
    const r=await http(VOICE_URL+id+'.bin',{credentials:'omit',referrerPolicy:'no-referrer'});
    if(!r.ok)throw Error('the voice '+(STOCK_VOICES[id]||id)+' did not download');
    return {w,data:new Float32Array(await r.arrayBuffer())};
  }));
  cache.set(plan.key,blendVoice(loaded));
}
// A speaker that makes the next sentence while the current one plays.
export function kokoroSpeaker({ctx,model,voice='af_heart',speed=1,say=[]}){
  let playing=null,stopped=false;
  async function say(text,signal){
    stopped=false;const lines=sentences(text,240,say);
    let next=lines.length?model.generate(lines[0],{voice,speed}):null;
    for(let i=0;i<lines.length;i++){
      const audio=await next;if(stopped||signal?.aborted)return;
      next=i+1<lines.length?model.generate(lines[i+1],{voice,speed}):null;
      await play(audio);if(stopped||signal?.aborted)return;
    }
  }
  function play(audio){
    return new Promise(done=>{
      const b=ctx.createBuffer(1,audio.audio.length,audio.sampling_rate);b.copyToChannel(audio.audio,0);
      const src=ctx.createBufferSource();src.buffer=b;src.connect(ctx.destination);src.onended=()=>{playing=null;done();};
      playing=src;src.start();
    });
  }
  return {say,stop(){stopped=true;try{playing?.stop();}catch{}playing=null;}};
}
// The phone's own voice, when Kokoro can't load or you pick it.
export function phoneSpeaker({synth=globalThis.speechSynthesis,Utterance=globalThis.SpeechSynthesisUtterance,lang=globalThis.navigator?.language||'en-US',say=[]}={}){
  return {
    say(text,signal){
      return new Promise(done=>{
        if(!synth||!Utterance)return done();
        const u=new Utterance(speakable(text,say));u.lang=lang;u.rate=0.97;u.onend=u.onerror=()=>done();
        signal?.addEventListener('abort',()=>{synth.cancel();done();},{once:true});
        synth.speak(u);
      });
    },
    stop(){synth?.cancel();}
  };
}
// Whisper listening: the microphone stays on this device, and only the stretch you spoke goes to Whisper.
export function whisperListener({transcribe,wait=1.2,onHearing=()=>{},onTurn=()=>{},onState=()=>{}}){
  let st=null,ctx=null,proc=null,src=null,mute=null,on=false,gate=null,busy=false;
  async function start(){
    if(on)return true;on=true;
    try{
      st=st||await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
      ctx=ctx||new (globalThis.AudioContext||globalThis.webkitAudioContext)();
      gate=speechGate({wait});
      const step=ctx.sampleRate/16000;
      src=ctx.createMediaStreamSource(st);proc=ctx.createScriptProcessor(4096,1,1);mute=ctx.createGain();mute.gain.value=0;
      src.connect(proc);proc.connect(mute);mute.connect(ctx.destination);
      proc.onaudioprocess=e=>{
        if(!on||busy)return;
        const x=e.inputBuffer.getChannelData(0);let p=0;for(let i=0;i<x.length;i++)p+=x[i]*x[i];
        const db=10*Math.log10(p/x.length+1e-12);
        const n=Math.floor(x.length/step),y=new Float32Array(n);for(let i=0;i<n;i++){let a=0,c=0;for(let j=Math.floor(i*step);j<Math.floor((i+1)*step)&&j<x.length;j++){a+=x[j];c++;}y[i]=c?a/c:0;}
        if(gate.talking)onHearing('…');
        const said=gate.push(db,y);
        if(said){busy=true;onHearing('Reading what you said…');
          transcribe(said).then(t=>{busy=false;if(!on)return;if(t){stop();onTurn(t);}else onHearing('');},()=>{busy=false;onHearing('');});}
      };
      onState('listening');return true;
    }catch(e){on=false;onState('blocked','The microphone did not open: '+(e?.name==='NotAllowedError'?'the browser was not allowed to use it.':(e?.message||'unknown error')));return false;}
  }
  function stop(){on=false;if(proc)proc.onaudioprocess=null;try{src?.disconnect();proc?.disconnect();mute?.disconnect();}catch{}src=proc=mute=null;}
  // Hanging up closes the microphone itself, not just the listening.
  function close(){stop();for(const t of st?.getTracks?.()||[])t.stop();st=null;ctx?.close?.().catch(()=>{});ctx=null;}
  return {start,stop,close,get on(){return on;}};
}
