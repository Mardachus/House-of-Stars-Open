// Test sounds for Ears, made from sine waves and noise. No recordings.
// Synthetic "song": soft pad intro, build, drop at 20s (kick 120bpm + bass + chords), silence 36-40, section returns 40-56, key moves up a tone at 56.
export function song(sr=44100){
  const len=72,out=new Float32Array(len*sr);
  const hz=n=>440*2**((n-69)/12);
  const chord=(t,root,amp)=>[0,4,7,12].reduce((s,i)=>s+Math.sin(2*Math.PI*hz(root+i)*t),0)*amp/4;
  let seed=1;const rnd=()=>((seed=seed*16807%2147483647)/2147483647)*2-1;
  for(let i=0;i<out.length;i++){
    const t=i/sr;let x=0;
    const root=t>=56?62:60;
    if(t<12)x=chord(t,root,0.05);
    else if(t<20){const g=(t-12)/8;x=chord(t,root,0.05+0.05*g)+rnd()*0.03*g;const b=(t%0.5);x+=Math.sin(2*Math.PI*55*b)*Math.exp(-b*20)*0.2*g;}
    else if(t<36||(t>=40&&t<72)){const b=t%0.5;x=Math.sin(2*Math.PI*(50+80*Math.exp(-b*30))*b)*Math.exp(-b*8)*0.6+Math.sin(2*Math.PI*hz(root-24)*t)*0.25+chord(t,root,0.2);
      const h=(t+0.25)%0.5;x+=rnd()*Math.exp(-h*60)*0.15;}
    out[i]=x*0.8;
  }
  return out;
}
// Synthetic voice: harmonic "vowels" with pitch moves and pauses, one laugh-like burst train.
export function voice(sr=48000){
  const parts=[[0.2,1.6,200,200,0.3],[2.4,3.6,200,260,0.3],[4.6,5.8,190,190,0.06],[6.6,7.6,330,330,0.3,'laugh'],[8.5,10,200,170,0.3]];
  const out=new Float32Array(11*sr);let ph=0;
  for(let i=0;i<out.length;i++){
    const t=i/sr;const p=parts.find(q=>t>=q[0]&&t<q[1]);
    if(!p){out[i]=0.0005*Math.sin(i);continue;}
    const u=(t-p[0])/(p[1]-p[0]),f=p[2]+(p[3]-p[2])*(u>0.6?(u-0.6)/0.4:0);
    ph+=2*Math.PI*f/sr;
    let env=Math.min(1,(t-p[0])*20,(p[1]-t)*20)*(0.3+0.7*Math.sin(2*Math.PI*2.25*t)**2);
    if(p[5]==='laugh'){const b=(t-p[0])%0.2;env=b<0.11?Math.sin(Math.PI*b/0.11):0.0;}
    let x=0;for(let h=1;h<=8;h++)x+=Math.sin(ph*h)/h;
    out[i]=x*env*p[4];
  }
  return out;
}
// A talker with its own timbre: vowel formants shape the harmonics, pitch wanders like speech.
export function talker({sr=24000,seconds=30,f0=210,formants=[[700,110],[1200,120],[2600,160]],tilt=1,seed=7,gaps=0.35}={}){
  const out=new Float32Array(Math.round(seconds*sr));let s=seed;const rnd=()=>((s=s*16807%2147483647)/2147483647);
  let t=0,ph=0;const vowels=[[0,0],[-200,300],[150,-250],[-300,-400],[100,500]];
  while(t<seconds-1){
    const len=0.8+rnd()*1.6,start=t,base=f0*(0.9+rnd()*0.2),v=vowels[Math.floor(rnd()*vowels.length)];
    for(let i=Math.round(start*sr);i<Math.min(out.length,Math.round((start+len)*sr));i++){
      const u=i/sr-start,f=base*(1+0.06*Math.sin(2*Math.PI*0.7*u+start)),env=Math.min(1,u*25,(len-u)*25)*(0.4+0.6*Math.sin(Math.PI*4*u)**2);
      ph+=2*Math.PI*f/sr;let x=0;
      for(let h=1;h*f<5000;h++){const hf=h*f;let g=0;formants.forEach(([fc,bw],j)=>{const c=fc+(j<2?v[j]:0);g+=1/(1+((hf-c)/bw)**2);});x+=Math.sin(ph*h)*(0.15+g)/h**tilt;}
      out[i]=x*env*0.15;
    }
    t+=len+gaps+rnd()*0.3;
  }
  return out;
}
