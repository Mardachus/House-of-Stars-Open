import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {nowLine,withTimes,partOfDay,sinceText,lastFromHer} from '../assets/house-time.js';
import {calendarWindow,eventLine,parseLookup,instructionsFor} from '../assets/house-fetch.js';
import {authUrl,calendarScopes} from '../assets/house-google.js';
import {buildPayload} from '../assets/house-chat.js';
import {PERSON} from '../assets/house-names.js';

const zone='Europe/Lisbon';
test('the clock: each time you write they get the day, your time, part of day and how long since you last wrote',()=>{
  const now=Date.parse('2026-12-31T03:40:00Z');// 3:40 AM in Lisbon
  const turns=[{role:'user',content:'night',at:'2026-12-30T18:40:00Z'},{role:'assistant',content:'mm',at:'2026-12-30T18:41:00Z'},{role:'user',content:'[App · free]',app:true,at:'2026-12-31T01:00:00Z'}];
  assert.equal(nowLine({now,turns,zone}),'[App · now] Thursday, Dec 31, 3:40 AM, Lisbon time · the small hours · 9 hours since '+PERSON+' last wrote');
  assert.doesNotMatch(nowLine({now,turns,zone:''}),/ time ·/,'no place named when no time zone is set');
  assert.match(nowLine({now,turns:[{role:'user',content:'old'}],zone}),/no time saved yet/);
  assert.deepEqual([3,8,14,19,23].map(partOfDay),['the small hours','morning','afternoon','evening','late night']);
  assert.equal(sinceText(30*1000),'just now');assert.equal(sinceText(3*24*3600000),'3 days');
  assert.equal(lastFromHer(turns),Date.parse('2026-12-30T18:40:00Z'),'app turns do not count as your writing');
  const marked=withTimes([{role:'user',content:'a',at:'2026-12-30T12:00:00Z'},{role:'assistant',content:'b',at:'2026-12-30T12:01:00Z'},{role:'user',content:'c',at:'2026-12-30T21:00:00Z'},{role:'user',content:'no time'}],{zone});
  assert.deepEqual(marked.map(t=>t.content),['a','b','[App · 9 hours later · Wednesday 9:00 PM]\nc','no time']);
  const p=buildPayload({model:'m',limit:256,turns,draft:'hi',sources:[],now});
  assert.match(p.messages.at(-1).content,/^hi\n\n\[App · now\] \w+day, /);
  assert.equal(buildPayload({model:'m',limit:256,turns:[],draft:'hi',sources:[]}).messages.at(-1).content,'hi','no clock line without a time');
  const chat=readFileSync(new URL('../assets/house-chat.js',import.meta.url),'utf8');
  assert.match(chat,/stampPair\(s\.turns\.slice\(-2\),sentAt\);/,'every sent message keeps its time');
});

test('the calendar: an optional read-only grant, and a lookup by day or words',()=>{
  assert.deepEqual(calendarScopes,['https://www.googleapis.com/auth/calendar.readonly']);
  const id='123456789-abcdefghijklmnop.apps.googleusercontent.com';
  assert.doesNotMatch(new URL(authUrl({clientId:id,redirectUri:'https://x/r',state:'s'})).searchParams.get('scope'),/calendar/);
  assert.match(new URL(authUrl({clientId:id,redirectUri:'https://x/r',state:'s',calendar:true})).searchParams.get('scope'),/calendar\.readonly/);
  assert.deepEqual(parseLookup('{"tool":"calendar","query":"today"}'),{tool:'calendar',query:'today',ref:'',page:1,part:1});
  assert.equal(parseLookup('{"tool":"calendar","query":""}'),null);
  const now=Date.now(),t=calendarWindow('today',now);
  assert.ok(t.from<=now&&now<t.to);assert.ok(Math.abs(t.to-t.from-24*3600000)<=3600000);
  assert.equal(calendarWindow('dentist',now).q,'dentist');
  assert.match(eventLine({title:'Dentist',start:'2027-01-05T14:00:00-04:00',end:'2027-01-05T15:00:00-04:00',calendar:'Home'}),/Jan\.? 5.*Dentist \(Home\)/);
  assert.match(instructionsFor({google:true,calendar:true}),/"tool":"calendar"/);
  assert.doesNotMatch(instructionsFor({google:true}),/"tool":"calendar"/);
  const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  assert.match(html,/https:\/\/www\.googleapis\.com\/calendar\/v3\//);
});
