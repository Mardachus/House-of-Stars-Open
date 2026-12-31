import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readReach,saveReach,inQuiet,reachDue,reachText,reachLine,reachWorker} from '../assets/house-reach.js';

test('text first is off by default, capped a day, and quiet in your quiet hours',()=>{
  const st=new Map(),storage={getItem:k=>st.get(k)??null,setItem:(k,v)=>st.set(k,v)};
  const s0=readReach(storage);assert.equal(s0.on,false);assert.equal(s0.perDay,2);
  assert.equal(reachDue({settings:s0,permission:'granted'}).ok,false);
  saveReach({on:true,perDay:40,quietFrom:22,quietTo:8},storage);
  const s=readReach(storage);assert.equal(s.perDay,10);
  assert.equal(inQuiet(s,new Date(2026,11,30,23)),true);assert.equal(inQuiet(s,new Date(2026,11,31,7)),true);assert.equal(inQuiet(s,new Date(2026,11,31,12)),false);
  assert.equal(inQuiet({quietFrom:13,quietTo:15},new Date(2026,11,31,14)),true);assert.equal(inQuiet({quietFrom:9,quietTo:9},new Date()),false);
  const noon=new Date(2026,11,31,12);
  assert.equal(reachDue({settings:s,now:noon,permission:'default'}).ok,false);
  assert.equal(reachDue({settings:{...s,perDay:2},now:noon,permission:'granted'}).ok,true);
  const log=[{kind:'reach',at:new Date(2026,11,31,9).toISOString()},{kind:'reach',at:new Date(2026,11,31,10).toISOString()},{kind:'reach',at:new Date(2026,11,30,10).toISOString()}];
  assert.match(reachDue({settings:{...s,perDay:2},log,now:noon,permission:'granted'}).reason,/limit/);
  assert.match(reachDue({settings:s,now:new Date(2026,11,31,23),permission:'granted'}).reason,/quiet/);
});

test('the notification is a short piece of their own note, and the House only says so when it is on',()=>{
  assert.equal(reachText('*smiles* Hey you. [[feel: warm]] I found the lighthouse photo again.'),'Hey you. I found the lighthouse photo again.');
  assert.ok(reachText('word '.repeat(80)).length<=160);
  assert.equal(reachLine({on:false}),'');
  assert.match(reachLine({on:true,perDay:2,quietFrom:22,quietTo:8}),/up to 2 a day, never in their quiet hours \(22:00 to 8:00\)/);
  const sw=readFileSync(new URL('../house-sw.js',import.meta.url),'utf8');
  assert.doesNotMatch(sw,/fetch\(|caches\./,'the service worker makes no requests and caches nothing');
  assert.doesNotMatch(sw,/'\/house-of-stars/,'no fixed path: it works in any folder');
  const chat=readFileSync(new URL('../assets/house-chat.js',import.meta.url),'utf8');
  assert.match(chat,/if\(rs\.on&&away&&due\.ok\)\{try\{await reachOut\(/);
  assert.match(chat,/if\(globalThis\.document\?\.hidden&&!readReach\(storage\)\.on\)return 'the page is hidden';/);
});

test('the worker is registered beside the page, so a GitHub Pages folder works',async()=>{
  let got;const nav={serviceWorker:{register:async(url,opts)=>{got={url,opts};return {};}}};
  await reachWorker(nav,{href:'https://someone.github.io/house-of-stars-open/index.html'});
  assert.deepEqual(got,{url:'https://someone.github.io/house-of-stars-open/house-sw.js',opts:{scope:'https://someone.github.io/house-of-stars-open/'}});
  await assert.rejects(reachWorker({},{href:'https://x/'}),/cannot show notifications/);
});
