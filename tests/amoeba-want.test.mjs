import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseWantTags,wantNote,answersWant,liveWant,wantMarker,wantInstructions,WANTS,WANT_TTL} from '../assets/amoeba-want.js';

test('a want tag is lifted out of the reply and read', ()=>{
  const r=parseWantTags('Come here. [[want: held]]');
  assert.equal(r.text,'Come here.');
  assert.deepEqual(r.want,{kind:'held'});
  assert.equal(parseWantTags('[[want: to be held]]').want.kind,'held');
  assert.equal(parseWantTags('[[want: some pets]]').want.kind,'pets');
  assert.equal(parseWantTags('[[want: space]]').want.kind,'space');
  const c=parseWantTags('All better. [[want: none]]');assert.equal(c.clear,true);assert.equal(c.want,null);
  assert.equal(parseWantTags('no tags here').text,'no tags here');
  assert.equal(parseWantTags('[[want: pizza]]').want,null);
});

test('the right touch answers the want, and space wants none', ()=>{
  assert.equal(answersWant({kind:'held'},'hold'),true);
  assert.equal(answersWant({kind:'held'},'poke'),false);
  assert.equal(answersWant({kind:'pets'},'pet'),true);
  assert.equal(answersWant({kind:'close'},'squish'),true);
  assert.equal(answersWant({kind:'space'},'hold'),false);
  assert.equal(answersWant(null,'hold'),false);
});

test('a want fades after a while, and shows as a soft marker', ()=>{
  const now=Date.now();
  assert.ok(liveWant({kind:'held',at:now-1000},now));
  assert.equal(liveWant({kind:'held',at:now-WANT_TTL-1},now),null);
  assert.equal(wantNote({kind:'held'}),'🫂 would love to be held');
  assert.equal(wantMarker('Hi [[want: held]]','Orion'),'🫂 Orion would love to be held · answer on the amoeba');
  assert.equal(wantMarker('ok [[want: none]]'),'');
  assert.match(wantInstructions('Sam'),/\[\[want: held\]\]/);assert.match(wantInstructions('Sam'),/until they answer/);
  for(const w of Object.values(WANTS))assert.ok(w.emoji&&w.say);
});

test('the amoeba wires wants into its reply, touch and save', ()=>{
  const panel=readFileSync(new URL('../assets/amoeba-panel.js',import.meta.url),'utf8');
  assert.match(panel,/const wanted=parseWantTags\(text\);\n\s*const moved=parseMoveTags\(wanted\.text\);/);
  assert.match(panel,/if\(asked\)setWant\(asked\.kind,now\);else if\(wantClear\)setWant\(null\);/);
  assert.match(panel,/if\(answersWant\(liveWant\(want\),kind\)\)\{event\.answered=want\.kind;setWant\(null\);\}/);
  assert.match(panel,/body:\{log,ticklish,wander,habit,every:wanderEvery,want\}/);
  const chat=readFileSync(new URL('../assets/house-chat.js',import.meta.url),'utf8');
  assert.match(chat,/wantInstructions\(PERSON\)/);
  assert.match(chat,/wantNow:amoeba\.wantNote\?\.\(\)\|\|''/);
  assert.match(chat,/wantMarker\(turn\.content,SHORT\)/);
});
