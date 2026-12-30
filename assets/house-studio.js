// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus and Aurelian
// The Studio: one full-screen view for Paint and 3D, opened from a small button and closed in one tap.
// Nothing here talks to a model by itself: "Show them" hands the picture to the message box,
// and "Save" puts it in the gallery.
import {PAINT_SIZE,redraw,animatePaint,drawOp} from './house-paint.js';
import {buildScene} from './house-scene.js';
import {PERSON,SHORT} from './house-names.js';

const COLORS=['#111111','#ffffff','#e6c97a','#d6455d','#f2a7c3','#f29e4c','#5cb85c','#4a90d9','#8e6cc7','#8b5a2b'];

export function createStudio({doc=globalThis.document,onShow=()=>{},onSave=()=>{},onChange=()=>{}}={}){
  const paint={bg:'#14111c',ops:[]};let scene=null,queue=[],playing=false;
  let box=null,cv=null,ctx=null,tab='paint',view3d=null;
  const tool={color:'#e6c97a',size:8,erase:false};
  const el=(parent,tag,text,cls)=>{const e=doc.createElement(tag);if(text)e.textContent=text;if(cls)e.className=cls;parent.append(e);return e;};
  function close(){
    view3d?.stop();view3d=null;box?.remove();box=cv=ctx=null;
  }
  function open(which=tab){
    close();tab=which;
    box=doc.createElement('section');box.className='studio';box.setAttribute('role','dialog');box.setAttribute('aria-label','Studio');
    const top=el(box,'div','','studio-top');
    el(top,'button','🖌 Paint',tab==='paint'?'gold':'').onclick=()=>open('paint');
    el(top,'button','🧊 3D',tab==='3d'?'gold':'').onclick=()=>open('3d');
    el(top,'button','Close','studio-close').onclick=close;
    const stage=el(box,'div','','studio-stage');
    if(tab==='paint')paintView(stage);else sceneView(stage);
    doc.body.append(box);
  }
  // ---------- Paint ----------
  function paintView(stage){
    cv=el(stage,'canvas','','paint-canvas');
    const side=Math.min(globalThis.innerWidth||800,(globalThis.innerHeight||900)-190,900);
    const dpr=Math.min(2,globalThis.devicePixelRatio||1);
    cv.width=cv.height=Math.round(side*dpr);cv.style.width=cv.style.height=side+'px';
    ctx=cv.getContext('2d');redraw(ctx,cv,paint);
    let cur=null;
    const at=e=>{const r=cv.getBoundingClientRect();return [Math.round((e.clientX-r.left)/r.width*PAINT_SIZE),Math.round((e.clientY-r.top)/r.height*PAINT_SIZE)];};
    cv.onpointerdown=e=>{if(playing)return;cv.setPointerCapture?.(e.pointerId);cur={t:'line',pts:[at(e),at(e)],color:tool.erase?'erase':tool.color,size:tool.size,alpha:1,who:'person'};};
    cv.onpointermove=e=>{if(!cur)return;const p=at(e),l=cur.pts.at(-1);if(Math.hypot(p[0]-l[0],p[1]-l[1])<4)return;cur.pts.push(p);const k=cv.width/PAINT_SIZE;
      drawOp(ctx,cur.color==='erase'?{...cur,color:paint.bg,pts:cur.pts.slice(-2)}:{...cur,pts:cur.pts.slice(-2)},k);};
    cv.onpointerup=cv.onpointercancel=()=>{if(cur){cur.pts=cur.pts.slice(0,600);paint.ops.push(cur);cur=null;onChange(paint);}};
    const bar=el(stage,'div','','paint-tools');
    for(const c of COLORS){const b=el(bar,'button','','swatch');b.style.background=c;b.setAttribute('aria-label','Colour '+c);if(c===tool.color&&!tool.erase)b.className='swatch on';b.onclick=()=>{tool.color=c;tool.erase=false;open('paint');};}
    const pick=el(bar,'input','');pick.type='color';pick.value=tool.color;pick.oninput=()=>{tool.color=pick.value;tool.erase=false;};
    const size=el(bar,'input','');size.type='range';size.min='2';size.max='60';size.value=String(tool.size);size.setAttribute('aria-label','Brush size');size.oninput=()=>{tool.size=Number(size.value);};
    el(bar,'button',tool.erase?'Eraser on':'Eraser',tool.erase?'on':'').onclick=()=>{tool.erase=!tool.erase;open('paint');};
    el(bar,'button','Undo').onclick=()=>{if(playing)return;paint.ops.pop();redraw(ctx,cv,paint);onChange(paint);};
    el(bar,'button','Background').onclick=()=>{paint.bg=tool.color;redraw(ctx,cv,paint);onChange(paint);};
    el(bar,'button','Clear').onclick=()=>{if(playing||!globalThis.confirm?.('Clear the whole canvas?'))return;paint.ops=[];redraw(ctx,cv,paint);onChange(paint);};
    const act=el(stage,'div','','studio-actions');
    el(act,'button','Show '+SHORT,'gold').onclick=()=>{onShow(cv.toDataURL('image/png'),'paint',summary());close();};
    el(act,'button','Save to the gallery').onclick=()=>onSave(cv.toDataURL('image/png'),paint.ops.some(o=>o.who!=='person')?'Our painting':PERSON+'’s drawing','painting, drawing',paint.ops.some(o=>o.who!=='person')?'drawn':'person');
    if(queue.length)play();
  }
  function summary(){
    const mine=paint.ops.filter(o=>o.who==='person').length,his=paint.ops.length-mine;
    return 'The canvas has '+mine+(mine===1?' stroke':' strokes')+' by '+PERSON+' and '+his+' by you, on a '+paint.bg+' background.';
  }
  async function play(){
    if(playing||!ctx)return;playing=true;
    try{while(queue.length&&ctx){const batch=queue.shift();if(batch.clear)paint.ops=[];if(batch.bg)paint.bg=batch.bg;
      await animatePaint(ctx,cv,paint,batch.ops.map(o=>({...o,who:'resident'})),{stop:()=>!ctx});}}
    finally{playing=false;onChange(paint);}
  }
  // ---------- 3D ----------
  function sceneView(stage){
    if(!scene){el(stage,'p','Nothing built yet. Ask '+SHORT+' for a scene, like “make us a little lighthouse in 3D”, and it appears here to spin and zoom.','studio-empty');return;}
    const holder=el(stage,'div','','scene-view');
    el(stage,'small','Drag to spin, pinch or scroll to zoom.','studio-hint');
    const act=el(stage,'div','','studio-actions');
    const shot=()=>view3d?.snapshot()||'';
    el(act,'button','Show '+SHORT,'gold').onclick=()=>{const u=shot();if(u){onShow(u,'3d','A snapshot of the 3D scene you built.');close();}};
    el(act,'button','Save a snapshot to the gallery').onclick=()=>{const u=shot();if(u)onSave(u,SHORT+'’s 3D scene','3d, scene','drawn');};
    mount3d(holder).catch(e=>{holder.textContent='The 3D view could not start on this device: '+(e.message||'unknown error');});
  }
  async function mount3d(holder){
    const THREE=await import('./vendor/three/three.module.min.js');
    const {OrbitControls}=await import('./vendor/three/OrbitControls.js');
    if(!holder.isConnected&&box&&!box.contains(holder))return;
    const w=Math.min(globalThis.innerWidth||800,900),h=Math.max(260,(globalThis.innerHeight||900)-200);
    const renderer=new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});renderer.setPixelRatio(Math.min(2,globalThis.devicePixelRatio||1));renderer.setSize(w,h);
    holder.append(renderer.domElement);
    const built=buildScene(THREE,scene);
    const cam=new THREE.PerspectiveCamera(55,w/h,0.05,400);cam.position.set(...built.camera);
    const controls=new OrbitControls(cam,renderer.domElement);controls.enableDamping=true;controls.target.set(0,0.8,0);controls.update();
    const clock=new THREE.Clock();let on=true;
    const loop=()=>{if(!on)return;const dt=Math.min(0.05,clock.getDelta());built.tick(dt,clock.elapsedTime);controls.update();renderer.render(built.scene,cam);requestAnimationFrame(loop);};
    loop();
    view3d={stop(){on=false;controls.dispose();renderer.dispose();built.scene.traverse(o=>{o.geometry?.dispose?.();o.material?.dispose?.();});},snapshot(){renderer.render(built.scene,cam);return renderer.domElement.toDataURL('image/png');}};
  }
  return {
    open,close,
    get isOpen(){return Boolean(box);},
    get paint(){return paint;},get scene(){return scene;},
    restore({bg,ops}={}){if(typeof bg==='string')paint.bg=bg;if(Array.isArray(ops))paint.ops=ops.slice(-800);},
    // Their strokes wait until the Studio is open, then play while you watch.
    paintIn(p){if(!p||(!p.ops.length&&!p.bg&&!p.clear))return;queue.push(p);if(box&&tab==='paint')play();},
    sceneIn(sc){scene=sc;if(box&&tab==='3d')open('3d');},
    reset(){close();paint.bg='#14111c';paint.ops=[];scene=null;queue=[];}
  };
}
