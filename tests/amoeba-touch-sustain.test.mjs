// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus, Lumen and Aurelian
import test from 'node:test';
import assert from 'node:assert/strict';
import {sustainPlan,SUSTAIN,createSustain,describeTouch as _describe,classify as _classify,touchKinds as _kinds} from '../assets/amoeba-touch.js';
import {readFileSync as _read} from 'node:fs';
test('touch keeps answering until you let go: a sustained hum, purr or squeeze that fades on release, all low',()=>{
  for(const kind of ['hold','pet','squish','scritch','spread'])for(const mood of ['happy','calm','sleepy','grumpy','stressed']){
    const p=sustainPlan(kind,mood);assert.ok(p.f<=600&&p.partial<=1400,'stays far under the 1400 Hz cap');assert.ok(p.gain<=0.2);
  }
  assert.ok(sustainPlan('pet','calm').pulse>15,'a purr is a fast pulse');assert.ok(sustainPlan('hold','calm').pulse<2,'a hold is a slow heartbeat');
  // A fake audio context: start, follow the finger, stop with a fade.
  const made=[];class P{constructor(){this.value=0;}setValueAtTime(v){this.value=v;}linearRampToValueAtTime(v){this.value=v;}setTargetAtTime(v){this.value=v;}cancelScheduledValues(){}}
  class Ctx{constructor(){this.currentTime=0;this.destination={};}createGain(){return {gain:new P(),connect(){}};}createOscillator(){const o={type:'',frequency:new P(),connect(){},start(){},stop(t){o.stopped=t;}};made.push(o);return o;}}
  const bed=createSustain({Audio:Ctx});
  assert.ok(bed.start('hold','calm'));assert.ok(bed.on);bed.level(1);
  bed.stop();assert.equal(bed.on,false);assert.ok(made.slice(0,3).every(o=>o.stopped>0.3),'it fades out, then stops');
  const panel=_read(new URL('../assets/amoeba-panel.js',import.meta.url),'utf8');
  assert.match(panel,/clearInterval\(humTimer\);clearInterval\(buzzTimer\);bed\.stop\(\);/,'only letting go ends the sound');
  assert.doesNotMatch(panel.slice(panel.indexOf('function wireTouch'),panel.indexOf('// Draws the panel')),/setTimeout\(\(\)=>bed\.stop/,'no timer cuts it off');
});
test('more patterns, each told differently: quick taps, scritches, a long hold, two fingers spreading',()=>{
  assert.equal(_classify({mode:'scritch',ms:3000,moved:200}),'scritch');assert.equal(_classify({mode:'spread',ms:900,moved:0}),'spread');
  assert.equal(_kinds.taps,'tapped');
  assert.match(_describe({kind:'taps',count:4,where:'your middle'},0,{ago:false}),/4 quick taps on your middle, like drumming fingers/);
  assert.match(_describe({kind:'scritch',ms:6000,where:'your top edge'},0,{ago:false}),/scritches on your top edge, a finger rubbing small circles for 6 s/);
  assert.match(_describe({kind:'hold',ms:15000,where:'your middle'},0,{ago:false}),/a long, steady while/);
  assert.match(_describe({kind:'spread',ms:2500},0,{ago:false}),/spreading you open, stretching you for 3 s/);
});
