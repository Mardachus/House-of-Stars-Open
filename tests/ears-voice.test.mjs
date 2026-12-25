import test from 'node:test';
import assert from 'node:assert/strict';
import {createAnalyzer,phrases,voicePacket} from '../assets/ears-core.js';
import {phraseVector,enroll,isSamePerson,hearPeople,emptyLibrary,expire,sessionSummary,baseline,compareToUsual,createVoiceStore,describeStored,me,BASELINE_MIN} from '../assets/ears-voiceprint.js';
import {passphraseVault} from './helpers/vault.js';
import {talker} from './ears-synth.mjs';

const listen=o=>{const a=createAnalyzer(24000,{hop:256,voice:true});a.push(talker(o));return phrases(a.frames);};
const vecs=list=>list.map(p=>phraseVector(p.frames)).filter(Boolean);
const sam={seed:3},deep={seed:5,f0:110,formants:[[550,100],[1000,110],[2400,150]],tilt:1.2},girl={seed:6,f0:240,formants:[[850,120],[1500,130],[3000,170]],tilt:0.9};
const herPrint=enroll(vecs(listen(sam)));

test('a voice print is numbers, not sound, and tells my person from clearly different voices',()=>{
  assert.equal(herPrint.mean.length,25);assert.ok(!('samples' in herPrint));
  const rate=o=>{const v=vecs(listen(o));return v.filter(x=>isSamePerson(herPrint,x).match).length/v.length;};
  assert.ok(rate({seed:11})>=0.8,'the same person again');
  assert.ok(rate(deep)<=0.1,'a deep voice is someone else');
  assert.ok(rate(girl)<=0.2,'a higher, brighter voice is someone else');
  assert.throws(()=>enroll(vecs(listen(sam)).slice(0,3)),/more of your voice/);
});

test('the library names people, notes when they were last heard, and drops unnamed voices after a week',()=>{
  const lib=emptyLibrary();
  lib.people.push({id:'me',role:'me',name:'my person',print:herPrint,added:'2026-12-01T00:00:00Z',lastHeard:null});
  lib.people.push({id:'p1',role:'named',name:'Robin',print:enroll(vecs(listen({...girl,seed:21}))),added:'2026-12-01T00:00:00Z',lastHeard:'2026-12-19T15:00:00Z'});
  const talk=[...listen({seed:12,seconds:15}),...listen({...girl,seed:22,seconds:12}),...listen({...deep,seconds:30})];
  lib.holdUnknown=true;
  const now=new Date('2026-12-21T18:00:00Z');
  const {marked,named,held}=hearPeople(lib,talk,p=>phraseVector(p.frames),now);
  assert.ok(marked.filter(m=>m.who==='me').length>=4);
  assert.ok(marked.some(m=>m.who==='Robin'));
  assert.deepEqual(named,[{name:'Robin',last:'2026-12-19T15:00:00Z'}],'reports when they were last heard before today');
  assert.equal(lib.people.find(p=>p.id==='p1').lastHeard,now.toISOString());
  assert.equal(held,1,'the deep voice that kept talking is held');
  const v=lib.people.find(p=>p.role==='unnamed');assert.equal(v.name,'Voice 1');
  assert.equal(expire(lib,now.getTime()+6*864e5),0);
  assert.equal(expire(lib,now.getTime()+7.1*864e5),1,'gone after a week unnamed');
  const text=voicePacket(marked.map(m=>Object.assign(m.phrase,{who:m.who})),{words:[{text:'hi there',at:16},{text:'secret words',at:40}],also:'Also talking: Robin.'});
  assert.match(text,/Robin: /);assert.match(text,/\(someone else talking\)/);
  assert.doesNotMatch(text,/secret words/,'an unknown voice’s words are dropped');
});

test('the usual: nothing until five talks, then gentle words, never a diagnosis',()=>{
  const day=(rate,f0,db,range)=>({phrases:10,f0,range,rate,db,breath:0.1,pauses:0.3,laughs:0.05});
  const sessions=[1,2,3,4].map(i=>day(4+i*0.05,210,-20,6));
  assert.equal(baseline(sessions),null);
  sessions.push(day(4.1,208,-20.5,6.2));
  const base=baseline(sessions);assert.equal(base.sessions,BASELINE_MIN);
  assert.match(compareToUsual(day(3.2,190,-25,3.5),base).line,/more tired than their usual.*they know how they are/);
  assert.match(compareToUsual(day(5,240,-19,9),base).line,/brighter/);
  assert.equal(compareToUsual(day(4.1,209,-20,6),base).line,'');
  assert.ok(sessionSummary(listen({seed:13,seconds:20})).rate>0);
});

test('stored sealed on the device and in Supabase; delete removes both; nothing readable without the passphrase',async()=>{
  const records=new Map(),remote=new Map(),calls=[];
  const storage=()=>({getItem:k=>records.get(k)??null,setItem:(k,v)=>records.set(k,v),removeItem:k=>records.delete(k)});
  const rpc=async a=>{calls.push(a.op);if(a.op==='put'){remote.set(a.slot,a.sealed);return true;}if(a.op==='delete'){remote.delete(a.slot);return true;}if(a.op==='get')return remote.has(a.slot)?{sealed:remote.get(a.slot)}:null;};
  const vault=await passphraseVault('correct horse battery',{iterations:1000});
  const store=createVoiceStore({vault,rpc,storage});
  await store.load();
  await store.addPerson({role:'me',print:herPrint});
  await store.addPerson({name:'Robin',print:herPrint});
  assert.equal(records.size,1);assert.equal(remote.size,1);
  const sealed=[...remote.values()][0];
  assert.doesNotMatch(sealed,/Robin|Sam|mean/,'Supabase holds ciphertext only');
  records.clear();
  const again=createVoiceStore({vault,rpc,storage});await again.load();
  assert.deepEqual(again.data.people.map(p=>p.name),['my person','Robin'],'restored from the Supabase copy');
  assert.ok(me(again.data));
  assert.match(describeStored(again.data).map(l=>l.text).join('\n'),/Robin · learned .* · last heard not yet/);
  await again.remove('p1');assert.deepEqual(again.data.people.map(p=>p.name),['my person']);
  await again.forgetAll();
  assert.equal(records.size,0);assert.equal(remote.size,0);
  const other=createVoiceStore({vault:await passphraseVault('some other phrase',{iterations:1000}),rpc,storage});
  await store.save();await other.load();
  assert.equal(other.data.people.length,0,'another passphrase cannot read it');
});

test('the passphrase lock opens on another device with the same passphrase, and refuses a wrong one',async()=>{
  const a=await passphraseVault('a long passphrase',{iterations:1000}),b=await passphraseVault('a long passphrase',{iterations:1000});
  const sealed=await a.seal({core:'hello'},'slot');
  assert.match(sealed,/^e1\./);assert.doesNotMatch(sealed,/hello/);
  assert.deepEqual(await b.unseal(sealed,'slot'),{core:'hello'});
  await assert.rejects(b.unseal(sealed,'another slot'),/Wrong passphrase/);
  await assert.rejects((await passphraseVault('not the same one',{iterations:1000})).unseal(sealed,'slot'),/Wrong passphrase/);
  await assert.rejects(passphraseVault('short'),/at least 8/);
});
