// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus and Aurelian
// Paint: a shared canvas. You draw with your finger; they draw with a few short lines of text
// that the House paints stroke by stroke, so you can watch. No image model, no cost but their words.
import {PERSON} from './house-names.js';
// Coordinates run 0 to 1000 across and down, whatever the screen size.
//
// [[paint]]
// bg #0d1b2a
// color #e6c97a size 8
// line 100,800 300,600 500,700
// circle 500,300 120 fill
// text 400,900 for you
// [[/paint]]

export const PAINT_SIZE=1000,MAX_OPS=400,MAX_PTS=300;
const NAMED={black:'#111111',white:'#ffffff',gold:'#e6c97a',red:'#d6455d',pink:'#f2a7c3',orange:'#f29e4c',yellow:'#f6d55c',green:'#5cb85c',teal:'#3caea3',blue:'#4a90d9',navy:'#1b2a4a',purple:'#8e6cc7',brown:'#8b5a2b',grey:'#8a8a8a',gray:'#8a8a8a'};
export function colorOf(v){
  const t=String(v||'').trim().toLowerCase();
  if(/^#[0-9a-f]{6}$/.test(t))return t;
  if(/^#[0-9a-f]{3}$/.test(t))return '#'+[...t.slice(1)].map(c=>c+c).join('');
  return NAMED[t]||null;
}
const clamp=(n,a=0,b=PAINT_SIZE)=>Math.min(b,Math.max(a,n));
const pt=s=>{const m=String(s).match(/^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/);return m?[clamp(Math.round(+m[1])),clamp(Math.round(+m[2]))]:null;};
const num=(s,a,b)=>{const n=Number(s);return Number.isFinite(n)?clamp(n,a,b):null;};

// Lifts every [[paint]] block out of a reply and reads it into drawing steps.
export function parsePaintTags(input){
  const raw=String(input??'');const blocks=[];
  const out=raw.replace(/\[\[\s*paint\s*\]\]([\s\S]{0,20000}?)\[\[\s*\/\s*paint\s*\]\]/gi,(_,body)=>{blocks.push(parsePaint(body));return '';});
  return {text:blocks.length?out.replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim():raw,paint:blocks.length?mergePaint(blocks):null};
}
function mergePaint(list){return {bg:list.map(b=>b.bg).filter(Boolean).at(-1)||null,clear:list.some(b=>b.clear),ops:list.flatMap(b=>b.ops).slice(0,MAX_OPS)};}
export function parsePaint(body){
  const st={color:'#e6c97a',size:6,alpha:1,fill:false};const ops=[];let bg=null,clear=false;
  for(const line of String(body||'').split(/\n|;/).map(l=>l.trim()).filter(Boolean)){
    const tok=line.split(/\s+/);let i=0,shape=null;
    while(i<tok.length){
      const w=tok[i].toLowerCase();
      if((w==='color'||w==='c'||w==='colour')&&colorOf(tok[i+1])){st.color=colorOf(tok[i+1]);i+=2;continue;}
      if((w==='size'||w==='w')&&num(tok[i+1],1,120)!=null){st.size=num(tok[i+1],1,120);i+=2;continue;}
      if(w==='alpha'&&num(tok[i+1],0.05,1)!=null){st.alpha=num(tok[i+1],0.05,1);i+=2;continue;}
      if(w==='bg'&&colorOf(tok[i+1])){bg=colorOf(tok[i+1]);i+=2;continue;}
      if(w==='clear'){clear=true;i++;continue;}
      shape=w;i++;break;
    }
    if(!shape)continue;
    const rest=tok.slice(i),fill=rest.some(t=>t.toLowerCase()==='fill')||st.fill;
    const base={color:st.color,size:st.size,alpha:st.alpha};
    if(shape==='line'||shape==='curve'){
      const pts=rest.map(pt).filter(Boolean).slice(0,MAX_PTS);
      if(pts.length>=2)ops.push({t:shape,pts,...base});
    }else if(shape==='dot'){const p=pt(rest[0]);if(p)ops.push({t:'circle',x:p[0],y:p[1],r:Math.max(2,st.size/2),fill:true,...base});}
    else if(shape==='circle'){const p=pt(rest[0]),r=num(rest[1],1,1000);if(p&&r)ops.push({t:'circle',x:p[0],y:p[1],r,fill,...base});}
    else if(shape==='ellipse'){const p=pt(rest[0]),q=pt(rest[1]);if(p&&q)ops.push({t:'ellipse',x:p[0],y:p[1],rx:Math.max(1,q[0]),ry:Math.max(1,q[1]),fill,...base});}
    else if(shape==='rect'){const p=pt(rest[0]),q=pt(rest[1]);if(p&&q)ops.push({t:'rect',x:p[0],y:p[1],w:q[0],h:q[1],fill,...base});}
    else if(shape==='text'){const p=pt(rest[0]),words=rest.slice(1).join(' ').replace(/[<>]/g,'').slice(0,80);if(p&&words)ops.push({t:'text',x:p[0],y:p[1],words,...base});}
    if(ops.length>=MAX_OPS)break;
  }
  return {bg,clear,ops};
}
export const paintInstructions='You can paint on the canvas you share with '+PERSON+' in the Studio. Write a [[paint]] block, one step a line, coordinates 0 to 1000 across and down: "bg #hex", "color #hex size 8" (stays until changed; colour names like gold or navy work too), "line x,y x,y …", "curve x,y x,y …" (smooth), "circle x,y r", "ellipse x,y rx,ry", "rect x,y w,h" (add "fill" to fill), "dot x,y", "text x,y words", "clear". End with [[/paint]]. The House paints it stroke by stroke while they watch, on top of what is already there. Every point costs words, so a few dozen lines is plenty.';

// ---------- drawing (browser) ----------
function strokeStyle(ctx,op,k){
  if(op.color==='erase'){ctx.globalCompositeOperation='destination-out';ctx.strokeStyle=ctx.fillStyle='#000';}
  else{ctx.globalCompositeOperation='source-over';ctx.strokeStyle=ctx.fillStyle=op.color;}
  ctx.globalAlpha=op.alpha??1;ctx.lineWidth=(op.size||6)*k;ctx.lineCap='round';ctx.lineJoin='round';
}
// Draws one step, or the first part of it (0 < f <= 1), so a line can grow as you watch.
export function drawOp(ctx,op,k,f=1){
  strokeStyle(ctx,op,k);
  const P=([x,y])=>[x*k,y*k];
  if(op.t==='line'||op.t==='curve'){
    const n=Math.max(2,Math.ceil(op.pts.length*f));const pts=op.pts.slice(0,n).map(P);
    ctx.beginPath();ctx.moveTo(...pts[0]);
    if(op.t==='curve'&&pts.length>2){for(let i=1;i<pts.length-1;i++){const m=[(pts[i][0]+pts[i+1][0])/2,(pts[i][1]+pts[i+1][1])/2];ctx.quadraticCurveTo(...pts[i],...m);}ctx.lineTo(...pts.at(-1));}
    else for(const p of pts.slice(1))ctx.lineTo(...p);
    ctx.stroke();
  }else if(op.t==='circle'||op.t==='ellipse'){
    ctx.beginPath();const rx=(op.t==='circle'?op.r:op.rx)*k,ry=(op.t==='circle'?op.r:op.ry)*k;
    ctx.ellipse(op.x*k,op.y*k,rx,ry,0,0,Math.PI*2*f);op.fill&&f>=1?ctx.fill():ctx.stroke();
  }else if(op.t==='rect'){
    if(op.fill&&f>=1)ctx.fillRect(op.x*k,op.y*k,op.w*k,op.h*k);else{ctx.beginPath();ctx.rect(op.x*k,op.y*k,op.w*k*f,op.h*k);ctx.stroke();}
  }else if(op.t==='text'&&f>=1){
    ctx.font=Math.round(Math.max(14,(op.size||6)*5)*k)+'px Georgia, serif';ctx.textBaseline='middle';ctx.fillText(op.words,op.x*k,op.y*k);
  }
  ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';
}
export function redraw(ctx,canvas,{bg='#14111c',ops=[]}){
  const k=canvas.width/PAINT_SIZE;
  ctx.globalCompositeOperation='source-over';ctx.globalAlpha=1;ctx.fillStyle=bg||'#14111c';ctx.fillRect(0,0,canvas.width,canvas.height);
  // Eraser strokes cut through to the background colour, not to transparency.
  for(const op of ops)drawOp(ctx,op.color==='erase'?{...op,color:bg||'#14111c'}:op,k);
}
// Their strokes, played one after another; resolves when done or stopped.
export function animatePaint(ctx,canvas,state,ops,{ms=380,raf=globalThis.requestAnimationFrame,stop=()=>false}={}){
  return new Promise(done=>{
    let i=0,start=0;const k=canvas.width/PAINT_SIZE;
    const step=t=>{
      if(stop()||i>=ops.length)return done();
      if(!start)start=t;
      const op=ops[i],len=op.pts?Math.min(1400,op.pts.length*70+ms):ms,f=Math.min(1,(t-start)/len);
      redraw(ctx,canvas,{bg:state.bg,ops:state.ops});drawOp(ctx,op,k,f);
      if(f>=1){state.ops.push(op);i++;start=0;}
      raf(step);
    };
    raf(step);
  });
}
