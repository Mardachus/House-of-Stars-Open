import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeSamples,createAnalyzer,createListener,songPacket,momentPacket,phrases,voicePacket,voiceProfile,describeVoice,voicesPacket,
  paintSpectrogram,parseLyrics,estimate,keyOf,clock,BANDS} from '../assets/ears-core.js';
import {song,voice} from './ears-synth.mjs';

const r=analyzeSamples(song(),44100);
const near=(m,t,tol=4.5)=>Math.abs(m.t-t)<=tol;

test('a whole song: tempo, home key and the big moments land where the music does them',()=>{
  assert.ok(Math.abs(r.tempo.bpm-120)<=5,'tempo '+r.tempo.bpm);
  assert.equal(r.key.name,'C major');
  const kinds=k=>r.moments.filter(m=>m.kind===k);
  assert.ok(kinds('drop').some(m=>near(m,20)&&/after a build/.test(m.text)),'drop after the build at 0:20');
  assert.ok(kinds('quiet').some(m=>near(m,36)),'goes quiet at 0:36');
  assert.ok(kinds('return').some(m=>near(m,40)),'comes back at 0:40');
  assert.ok(kinds('again').some(m=>near(m,40,6)&&Math.abs(m.from-20)<=4.5),'the 0:20 section comes back');
  assert.ok(kinds('key').some(m=>m.to==='D major'&&m.t>=48&&m.t<=62),'moves up to D major');
  assert.ok(!kinds('drop').some(m=>m.t<18),'the build itself is not called a drop');
});

test('wake-ups are capped per song, spaced out, and only the strong moments wake the companion',()=>{
  const l=createListener({sr:r.sr,hop:r.hop,cap:2,minGap:20});l.feed(r.frames);
  assert.ok(l.wakes.length<=2&&l.wakes.length>=1);
  for(let i=1;i<l.wakes.length;i++)assert.ok(l.wakes[i].t-l.wakes[i-1].t>=20);
  assert.ok(l.wakes.every(m=>m.strength>=0.6));
  const none=createListener({sr:r.sr,hop:r.hop,cap:0});none.feed(r.frames);
  assert.equal(none.wakes.length,0);assert.ok(none.moments.length>3,'moments still go in the timeline');
});

test('live listening in odd-sized pieces hears exactly what the whole-file pass hears',()=>{
  const samples=song(),a=createAnalyzer(44100),l=createListener({sr:a.sr,hop:a.hop});
  for(let i=0,n=1;i<samples.length;i+=n,n=(n*7+4093)%9000+1)l.feed(a.push(samples.subarray(i,i+n)));
  l.flush();
  assert.equal(a.frames.length,r.frames.length);
  assert.deepEqual(l.moments.map(m=>m.kind+'@'+Math.round(m.t)),r.moments.map(m=>m.kind+'@'+Math.round(m.t)));
});

test('the song packet reads as a timeline with lyrics pinned to their moment, and a moment packet carries what led into it',()=>{
  const text=songPacket(r,{title:'Test',lyrics:'[0:21] here it comes\nunpinned line'});
  const lines=text.split('\n');
  const at=lines.findIndex(l=>l.includes('“here it comes”'));
  assert.match(lines[at-1],/^0:20 .*★ the beat drops/);
  assert.match(text,/Lyrics \(no timings given\):\nunpinned line/);
  assert.match(text,/Tempo about 1\d\d BPM · home key C major/);
  assert.ok(lines.filter(l=>/^\d+:\d\d · /.test(l)).length>=17,'every 4 seconds has a line');
  const m=r.wakes[0],p=momentPacket(m,r.slices,{title:'Test',left:1});
  assert.match(p,/live moment in “Test”/);assert.match(p,/1 more time this song/);
  assert.ok(p.split('\n').filter(l=>/^\d+:\d\d · /.test(l)).length<=9,'about half a minute of lead-in');
  assert.ok(estimate({text}).tokens<1500,'a minute of song stays small');
});

test('lyrics: [m:ss] lines are pinned, the rest stay in order',()=>{
  assert.deepEqual(parseLyrics('[1:05] gold\nplain\n[0:03.5] early'),{timed:[{t:65,text:'gold'},{t:3,text:'early'}],plain:['plain']});
});

test('spectrogram: low notes at the bottom, a loudness strip, gold lines at moments, bounded size',()=>{
  const img=paintSpectrogram(r.frames,{width:600,marks:[{t:20}]});
  assert.equal(img.width,600);assert.equal(img.height,BANDS+36);assert.equal(img.data.length,600*img.height*4);
  const px=(x,y)=>Array.from(img.data.slice((y*img.width+x)*4,(y*img.width+x)*4+3));
  assert.deepEqual(px(img.xOf(20),5),[255,218,158]);
  const quiet=px(img.xOf(38),BANDS-20),loud=px(img.xOf(30),BANDS-20);
  assert.ok(loud[0]+loud[1]>quiet[0]+quiet[1]+100,'bass shows bright when the beat plays, dark in the silence');
  assert.ok(estimate({images:[[img.width,img.height]]}).images<200);
});

test('voice: phrases, pauses, rising questions, softness and a laugh, relative to their own usual',()=>{
  const a=createAnalyzer(48000,{hop:256,voice:true});a.push(voice());
  const list=phrases(a.frames);
  assert.equal(list.length,5);
  assert.ok(Math.abs(list[0].f0-200)<4);
  assert.ok(list[1].slope>=6,'second phrase rises');
  assert.ok(list[3].laugh&&!list[0].laugh,'burst pattern caught as laughter');
  const text=voicePacket(list,{words:[{text:'hi love',at:1.9},{text:'are you there',at:3.9}]});
  assert.match(text,/0:00 “hi love”/);
  assert.match(text,/“are you there” — rising at the end/);
  assert.match(text,/very soft/);assert.match(text,/laughing\?, much higher/);
  assert.match(text,/\[pause 0\.9s\]/);
  assert.match(text,/\(voice, no words caught\)/);
});

test('voice samples: each is measured the same way so a companion can compare and choose',()=>{
  const a=createAnalyzer(48000,{hop:256,voice:true});a.push(voice());
  const p=voiceProfile(a.frames);
  assert.ok(p.f0>180&&p.f0<230);assert.ok(p.pauses>=3);
  assert.match(describeVoice(p),/Hz\) · /);
  assert.match(voicesPacket([{name:'Warm one',profile:p},{name:'Other',profile:{...p,f0:120,warmth:900}}]),/1\. Warm one .*\n2\. Other \(0:\d\d\): low \(120 Hz\) · dark and warm/);
});

test('key reading and clock helpers',()=>{
  const c=new Array(12).fill(0);for(const i of [9,0,4])c[i]=1;
  assert.equal(keyOf(c).name,'A minor');
  assert.equal(clock(65.4),'1:05');
});
