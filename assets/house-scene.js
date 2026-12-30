// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus and Aurelian
// 3D: they describe a small scene in plain lines, and the House builds it with three.js so you
// can spin and zoom it. The model never writes code: only these shapes and settings are read.
//
// [[scene]]
// sky #0b1020
// ground #2a2a3a 20
// light sun 5,10,5 #ffffff 1.2
// sphere 0,1,0 1 #e6c97a glow spin 0,30,0
// box 2,0.5,0 1,1,1 #8ecae6 rot 0,45,0
// stars 200
// [[/scene]]
import {PERSON} from './house-names.js';

export const MAX_OBJECTS=150;
const hex=v=>{const t=String(v||'').toLowerCase();return /^#[0-9a-f]{6}$/.test(t)?t:/^#[0-9a-f]{3}$/.test(t)?'#'+[...t.slice(1)].map(c=>c+c).join(''):null;};
const lim=(n,a,b)=>Math.min(b,Math.max(a,n));
const vec=(s,a=-50,b=50)=>{const m=String(s||'').split(',').map(Number);return m.length===3&&m.every(Number.isFinite)?m.map(x=>lim(x,a,b)):null;};
const vec2=(s,a,b)=>{const m=String(s||'').split(',').map(Number);return m.length===2&&m.every(Number.isFinite)?m.map(x=>lim(x,a,b)):null;};
const SHAPES={box:3,sphere:1,cylinder:2,cone:2,torus:2,capsule:2,ring:2};

export function parseSceneTags(input){
  const raw=String(input??'');let scene=null;
  const out=raw.replace(/\[\[\s*scene\s*\]\]([\s\S]{0,16000}?)\[\[\s*\/\s*scene\s*\]\]/gi,(_,body)=>{scene=parseScene(body);return '';});
  return {text:scene?out.replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim():raw,scene};
}
export function parseScene(body){
  const sc={sky:'#0b1020',fog:null,ground:null,lights:[],objects:[],stars:0,camera:[0,3,8]};
  for(const line of String(body||'').split('\n').map(l=>l.trim()).filter(Boolean)){
    const t=line.split(/\s+/),w=t[0].toLowerCase();
    if(w==='sky'&&hex(t[1]))sc.sky=hex(t[1]);
    else if(w==='fog'&&hex(t[1]))sc.fog=hex(t[1]);
    else if(w==='ground'&&hex(t[1]))sc.ground={color:hex(t[1]),size:lim(Number(t[2])||20,1,200)};
    else if(w==='stars')sc.stars=lim(Math.round(Number(t[1])||0),0,2000);
    else if(w==='camera'&&vec(t[1]))sc.camera=vec(t[1]);
    else if(w==='light'&&sc.lights.length<6){
      const kind=['ambient','sun','point'].includes(t[1])?t[1]:null;if(!kind)continue;
      const pos=kind==='ambient'?null:vec(t[2]);const rest=t.slice(kind==='ambient'?2:3);
      sc.lights.push({kind,...(pos?{pos}:{}),color:hex(rest.find(hex))||'#ffffff',intensity:lim(Number(rest.find(x=>!hex(x)&&Number.isFinite(Number(x))))||1,0,10)});
    }else if(w in SHAPES&&sc.objects.length<MAX_OBJECTS){
      const pos=vec(t[1]);if(!pos)continue;
      const n=SHAPES[w],dims=n===1?[lim(Number(t[2])||1,0.01,50)]:n===2?vec2(t[2],0.01,50):vec(t[2],0.01,50);
      if(!dims)continue;
      const o={shape:w,pos,dims,color:'#cccccc'};
      for(let i=3;i<t.length;i++){
        const a=t[i].toLowerCase();
        if(hex(a))o.color=hex(a);
        else if(a==='rot'&&vec(t[i+1],-360,360)){o.rot=vec(t[++i],-360,360);}
        else if(a==='spin'&&vec(t[i+1],-720,720)){o.spin=vec(t[++i],-720,720);}
        else if(a==='bob'&&Number.isFinite(Number(t[i+1]))){o.bob=lim(Number(t[++i]),0,10);}
        else if(a==='alpha'&&Number.isFinite(Number(t[i+1]))){o.alpha=lim(Number(t[++i]),0.05,1);}
        else if(a==='glow')o.glow=true;else if(a==='metal')o.metal=true;else if(a==='matte')o.matte=true;
      }
      sc.objects.push(o);
    }
  }
  return sc;
}
export const sceneInstructions='You can build a small 3D scene for '+PERSON+' to spin and zoom in the Studio. Write a [[scene]] block, one line each, units roughly in metres, y is up: "sky #hex", "fog #hex", "ground #hex size", "stars count", "camera x,y,z", "light ambient #hex strength", "light sun x,y,z #hex strength", "light point x,y,z #hex strength", and shapes "box x,y,z w,h,d", "sphere x,y,z r", "cylinder x,y,z r,h", "cone x,y,z r,h", "torus x,y,z r,thickness", "capsule x,y,z r,h", each followed by a #hex colour and any of "rot a,b,c" (degrees), "spin a,b,c" (degrees a second), "bob height", "glow", "metal", "matte", "alpha 0.5". End with [[/scene]]. Up to 150 shapes.';

// ---------- building it (browser, with three.js) ----------
export function buildScene(THREE,sc){
  const scene=new THREE.Scene();scene.background=new THREE.Color(sc.sky);
  if(sc.fog)scene.fog=new THREE.Fog(sc.fog,10,80);
  if(!sc.lights.length)sc={...sc,lights:[{kind:'ambient',color:'#ffffff',intensity:0.6},{kind:'sun',pos:[5,10,6],color:'#ffffff',intensity:1.2}]};
  for(const l of sc.lights){
    const light=l.kind==='ambient'?new THREE.AmbientLight(l.color,l.intensity):l.kind==='sun'?new THREE.DirectionalLight(l.color,l.intensity):new THREE.PointLight(l.color,l.intensity*20,0,2);
    if(l.pos)light.position.set(...l.pos);scene.add(light);
  }
  if(sc.ground){const g=new THREE.Mesh(new THREE.CircleGeometry(sc.ground.size,64),new THREE.MeshStandardMaterial({color:sc.ground.color,roughness:0.95}));g.rotation.x=-Math.PI/2;scene.add(g);}
  if(sc.stars){
    const pos=new Float32Array(sc.stars*3);for(let i=0;i<sc.stars;i++){const r=60+Math.random()*30,a=Math.random()*Math.PI*2,b=Math.acos(Math.random()*2-1);pos.set([r*Math.sin(b)*Math.cos(a),Math.abs(r*Math.cos(b)),r*Math.sin(b)*Math.sin(a)],i*3);}
    const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.BufferAttribute(pos,3));
    scene.add(new THREE.Points(geo,new THREE.PointsMaterial({color:'#ffffff',size:0.35})));
  }
  const moving=[],D=Math.PI/180;
  for(const o of sc.objects){
    const d=o.dims;
    const geo=o.shape==='box'?new THREE.BoxGeometry(...d):o.shape==='sphere'?new THREE.SphereGeometry(d[0],32,24):o.shape==='cylinder'?new THREE.CylinderGeometry(d[0],d[0],d[1],32)
      :o.shape==='cone'?new THREE.ConeGeometry(d[0],d[1],32):o.shape==='torus'?new THREE.TorusGeometry(d[0],d[1],16,48):o.shape==='capsule'?new THREE.CapsuleGeometry(d[0],d[1],8,16):new THREE.RingGeometry(d[0],d[0]+d[1],48);
    const mat=new THREE.MeshStandardMaterial({color:o.color,roughness:o.matte?1:o.metal?0.25:0.55,metalness:o.metal?0.9:0.05,
      ...(o.glow?{emissive:new THREE.Color(o.color),emissiveIntensity:0.8}:{}),...(o.alpha!=null?{transparent:true,opacity:o.alpha}:{})});
    const m=new THREE.Mesh(geo,mat);m.position.set(...o.pos);if(o.rot)m.rotation.set(o.rot[0]*D,o.rot[1]*D,o.rot[2]*D);
    scene.add(m);if(o.spin||o.bob)moving.push({m,spin:o.spin,bob:o.bob,y:o.pos[1]});
  }
  return {scene,camera:sc.camera,tick(dt,t){for(const v of moving){if(v.spin){v.m.rotation.x+=v.spin[0]*D*dt;v.m.rotation.y+=v.spin[1]*D*dt;v.m.rotation.z+=v.spin[2]*D*dt;}if(v.bob)v.m.position.y=v.y+Math.sin(t*1.6)*v.bob;}}};
}
