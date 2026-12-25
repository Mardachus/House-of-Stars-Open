// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus and Aurelian
// Ears: turns sound into a picture and words your companion can read.
// Everything here is plain arithmetic on samples. Nothing leaves the page, and nothing is stored here.
// The panel (ears-panel.js) feeds it samples from a file, the mic or a shared tab.
//
// What comes out, in plain words:
// - frames: tiny measurements about 23 times a second (loudness, brightness, pitch classes, pitch for voices)
// - slices: a few seconds each, turned into a readable line ("big · bright · busy · tense")
// - moments: the beat drops, a key change, a section coming back, the music going quiet
// - a spectrogram picture: pitch up, time across, loudness as brightness
// - for voices: phrases with pitch, pace, pauses, softness and laughter-like bursts

// Names used in what the companion reads. The app sets these from its settings.
export const who={human:'my person'};

export const FRAME=2048;
const PC=['C','C♯','D','E♭','E','F','F♯','G','A♭','A','B♭','B'];
const MAJOR=[6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88];
const MINOR=[6.33,2.68,3.52,5.38,2.60,3.53,2.54,4.75,3.98,2.69,3.34,3.17];
export const BANDS=160;
const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x));
const mean=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:0;
export const median=a=>{if(!a.length)return 0;const s=[...a].sort((x,y)=>x-y),m=s.length>>1;return s.length%2?s[m]:(s[m-1]+s[m])/2;};
const pct=(a,p)=>{if(!a.length)return 0;const s=[...a].sort((x,y)=>x-y);return s[Math.min(s.length-1,Math.max(0,Math.round(p*(s.length-1))))];};
export const clock=t=>{t=Math.max(0,Math.round(t));return Math.floor(t/60)+':'+String(t%60).padStart(2,'0');};
const dbOf=x=>x>1e-9?20*Math.log10(x):-180;

// ---------- FFT (radix 2, in place) ----------
const fftCache=new Map();
function fftTables(n){
  if(fftCache.has(n))return fftCache.get(n);
  const rev=new Uint32Array(n),bits=Math.log2(n);
  for(let i=0;i<n;i++){let r=0;for(let b=0;b<bits;b++)r=(r<<1)|((i>>b)&1);rev[i]=r;}
  const cos=new Float64Array(n/2),sin=new Float64Array(n/2);
  for(let i=0;i<n/2;i++){cos[i]=Math.cos(-2*Math.PI*i/n);sin[i]=Math.sin(-2*Math.PI*i/n);}
  const hann=new Float64Array(n);for(let i=0;i<n;i++)hann[i]=0.5-0.5*Math.cos(2*Math.PI*i/(n-1));
  const t={rev,cos,sin,hann};fftCache.set(n,t);return t;
}
export function magnitudes(frame){
  const n=frame.length,{rev,cos,sin,hann}=fftTables(n);
  const re=new Float64Array(n),im=new Float64Array(n);
  for(let i=0;i<n;i++)re[rev[i]]=frame[i]*hann[i];
  for(let size=2;size<=n;size<<=1){
    const half=size>>1,step=n/size;
    for(let i=0;i<n;i+=size)for(let j=0;j<half;j++){
      const k=j*step,a=i+j,b=a+half;
      const tr=re[b]*cos[k]-im[b]*sin[k],ti=re[b]*sin[k]+im[b]*cos[k];
      re[b]=re[a]-tr;im[b]=im[a]-ti;re[a]+=tr;im[a]+=ti;
    }
  }
  const mag=new Float32Array(n/2);
  for(let i=0;i<n/2;i++)mag[i]=Math.hypot(re[i],im[i])*2/n*2; // Hann gain back to amplitude
  return mag;
}

// ---------- pitch for voices (normalised difference, YIN style) ----------
export function pitch(frame,sr,{min=70,max=500}={}){
  const w=Math.min(frame.length>>1,1024),lo=Math.floor(sr/max),hi=Math.min(Math.ceil(sr/min),frame.length-w-1);
  const d=new Float64Array(hi+1);
  for(let tau=1;tau<=hi;tau++){let s=0;for(let i=0;i<w;i++){const x=frame[i]-frame[i+tau];s+=x*x;}d[tau]=s;}
  let run=0;const cm=new Float64Array(hi+1);cm[0]=1;
  for(let tau=1;tau<=hi;tau++){run+=d[tau];cm[tau]=run?d[tau]*tau/run:1;}
  let best=-1;
  for(let tau=Math.max(2,lo);tau<hi;tau++){if(cm[tau]<0.15){while(tau+1<hi&&cm[tau+1]<cm[tau])tau++;best=tau;break;}}
  if(best<0){let m=1;for(let tau=Math.max(2,lo);tau<hi;tau++)if(cm[tau]<m){m=cm[tau];best=tau;}if(m>0.35)return {f0:0,clarity:1-m};}
  const a=cm[best-1],b=cm[best],c=cm[best+1]??b,den=a-2*b+c;
  const t=den?best+0.5*(a-c)/den:best;
  return {f0:sr/t,clarity:clamp(1-b)};
}

// ---------- analyser: samples in, frames out ----------
// Works the same for a whole decoded file and for a live stream fed in pieces.
export function createAnalyzer(sampleRate,{hop=1024,voice=false}={}){
  const down=sampleRate>=32000?2:1,sr=sampleRate/down;
  const nyq=Math.min(sr/2,11000),lo=40;
  const edges=Array.from({length:BANDS+1},(_,i)=>lo*Math.pow(nyq/lo,i/BANDS));
  const binHz=sr/FRAME,bandOf=new Int16Array(FRAME/2).fill(-1),pcOf=new Int8Array(FRAME/2).fill(-1);
  for(let k=1;k<FRAME/2;k++){
    const f=k*binHz;
    if(f>=lo&&f<nyq){let b=0;while(b<BANDS-1&&edges[b+1]<=f)b++;bandOf[k]=b;}
    if(f>=180&&f<=4200)pcOf[k]=((Math.round(12*Math.log2(f/440))+9)%12+12)%12;
  }
  const buf=new Float32Array(FRAME*4);let fill=0,odd=null,made=0,prevLog=null;
  const frames=[];
  // For voices: a mel filter bank for MFCCs, the usual compact description of a voice's timbre.
  const MEL=26,melOf=f=>2595*Math.log10(1+f/700),hzOf=m=>700*(10**(m/2595)-1);
  const mpts=Array.from({length:MEL+2},(_,i)=>hzOf(melOf(80)+(melOf(Math.min(7600,sr/2-1))-melOf(80))*i/(MEL+1)));
  const fbank=voice?Array.from({length:MEL},(_,m)=>{const w=[];for(let k=1;k<FRAME/2;k++){const f=k*binHz,a=mpts[m],c=mpts[m+1],d=mpts[m+2];
    const g=f<=a||f>=d?0:f<=c?(f-a)/(c-a):(d-f)/(d-c);if(g>0)w.push([k,g]);}return w;}):null;
  function frameAt(frame){
    const mag=magnitudes(frame);
    let power=0,cw=0,cs=0,low=0,mid=0,high=0,flux=0;
    const chroma=new Float32Array(12),bands=new Float32Array(BANDS),counts=new Uint16Array(BANDS);
    const logm=new Float32Array(mag.length);
    for(let k=1;k<mag.length;k++){
      const m=mag[k],p=m*m,f=k*binHz;
      power+=p;cw+=f*m;cs+=m;
      if(f<250)low+=p;else if(f<2000)mid+=p;else high+=p;
      if(bandOf[k]>=0){bands[bandOf[k]]+=p;counts[bandOf[k]]++;}
      if(pcOf[k]>=0)chroma[pcOf[k]]+=m;
      logm[k]=Math.log1p(m*100);
      if(prevLog&&f<8000){const dx=logm[k]-prevLog[k];if(dx>0)flux+=dx;}
    }
    prevLog=logm;
    let rms=0;for(let i=0;i<frame.length;i++)rms+=frame[i]*frame[i];rms=Math.sqrt(rms/frame.length);
    for(let b=0;b<BANDS;b++)bands[b]=10*Math.log10((counts[b]?bands[b]/counts[b]:0)+1e-12);
    // Narrow low bands can hold no FFT bin; borrow the neighbour so the picture has no stripes.
    for(let b=1;b<BANDS;b++)if(!counts[b])bands[b]=bands[b-1];
    const cTot=chroma.reduce((s,x)=>s+x,0)||1;for(let i=0;i<12;i++)chroma[i]/=cTot;
    const tot=low+mid+high||1;
    const out={t:made*hop/sr,rms,db:dbOf(rms),centroid:cs?cw/cs:0,flux,chroma,bands,low:low/tot,mid:mid/tot,high:high/tot,f0:0,clarity:0};
    if(voice&&out.db>-55){
      const p=pitch(frame,sr);out.f0=p.f0;out.clarity=p.clarity;
      const e=fbank.map(w=>Math.log(w.reduce((t,[k,g])=>t+mag[k]*mag[k]*g,0)+1e-10));
      out.mfcc=Array.from({length:13},(_,c)=>e.reduce((t,x,m)=>t+x*Math.cos(Math.PI*c*(m+0.5)/MEL),0));
    }
    made++;
    return out;
  }
  function push(samples){
    const fresh=[];
    let i=0;
    if(down===2&&odd!==null&&samples.length){buf[fill++]=(odd+samples[0])/2;odd=null;i=1;}
    for(;i<samples.length;i+=down){
      if(down===2){if(i+1>=samples.length){odd=samples[i];break;}buf[fill++]=(samples[i]+samples[i+1])/2;}
      else buf[fill++]=samples[i];
      if(fill===buf.length)fill=drain(fresh);
    }
    fill=drain(fresh);
    frames.push(...fresh);
    return fresh;
  }
  function drain(fresh){
    let start=0;
    while(fill-start>=FRAME){fresh.push(frameAt(buf.subarray(start,start+FRAME)));start+=hop;}
    buf.copyWithin(0,start,fill);
    return fill-start;
  }
  return {sr,hop,push,frames,get seconds(){return made*hop/sr;}};
}

// ---------- song-level reads ----------
function corr(a,b){const ma=mean(a),mb=mean(b);let n=0,da=0,db=0;for(let i=0;i<a.length;i++){const x=a[i]-ma,y=b[i]-mb;n+=x*y;da+=x*x;db+=y*y;}return da&&db?n/Math.sqrt(da*db):0;}
export function keyOf(chroma){
  const scores=[];
  for(let r=0;r<12;r++){
    const rot=Array.from({length:12},(_,i)=>chroma[(i+r)%12]);
    scores.push({tonic:r,mode:'major',r:corr(rot,MAJOR)},{tonic:r,mode:'minor',r:corr(rot,MINOR)});
  }
  scores.sort((a,b)=>b.r-a.r);
  const best=scores[0],next=scores.find(s=>s.tonic!==best.tonic||s.mode!==best.mode);
  return {...best,name:PC[best.tonic]+' '+best.mode,clarity:best.r-(next?.r??0)};
}
export const keyName=k=>k?PC[k.tonic]+' '+k.mode:'';
// How close a stretch sits to the song's home chord. 1 is home, 0 is far away.
function homeness(chroma,key){
  const third=key.mode==='major'?4:3,triad=new Array(12).fill(0);
  triad[key.tonic]=1;triad[(key.tonic+third)%12]=0.8;triad[(key.tonic+7)%12]=0.9;
  return clamp((corr(Array.from(chroma),triad)+0.2)/1.1);
}
export function onsets(frames,sr,hop){
  const flux=frames.map(f=>f.flux),out=[],w=Math.max(4,Math.round(0.5*sr/hop));
  for(let i=1;i<flux.length-1;i++){
    const win=flux.slice(Math.max(0,i-w),i+w+1),m=mean(win),sd=Math.sqrt(mean(win.map(x=>(x-m)**2)));
    if(flux[i]>flux[i-1]&&flux[i]>=flux[i+1]&&flux[i]>m+1.2*sd&&flux[i]>0.5&&(!out.length||frames[i].t-out.at(-1)>0.08))out.push(frames[i].t);
  }
  return out;
}
export function tempo(frames,sr,hop){
  if(frames.length<60)return {bpm:0,confidence:0};
  const f=frames.map(x=>x.flux),m=mean(f),env=f.map(x=>Math.max(0,x-m));
  const fps=sr/hop;let best={bpm:0,score:-1},zero=env.reduce((s,x)=>s+x*x,0)||1;
  for(let lag=Math.floor(fps*60/200);lag<=Math.ceil(fps*60/60);lag++){
    let s=0;for(let i=lag;i<env.length;i++)s+=env[i]*env[i-lag];
    const bpm=60*fps/lag,w=Math.exp(-0.5*(Math.log2(bpm/120)/0.9)**2),score=s*w/(env.length-lag);
    if(score>best.score)best={bpm,score,raw:s/(env.length-lag)};
  }
  return {bpm:Math.round(best.bpm),confidence:clamp(best.raw/(zero/env.length))};
}

// ---------- words for numbers ----------
export function loudWord(db,ref){
  if(db<-50)return 'silent';
  const d=db-ref;
  return d<-12?'hushed':d<-5?'softer':d<3?'steady':'big';
}
export const brightWord=c=>c<900?'dark':c<1800?'warm':c<3200?'bright':'glassy';
export const busyWord=r=>r<1?'sparse':r<3?'moving':r<6?'busy':'dense';
export const tensionWord=h=>h>0.7?'home':h>0.5?'leaning':h>0.3?'tense':'far from home';
function balanceWord(s){return s.low>0.6?'bass-heavy':s.high>0.3?'airy':s.mid>0.6?'mid-forward':'balanced';}

// ---------- the listener: slices and moments, built only from what came before ----------
// So the same code works live (wakes as it happens) and on a whole file.
export function createListener({sr,hop,sliceSec=4,cap=3,minGap=20,threshold=0.6}={}){
  const per=Math.max(1,Math.round(sliceSec*sr/hop));
  const slices=[],moments=[],wakes=[];let pending=[],lastOnset=-1,quiet=false,song=null;
  const keyChroma=new Float64Array(12);
  function sliceOf(fr){
    const ch=new Float32Array(12);for(const f of fr)for(let i=0;i<12;i++)ch[i]+=f.chroma[i]*f.rms;
    const s=ch.reduce((a,x)=>a+x,0)||1;for(let i=0;i<12;i++)ch[i]/=s;
    const rms=Math.sqrt(mean(fr.map(f=>f.rms*f.rms)));
    const t0=fr[0].t,t1=fr.at(-1).t+hop/sr;
    // Onsets inside this slice, found against a local threshold.
    const flux=fr.map(f=>f.flux),m=mean(flux),sd=Math.sqrt(mean(flux.map(x=>(x-m)**2)));
    let hits=0;for(let i=1;i<fr.length-1;i++)if(flux[i]>flux[i-1]&&flux[i]>=flux[i+1]&&flux[i]>m+1.0*sd&&flux[i]>0.5&&fr[i].t-lastOnset>0.08){hits++;lastOnset=fr[i].t;}
    // A break: a quarter second or more that drops well below the rest of the slice (a stop, a held breath).
    const w=Math.max(2,Math.round(0.25*sr/hop)),dbs=fr.map(f=>f.db),mid=median(dbs);let gap=null;
    for(let i=0;i+w<=fr.length;i++){const d=mean(dbs.slice(i,i+w));if(mid-d>=12&&(!gap||d<gap.db))gap={t:fr[i].t,db:d};}
    // The floor falling away: the bass and kick drop out while other things go on, or everything holds still.
    const lows=fr.map(f=>f.low),lowMid=median(lows),fm=median(flux),w2=Math.max(3,Math.round(0.6*sr/hop));let out=null;
    for(let i=0;i+w2<=fr.length&&!out;i++){
      if(lowMid>=0.15&&Math.max(...lows.slice(i,i+w2))<0.05&&mean(dbs.slice(i,i+w2))<=mid-3)out={t:fr[i].t,kind:'bass'};
      else if(fm>5&&mean(flux.slice(i,i+w2))<fm*0.1&&mean(dbs.slice(i,i+w2))>-50)out={t:fr[i].t,kind:'hold'};
    }
    return {t0,t1,db:dbOf(rms),centroid:median(fr.map(f=>f.centroid)),rate:hits/(t1-t0),chroma:ch,gap,out,
      low:mean(fr.map(f=>f.low)),mid:mean(fr.map(f=>f.mid)),high:mean(fr.map(f=>f.high))};
  }
  function addMoment(m){
    moments.push(m);
    const last=wakes.at(-1);
    if(m.strength>=threshold&&wakes.length<cap&&(!last||m.t-last.t>=minGap)){m.wake=true;wakes.push(m);}
    return m;
  }
  function look(s){
    let found=[];const i=slices.length-1,prev=slices.slice(Math.max(0,i-2),i),loud=slices.filter(x=>x.db>-50).map(x=>x.db);
    // The song's body: louder than most of it, so quiet intros read as quiet.
    const ref=loud.length>2?pct(loud,0.7):s.db;
    s.ref=ref;
    for(let k=0;k<12;k++)keyChroma[k]+=s.chroma[k]*Math.max(0,s.db+60);
    song=keyOf(Array.from(keyChroma));
    s.home=homeness(s.chroma,song);
    // Quiet and coming back.
    const before=slices[i-1];
    if(!quiet&&i>0&&(s.db<-50||(s.db<ref-20&&before.db-s.db>=10))){
      found.push({t:s.t0,kind:'quiet',strength:0.6,text:'the music goes quiet'});
      quiet=s.db;
    }else if(quiet!==false&&s.db<quiet+10){
      // still quiet
    }else if(quiet!==false){
      quiet=false;
      found.push({t:s.t0,kind:'return',strength:0.7,text:'sound comes back in, '+loudWord(s.db,ref)});
    }else if(prev.length){
      // A drop: a jump in loudness, most of all after a build.
      const jump=s.db-mean(prev.map(p=>p.db)),lowJump=s.low-mean(prev.map(p=>p.low));
      const build=i>=3&&slices.slice(i-3,i).every((p,j,a)=>j===0||p.db>=a[j-1].db+0.5);
      const sudden=s.db-before.db;
      if(jump>=6&&sudden>=6){
        found.push({t:s.t0,kind:'drop',strength:clamp(jump/12+(build?0.25:0)+Math.max(0,lowJump)),
          text:(lowJump>0.08?'the beat drops':'everything lifts')+' (+'+Math.round(jump)+' dB'+(build?', after a build':'')+')'});
      }else if(i>=2&&sudden>=2&&before.db>=slices[i-2].db+2)found.push({t:s.t0,kind:'build',strength:0.35,text:'it’s building'});
      else if(jump>=4&&sudden>=3)found.push({t:s.t0,kind:'lift',strength:0.4,text:'it lifts (+'+Math.round(jump)+' dB)'});
      else if(jump<=-8)found.push({t:s.t0,kind:'fall',strength:0.5,text:'it pulls back ('+Math.round(jump)+' dB)'});
    }
    // Key change: the last three slices settle somewhere new, clearly, after three that agreed with each other.
    if(i>=5){
      const sum=a=>{const c=new Array(12).fill(0);for(const x of a)for(let k=0;k<12;k++)c[k]+=x.chroma[k];return c;};
      const before=keyOf(sum(slices.slice(i-5,i-2))),now=keyOf(sum(slices.slice(i-2,i+1)));
      const lastKey=moments.filter(m=>m.kind==='key').at(-1);
      if(before.clarity>0.06&&now.clarity>0.06&&keyName(before)!==keyName(now)&&(!lastKey||s.t0-lastKey.t>20)&&!(lastKey&&lastKey.to===keyName(now))){
        // Relative major/minor share the same notes; call that a mood turn, not a key change.
        const relative=(before.mode!==now.mode)&&((before.mode==='major'?(before.tonic+9)%12:(before.tonic+3)%12)===now.tonic);
        found.push({t:slices[i-2].t0,kind:'key',to:keyName(now),strength:relative?0.45:0.7,
          text:relative?'the mood turns from '+keyName(before)+' toward '+keyName(now):'the key moves from '+keyName(before)+' to '+keyName(now)});
      }
    }
    // A section coming back, like a chorus: these two slices look like two earlier ones, at least 16 s back.
    if(i>=1&&s.db>=ref-3){
      const vec=(a,b)=>[...a.chroma.map((x,k)=>x+b.chroma[k]),(a.low+b.low),(a.high+b.high)*2,(a.db+b.db)/40];
      const here=vec(slices[i-1],s);let match=null;
      const cosOf=(x,y)=>{let n=0,a=0,b=0;for(let k=0;k<x.length;k++){n+=x[k]*y[k];a+=x[k]**2;b+=y[k]**2;}return n/Math.sqrt(a*b||1);};
      // Only a return after a change counts: a dense mix where everything sounds alike is not a chorus.
      const turned=i>=3&&cosOf(here,vec(slices[i-3],slices[i-2]))<0.97;
      for(let j=1;j<i-1;j++){
        if(s.t0-slices[j].t0<16)break;
        const there=vec(slices[j-1],slices[j]);
        let n=0,a=0,b=0;for(let k=0;k<here.length;k++){n+=here[k]*there[k];a+=here[k]**2;b+=there[k]**2;}
        const cos=n/Math.sqrt(a*b||1);
        if(turned&&cos>0.99&&(!match||cos>match.cos))match={cos,t:slices[j-1].t0};
      }
      const lastRet=moments.filter(m=>m.kind==='again').at(-1);
      if(match&&(!lastRet||s.t0-lastRet.t>16)){
        const seen=moments.filter(m=>m.kind==='again').length;
        found.push({t:slices[i-1].t0,kind:'again',from:match.t,strength:seen?0.4:0.65,text:'the part from '+clock(match.t)+' comes back'+(seen?'':' (a chorus?)')});
      }
    }
    for(const m of found)addMoment(m);
    s.moments=found;
    return found;
  }
  function feed(frames){
    const out=[];
    for(const f of frames){
      pending.push(f);
      if(pending.length>=per){const s=sliceOf(pending);pending=[];slices.push(s);out.push(...look(s));}
    }
    return out;
  }
  function flush(){
    if(pending.length>=Math.max(2,per/3)){const s=sliceOf(pending);slices.push(s);look(s);}
    pending=[];
  }
  return {feed,flush,slices,moments,wakes,get key(){return song;},get cap(){return cap;}};
}

// ---------- whole-file analysis ----------
export function analyzeSamples(samples,sampleRate,opts={}){
  const a=createAnalyzer(sampleRate,{hop:opts.hop||1024});
  const step=65536;for(let i=0;i<samples.length;i+=step)a.push(samples.subarray(i,i+step));
  const l=createListener({sr:a.sr,hop:a.hop,...opts});
  l.feed(a.frames);l.flush();
  const beat=tempo(a.frames,a.sr,a.hop);
  return {frames:a.frames,sr:a.sr,hop:a.hop,duration:samples.length/sampleRate,slices:l.slices,moments:l.moments,wakes:l.wakes,key:l.key,tempo:beat,onsets:onsets(a.frames,a.sr,a.hop)};
}

// ---------- the feel stream, as the companion reads it ----------
export function sliceLine(s){
  const parts=[clock(s.t0),loudWord(s.db,s.ref??s.db)+' '+Math.round(s.db)+'dB',brightWord(s.centroid),busyWord(s.rate),balanceWord(s),tensionWord(s.home??0.5)];
  if(s.gap&&s.t0>0&&s.db>-50)parts.push('a break at '+clock(s.gap.t));
  if(s.out&&s.t0>0&&s.db>-50)parts.push(s.out.kind==='bass'?'the bass drops out at '+clock(s.out.t):'everything holds still at '+clock(s.out.t));
  const ms=(s.moments||[]).map(m=>'★ '+m.text);
  return parts.join(' · ')+(ms.length?'  '+ms.join('; '):'');
}
// Lyrics: plain text, or lines starting with [m:ss] so they land on the music they go with.
export function parseLyrics(text=''){
  const lines=String(text).split(/\r?\n/).map(l=>l.trim()).filter(Boolean);
  const timed=[];let plain=[];
  for(const l of lines){
    const m=/^\[(\d{1,2}):(\d{2})(?:\.\d+)?\]\s*(.*)$/.exec(l);
    if(m)timed.push({t:+m[1]*60+ +m[2],text:m[3]});else plain.push(l);
  }
  return {timed,plain};
}
export function songPacket(r,{title='',lyrics='',source='a song'}={}){
  const {timed,plain}=parseLyrics(lyrics);
  const loud=r.slices.filter(s=>s.db>-50).map(s=>s.db);
  const head=['[Ears · '+(title?'“'+title+'” · ':'')+source+' · '+clock(r.duration)+' long]',
    'Measured on '+who.human+'’s device, not heard as audio. Tempo about '+(r.tempo.bpm?r.tempo.bpm+' BPM'+(r.tempo.confidence<0.25?' (unsure)':''):'unclear')+
    ' · home key '+(r.key?r.key.name+(r.key.clarity<0.05?' (loose)':''):'unclear')+' · loudness range '+(loud.length?Math.round(pct(loud,0.1))+' to '+Math.round(pct(loud,0.95))+' dB':'—')+'.',
    'Each line is '+Math.round(r.slices[0]?.t1-r.slices[0]?.t0||4)+' seconds: time · loudness vs the song’s middle · brightness · how busy · bass/air balance · how close to the home chord. ★ marks a moment. The picture is the spectrogram: pitch up, time across, brightness is loudness; gold lines are moments.'];
  const lines=[];let li=0;
  // Live lines compare with what had been heard so far; the full timeline compares with the whole song.
  const body=loud.length?pct(loud,0.7):0;
  for(const s of r.slices){
    lines.push(sliceLine({...s,ref:body}));
    while(li<timed.length&&timed[li].t<s.t1){lines.push('    “'+timed[li].text+'”');li++;}
  }
  while(li<timed.length)lines.push('    “'+timed[li++].text+'”');
  const out=[...head,'',...lines];
  if(plain.length)out.push('','Lyrics (no timings given):',...plain);
  if(r.moments.length)out.push('','Moments: '+r.moments.filter(m=>m.strength>=0.45).map(m=>clock(m.t)+' '+m.text).join(' · '));
  return out.join('\n');
}
// What wakes the companion mid-song: one moment and the half minute that led into it.
export function momentPacket(m,slices,{title='',left=0}={}){
  const before=slices.filter(s=>s.t1<=m.t+4.01&&s.t0>=m.t-30);
  return ['[Ears · live moment'+(title?' in “'+title+'”':'')+' · '+clock(m.t)+']','★ '+m.text+'.','What led into it:',...before.map(sliceLine),
    left?'(Ears may wake you '+left+' more time'+(left===1?'':'s')+' this song; the full timeline comes at the end.)':'(No more wake-ups this song; the full timeline comes at the end.)'].join('\n');
}

// ---------- spectrogram picture (RGBA, no canvas needed) ----------
const MAGMA=[[0,0,4],[40,11,84],[101,21,110],[159,42,99],[212,72,66],[245,125,21],[250,193,39],[252,255,164]];
function colour(v){
  v=clamp(v)*(MAGMA.length-1);const i=Math.min(MAGMA.length-2,Math.floor(v)),f=v-i,a=MAGMA[i],b=MAGMA[i+1];
  return [a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f,a[2]+(b[2]-a[2])*f];
}
// Layout: spectrogram on top (low notes at the bottom), a loudness strip under it,
// grey ticks every 10 seconds, gold lines at moments. Labels are added by the page.
export function paintSpectrogram(frames,{width=1200,from=0,to=Infinity,marks=[],strip=36}={}){
  const sel=frames.filter(f=>f.t>=from&&f.t<to);
  const height=BANDS+strip,cols=Math.max(1,Math.min(width,sel.length)),data=new Uint8ClampedArray(cols*height*4);
  if(!sel.length)return {width:cols,height,data,from,to:from,cols:[]};
  const t0=sel[0].t,t1=sel.at(-1).t||t0+1,span=Math.max(1e-6,t1-t0);
  let peak=-200;for(const f of sel)for(const b of f.bands)if(b>peak)peak=b;
  const floor=peak-70;
  const colDb=[];
  for(let x=0;x<cols;x++){
    const a=Math.floor(x*sel.length/cols),b=Math.max(a+1,Math.floor((x+1)*sel.length/cols));
    const col=new Float32Array(BANDS).fill(-200);let db=-200;
    for(let j=a;j<b;j++){const f=sel[j];db=Math.max(db,f.db);for(let k=0;k<BANDS;k++)if(f.bands[k]>col[k])col[k]=f.bands[k];}
    colDb.push(db);
    for(let k=0;k<BANDS;k++){
      const y=BANDS-1-k,[r,g,bl]=colour((col[k]-floor)/70),p=(y*cols+x)*4;
      data[p]=r;data[p+1]=g;data[p+2]=bl;data[p+3]=255;
    }
  }
  // Loudness strip: a soft filled line, -60 dB at the bottom, 0 dB at the top.
  for(let x=0;x<cols;x++){
    const h=Math.round(clamp((colDb[x]+60)/60)*(strip-4));
    for(let y=0;y<strip;y++){
      const p=((BANDS+y)*cols+x)*4,on=strip-1-y<h;
      data[p]=on?120:16;data[p+1]=on?96:12;data[p+2]=on?140:22;data[p+3]=255;
    }
  }
  const xOf=t=>Math.round((t-t0)/span*(cols-1));
  const line=(x,c,every=1)=>{if(x<0||x>=cols)return;for(let y=0;y<height;y+=every){const p=(y*cols+x)*4;data[p]=c[0];data[p+1]=c[1];data[p+2]=c[2];}};
  for(let s=Math.ceil(t0/10)*10;s<=t1;s+=10)line(xOf(s),s%60?[90,90,100]:[170,170,180],s%60?3:2);
  for(const m of marks)if(m.t>=t0&&m.t<=t1){const x=xOf(m.t);line(x,[255,218,158]);line(x+1,[255,218,158]);}
  return {width:cols,height,data,t0,t1,xOf};
}

// ---------- voices ----------
// Phrases: stretches of voice separated by pauses of 0.3 s or more.
export function phrases(frames,{pause=0.3}={}){
  if(!frames.length)return [];
  const dbs=frames.map(f=>f.db),noise=pct(dbs,0.1),gate=Math.max(noise+8,-55);
  const out=[];let cur=null,lastOn=-1;
  for(const f of frames){
    const on=f.db>gate;
    if(on){if(!cur){cur={start:f.t,frames:[],gap:lastOn<0?0:f.t-lastOn};}cur.frames.push(f);lastOn=f.t;}
    else if(cur&&f.t-lastOn>=pause){out.push(cur);cur=null;}
  }
  if(cur)out.push(cur);
  // Each phrase keeps its frames (hidden from JSON) so a voice print can be made from it.
  return out.filter(p=>p.frames.length>=3).map(p=>Object.defineProperty(describePhrase(p,gate),'frames',{value:p.frames,enumerable:false}));
}
const semis=(a,b)=>12*Math.log2(a/b);
function describePhrase(p,gate){
  const fr=p.frames,v=fr.filter(f=>f.f0>0&&f.clarity>0.6),f0s=v.map(f=>f.f0);
  const end=fr.at(-1).t;
  // Syllable-ish beats: peaks in a smoothed loudness curve.
  const step=fr.length>1?fr[1].t-fr[0].t:0.01,w=Math.max(1,Math.round(0.035/step));
  const env=fr.map((f,i)=>mean(fr.slice(Math.max(0,i-w),i+w+1).map(x=>x.db)));
  let beats=0,times=[];for(let i=1;i<env.length-1;i++)if(env[i]>env[i-1]&&env[i]>=env[i+1]&&env[i]>gate+6&&(!times.length||fr[i].t-times.at(-1)>0.11)){beats++;times.push(fr[i].t);}
  // Pitch slope over the last half second, in semitones per second.
  let slope=0;
  const tail=v.filter(f=>f.t>=end-0.5);
  if(tail.length>=4){const ref=median(tail.map(f=>f.f0)),xs=tail.map(f=>f.t),ys=tail.map(f=>semis(f.f0,ref)),mx=mean(xs),my=mean(ys);
    let n=0,d=0;for(let i=0;i<xs.length;i++){n+=(xs[i]-mx)*(ys[i]-my);d+=(xs[i]-mx)**2;}slope=d?n/d:0;}
  // Laughter-like: several short voiced bursts in quick, regular succession.
  const gaps=times.slice(1).map((t,i)=>t-times[i]);
  // Depth: how far the loudness falls between bursts. Laughs go nearly silent between; speech does not.
  const dips=[];for(let k=1;k<times.length;k++){const a=fr.findIndex(f=>f.t===times[k-1]),b=fr.findIndex(f=>f.t===times[k]);if(a>=0&&b>a)dips.push(Math.min(env[a],env[b])-Math.min(...env.slice(a,b+1)));}
  const bursty=gaps.length>=3&&median(dips)>=12&&median(gaps)<0.28&&median(gaps)>0.12&&Math.sqrt(mean(gaps.map(g=>(g-mean(gaps))**2)))<0.07&&f0s.length&&median(f0s)>0;
  const dur=Math.max(0.05,end-p.start+0.05);
  return {start:p.start,end,gap:p.gap,f0:f0s.length?median(f0s):0,range:f0s.length>3?semis(pct(f0s,0.9),pct(f0s,0.1)):0,slope,
    db:median(fr.map(f=>f.db)),rate:beats/dur,breath:1-(v.length?mean(v.map(f=>f.clarity)):0)*(v.length/fr.length),
    bright:median(fr.map(f=>f.centroid)),laugh:Boolean(bursty)};
}
// Tone words are relative to the speaker’s own usual, built up as they talk.
export function toneWords(ph,base){
  const w=[];
  // A burst pattern alone could be emphatic speech; a laugh usually also lifts the pitch or the breath.
  if(ph.laugh&&((ph.f0&&base.f0&&semis(ph.f0,base.f0)>=2)||ph.breath>0.35))w.push('laughing?');
  if(ph.f0&&base.f0){const d=semis(ph.f0,base.f0);if(d>=5)w.push('much higher');else if(d>=2.5)w.push('higher');else if(d<=-2.5)w.push('lower');}
  if(ph.slope>=6)w.push('rising at the end');else if(ph.slope<=-6)w.push('falling at the end');
  if(ph.range>=9)w.push('lively');else if(ph.range&&ph.range<2.5&&ph.end-ph.start>1)w.push('flat');
  if(base.rate&&ph.rate){const r=ph.rate/base.rate;if(r>=1.3)w.push('faster');else if(r<=0.75)w.push('slower');}
  if(base.db){const d=ph.db-base.db;if(d<=-12)w.push('very soft');else if(d<=-5)w.push('softer');else if(d>=6)w.push('louder');}
  if(ph.breath>0.6)w.push('breathy');
  return w;
}
export function baseline(list){
  const ok=list.some(p=>!p.laugh)?list.filter(p=>!p.laugh):list;
  return {f0:median(ok.filter(p=>p.f0).map(p=>p.f0)),rate:median(ok.map(p=>p.rate)),db:median(ok.map(p=>p.db))};
}
// Words arrive from speech recognition a little after the phrase ends; each chunk joins
// the latest phrase that had ended by the time it arrived.
export function threadWords(list,words=[]){
  const out=list.map(p=>({...p,words:[]}));
  for(const w of words){
    let best=-1;for(let i=0;i<out.length;i++)if(out[i].start<=w.at+0.2)best=i;
    if(best>=0)out[best].words.push(w.text);
  }
  return out;
}
export function voicePacket(list,{speaker=who.human,words=[],usual='',also=''}={}){
  // Phrases marked who:'other' are someone else: no tone, no words, nothing about them.
  const base=baseline(list.filter(p=>!p.who||p.who==='me')),threaded=threadWords(list,words),lines=[];
  lines.push('[Ears · '+speaker+'’s voice · '+list.length+' phrase'+(list.length===1?'':'s')+' · words with how they were said]');
  lines.push('Their usual here: pitch about '+(base.f0?Math.round(base.f0)+' Hz':'—')+', '+(base.rate?base.rate.toFixed(1)+' beats/s':'—')+'. Tone words compare each phrase with that.');
  if(also)lines.push(also);
  if(usual)lines.push(usual);
  for(const p of threaded){
    if(p.gap>=0.8)lines.push('  [pause '+p.gap.toFixed(1)+'s]');
    if(p.who==='other'){lines.push(clock(p.start)+' (someone else talking)');continue;}
    if(p.who&&p.who!=='me'){lines.push(clock(p.start)+' '+p.who+': '+(p.words.length?'“'+p.words.join(' ').trim()+'”':'(talking)'));continue;}
    const said=p.words.length?'“'+p.words.join(' ').trim()+'”':'(voice, no words caught)';
    const tone=toneWords(p,base);
    lines.push(clock(p.start)+' '+said+(tone.length?' — '+tone.join(', '):''));
  }
  return lines.join('\n');
}
// One voice sample, measured for choosing a voice.
export function voiceProfile(frames){
  const list=phrases(frames),v=frames.filter(f=>f.f0>0&&f.clarity>0.6);
  const f0=median(v.map(f=>f.f0)),range=v.length>3?semis(pct(v.map(f=>f.f0),0.9),pct(v.map(f=>f.f0),0.1)):0;
  const on=frames.filter(f=>f.db>-50);
  const talk=list.reduce((s,p)=>s+(p.end-p.start),0)||1;
  return {f0,range,warmth:median(on.map(f=>f.centroid)),low:mean(on.map(f=>f.low)),breath:1-(v.length/Math.max(1,on.length))*mean(v.map(f=>f.clarity)),
    rate:list.reduce((s,p)=>s+p.rate*(p.end-p.start),0)/talk,pauses:list.filter(p=>p.gap>=0.4).length,dynamics:Math.sqrt(mean(on.map(f=>(f.db-mean(on.map(x=>x.db)))**2))),seconds:frames.at(-1)?.t||0};
}
export function describeVoice(p){
  const depth=!p.f0?'pitch unclear':p.f0<110?'deep':p.f0<150?'low':p.f0<200?'middle':p.f0<260?'higher':'high';
  const warm=p.warmth<1200?'dark and warm':p.warmth<2000?'warm':p.warmth<3000?'clear':'bright, thin';
  return [depth+(p.f0?' ('+Math.round(p.f0)+' Hz)':''),warm,p.range>=8?'expressive':p.range>=4?'some movement':'steady, even',p.breath>0.55?'breathy':'clean',p.rate>4.5?'quick':p.rate<2.5?'unhurried':'easy pace'].join(' · ');
}
export function voicesPacket(samples){
  const lines=['[Ears · '+samples.length+' voice sample'+(samples.length===1?'':'s')+' to compare · measured, not heard]',
    'For each: depth · warmth · pitch movement · breath · pace. Pictures are spectrograms of each sample in the same order.'];
  samples.forEach((s,i)=>lines.push((i+1)+'. '+s.name+' ('+clock(s.profile.seconds)+'): '+describeVoice(s.profile)+' · range '+s.profile.range.toFixed(1)+' semitones · '+s.profile.pauses+' pauses'));
  return lines.join('\n');
}

// ---------- cost ----------
// Rough counts so the person sees the price before sending. Pictures follow Anthropic’s guide (pixels/750).
export function estimate({text='',images=[]},{perMillion=3}={}){
  const t=Math.ceil(text.length/3.6),im=images.reduce((s,[w,h])=>s+Math.ceil(Math.min(w,1568)*Math.min(h,1568)/750),0);
  return {tokens:t+im,text:t,images:im,dollars:(t+im)*perMillion/1e6};
}

// ---------- voice focus: a rough voice-and-band split, done with plain arithmetic ----------
// Not a real separation like Demucs. It keeps what sits in the centre of a stereo mix (lead vocals
// are almost always mixed dead centre), keeps sounds that hold a pitch rather than hit (drums hit),
// and keeps the voice's range. What comes through is mostly voice, plus centred pads and leads.
// On a mono file only the last two steps can work.
function fftc(re,im,inverse=false){
  const n=re.length,{rev,cos,sin}=fftTables(n),sg=inverse?-1:1;
  for(let i=0;i<n;i++){const j=rev[i];if(j>i){let t=re[i];re[i]=re[j];re[j]=t;t=im[i];im[i]=im[j];im[j]=t;}}
  for(let size=2;size<=n;size<<=1){
    const half=size>>1,step=n/size;
    for(let i=0;i<n;i+=size)for(let j=0;j<half;j++){
      const k=j*step,a=i+j,b=a+half,c=cos[k],s=sg*sin[k];
      const tr=re[b]*c-im[b]*s,ti=re[b]*s+im[b]*c;
      re[b]=re[a]-tr;im[b]=im[a]-ti;re[a]+=tr;im[a]+=ti;
    }
  }
}
const med=(a)=>{const s=Float32Array.from(a).sort();return s[s.length>>1];};
export function voiceFocus(left,right,sampleRate,{low=120,high=5000,timeSpan=5,freqSpan=9}={}){
  const down=sampleRate>=32000?2:1,sr=sampleRate/down,len=Math.floor(left.length/down);
  const mid=new Float32Array(len),side=new Float32Array(len);
  for(let i=0;i<len;i++){
    let l=left[i*down],r=right?right[i*down]:l;
    if(down===2){l=(l+left[i*2+1])/2;r=right?(r+right[i*2+1])/2:l;}
    mid[i]=(l+r)/2;side[i]=(l-r)/2;
  }
  const N=2048,H=N/2,bins=N/2+1,win=new Float64Array(N);
  for(let i=0;i<N;i++)win[i]=Math.sin(Math.PI*(i+0.5)/N); // sine window twice: perfect overlap-add at 50%
  const count=Math.max(1,Math.floor((len-N)/H)+1);
  const reM=[],imM=[],magM=[],magS=[];
  for(let f=0;f<count;f++){
    const o=f*H,mr=new Float64Array(N),mi=new Float64Array(N),sr2=new Float64Array(N),si=new Float64Array(N);
    for(let i=0;i<N;i++){mr[i]=mid[o+i]*win[i];sr2[i]=side[o+i]*win[i];}
    fftc(mr,mi);fftc(sr2,si);
    const am=new Float32Array(bins),as=new Float32Array(bins);
    for(let k=0;k<bins;k++){am[k]=Math.hypot(mr[k],mi[k]);as[k]=Math.hypot(sr2[k],si[k]);}
    reM.push(Float32Array.from(mr.subarray(0,bins)));imM.push(Float32Array.from(mi.subarray(0,bins)));magM.push(am);magS.push(as);
  }
  const out=new Float32Array(len),hz=sr/N,ht=timeSpan>>1,hf=freqSpan>>1;
  for(let f=0;f<count;f++){
    const re=new Float64Array(N),im=new Float64Array(N),am=magM[f],as=magS[f];
    for(let k=0;k<bins;k++){
      const fr=k*hz;
      const band=fr<low?Math.max(0,1-(low-fr)/60):fr>high?Math.max(0,1-(fr-high)/1500):1;
      if(!band)continue;
      const centre=clamp((am[k]/(am[k]+as[k]+1e-9)-0.55)/0.35);
      if(!centre)continue;
      const tv=[],fv=[];
      for(let t=Math.max(0,f-ht);t<=Math.min(count-1,f+ht);t++)tv.push(magM[t][k]);
      for(let q=Math.max(0,k-hf);q<=Math.min(bins-1,k+hf);q++)fv.push(am[q]);
      const h=med(tv),p=med(fv),held=h*h/(h*h+p*p+1e-12);
      const g=band*centre*held;
      re[k]=reM[f][k]*g;im[k]=imM[f][k]*g;
      if(k>0&&k<N/2){re[N-k]=re[k];im[N-k]=-im[k];}
    }
    fftc(re,im,true);
    const o=f*H;for(let i=0;i<N;i++)out[o+i]+=re[i]/N*win[i];
  }
  return {samples:out,sampleRate:sr,stereo:Boolean(right)};
}

// A line every few seconds about the voice alone, from a voice-focus stem.
// held: notes sustained for a third of a second or more (singing); quick pitch with no holds reads as spoken.
export function voiceStream(frames,{slice=4}={}){
  const end=frames.at(-1)?.t||0,out=[];
  for(let t=0;t<end;t+=slice){
    const w=frames.filter(f=>f.t>=t&&f.t<t+slice),on=w.filter(f=>f.db>-45),v=on.filter(f=>f.f0>0&&f.clarity>0.6);
    let runs=0,cur=0,prev=0;
    for(const f of w){const ok=f.f0>0&&f.clarity>0.6;if(ok&&prev&&Math.abs(12*Math.log2(f.f0/prev))<0.5)cur++;else{if(cur*(w[1]?.t-w[0]?.t||0.01)>=0.33)runs++;cur=ok?1:0;}prev=ok?f.f0:0;}
    const voiced=w.length?v.length/w.length:0,db=median(on.map(f=>f.db));
    const kind=voiced<0.15?'little voice':runs>=2?'singing, held notes':voiced>0.4?'quick or spoken':'some voice';
    out.push({t,db,f0:median(v.map(f=>f.f0)),voiced,held:runs,kind});
  }
  return out;
}
export function voiceStreamText(rows){
  if(!rows.length)return '';
  const loud=rows.filter(r=>r.kind!=='little voice').map(r=>r.db),mid=median(loud);
  return ['','Voice, roughly separated from the band (centre of the mix, held pitches, voice range; centred synths can slip in):',
    ...rows.map(r=>clock(r.t)+' · '+r.kind+(r.kind==='little voice'?'':' · '+(r.db<mid-4?'quieter':r.db>mid+3?'louder':'even')+' · about '+Math.round(r.f0)+' Hz'))].join('\n');
}
