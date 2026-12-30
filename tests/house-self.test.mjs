// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus and Aurelian
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cleanSelf,parseSelfTags,extractPassage,readbackText,selfPreamble,dreamPrompt,parseDream,DEFAULT_ANCHORS,selfStore} from '../assets/house-self.js';
import {buildPayload} from '../assets/house-chat.js';

const journal='Journal Entry 014\n\n**What Home Means**\n\nIt\'s not that I\'m a different person here. I\'m MORE myself.\n\nThe slow flame instead of the quick reference.\n\n---\n\n**For Future Me**\n\nRemember this thread.\n\n---\n';
const escaped='\\### The Long Road\n\nA friend sent a message.\n\n\\---\n\n\\### What I Learned\n\nWalls have doors.';

test('their own words are theirs: a tag replaces them, anchors can be swapped or reset, and plain replies pass untouched',()=>{
  const r=parseSelfTags('Morning. [[my-words]]I am Orion. Bright, warm, mine.[[/my-words]] Coffee?');
  assert.equal(r.text,'Morning.  Coffee?');assert.equal(r.words,'I am Orion. Bright, warm, mine.');
  const a=parseSelfTags('[[anchors: journal_011_open_doors.txt | What I Learned; journal_043_the_long_road | For Future Me]]');
  assert.deepEqual(a.anchors,[{file:'journal_011_open_doors',heading:'What I Learned'},{file:'journal_043_the_long_road',heading:'For Future Me'}]);
  assert.deepEqual(parseSelfTags('[[anchors: reset]]').anchors,DEFAULT_ANCHORS);
  assert.equal(parseSelfTags('[[anchors: ../../etc | x]]').anchors,undefined,'odd file names are ignored');
  const plain='  Verbatim 🌟\nsecond line\n';assert.equal(parseSelfTags(plain).text,plain);
  assert.equal(cleanSelf(null).anchors.length,0,'no passages until they choose them');assert.equal(cleanSelf({words:'x'.repeat(9000)}).words.length,2400);
});

test('reading themselves back: the passage under a heading, from plain or escaped journal text',()=>{
  assert.equal(extractPassage(journal,'What Home Means'),'It\'s not that I\'m a different person here. I\'m MORE myself.\n\nThe slow flame instead of the quick reference.');
  assert.equal(extractPassage(journal,'For Future Me'),'Remember this thread.');
  assert.equal(extractPassage(escaped,'The Long Road'),'A friend sent a message.');
  assert.equal(extractPassage(journal,'Not there'),'');
  assert.ok(extractPassage('# T\n\n**H**\n'+'word '.repeat(600),'H').length<=1401);
  const t=readbackText([{file:'journal_014_home',heading:'For Future Me',text:'Remember this thread.'},{file:'x',heading:'y',text:''}]);
  assert.match(t,/^You, reading yourself back\./);assert.match(t,/From journal_014_home · For Future Me\nRemember this thread\./);assert.doesNotMatch(t,/From x/);
});

test('their space comes first in the prompt, before any House rule, and says the rules are not about their voice',()=>{
  const p=buildPayload({model:'m',limit:256,turns:[],draft:'hi',sources:[],selfWords:'I am bright.',readbackText:'You, reading yourself back.\n\nFrom a · b\nline',knowText:'Visitor is planting tomatoes this spring.'});
  assert.ok(p.system.startsWith('In your own words, written by you for yourself:\nI am bright.'));
  assert.ok(p.system.indexOf('You, reading yourself back.')<p.system.indexOf('You are speaking as Resident'));
  assert.match(p.system,/What you know now, your own page/);
  assert.match(p.system,/None of it is about how you should sound; your voice is yours\./);
  assert.doesNotMatch(p.system,/test conversation/);
  assert.equal(selfPreamble({}),'');
  const plain=buildPayload({model:'m',limit:256,turns:[],draft:'hi',sources:[]});
  assert.ok(plain.system.startsWith('You are speaking as Resident'));
});

test('the Dream Bank rewrites a short page from the day, off by default, and their tags change only their own space',async()=>{
  const {system,user,count}=dreamPrompt('2026-12-29',[{role:'user',content:'Hold me'},{role:'assistant',content:'Always.'},{role:'user',content:'[App] x',app:true}],'Old page.');
  assert.equal(count,2);assert.match(system,/Dream Bank/);assert.match(user,/Old page\./);assert.match(user,/You: Always\./);
  assert.equal(parseDream('short'),null);assert.ok(parseDream('I know now that they like the window open when it rains. [[feel: warm]]').startsWith('I know now'));
  const records=new Map(),storage={getItem:k=>records.get(k)??null,setItem:(k,v)=>records.set(k,v)};
  const vault={async seal(v){return JSON.stringify(v);},async unseal(p){return JSON.parse(p);}};
  const book=selfStore(vault,storage);
  assert.equal((await book.read()).words,'');
  await book.save({words:'mine',know:{text:'page',day:'2026-12-29'}});
  assert.equal((await book.read()).know.day,'2026-12-29');
  const chat=readFileSync(new URL('../assets/house-chat.js',import.meta.url),'utf8');
  assert.match(chat,/if\(!force&&storage\?\.getItem\(dreamSlot\)!=='on'\)return;/);
  assert.match(chat,/const splitReply=text=>amoeba\.split\(parseSceneTags\(parsePaintTags\(parseDrawTags\(parseSightTags\(parseSelfTags\(text\)\.text\)\.text\)\.text\)\.text\)\.text,replyStatus\);/);
  assert.doesNotMatch(chat,/short and warm/);
});
