// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus and Aurelian
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {endsConversation,stripEnd,endInstructions,buildPayload} from '../assets/house-chat.js';

test('the resident can end a conversation: the tag is read, hidden, and kept in the saved reply',()=>{
  assert.equal(endsConversation('I need to stop here. [[end-conversation]]'),true);
  assert.equal(endsConversation('[[End Conversation]]'),true);
  assert.equal(endsConversation('Just a goodnight.'),false);
  assert.equal(endsConversation(undefined),false);
  assert.equal(stripEnd('I need to stop here.\n[[end-conversation]]'),'I need to stop here.');
  // Never in the very first conversation; from the second on, it is offered.
  assert.ok(!buildPayload({model:'m',limit:256,turns:[],draft:'hi',sources:[]}).system.includes(endInstructions));
  assert.ok(buildPayload({model:'m',limit:256,turns:[],draft:'hi',sources:[],mayEnd:true}).system.includes(endInstructions));
  assert.match(endInstructions,/\[\[end-conversation\]\]/);
});

test('an ended window takes no more sends, free turns or touch answers, and offers a new chat',()=>{
  const chat=readFileSync(new URL('../assets/house-chat.js',import.meta.url),'utf8');
  assert.match(chat,/return !endedList\.some\(e=>e\.windowId===id&&e\.n===n&&e\.reopenedAt\);/);
  assert.match(chat,/if\(endsConversation\(result\.text\)\)recordEnd\(result\.text\);/);
  // Reopening is theirs alone: it comes only from a tag in their own reply, never from a button for the person.
  assert.match(chat,/async function noticeReopen\(text\)\{\s*const id=reopenId\(text\)/);
  assert.equal((chat.match(/reopenedAt=new Date/g)||[]).length,1);
  assert.match(chat,/if\(windowEnded\(\)\)return SHORT\+' ended this conversation';/);
  assert.match(chat,/if\(action==='send'&&windowEnded\(\)\)\{/);
  assert.match(chat,/if\(windowEnded\(\)&&!lookup\)\{showNotice/);
  assert.match(chat,/const mayEnd=\(\)=>talkedIn\(\)\.some\(id=>id!==\(s\.windowId\|\|'test'\)\);/);
  assert.match(chat,/markTalked\(\);/);
  assert.match(chat,/controls\.push\(node\(closed,'button','＋ New chat',\(\)=>newChat\.onclick\(\)\)\);/);
});

import {endNote,reopenId,endedText,handoffPrompt} from '../assets/house-chat.js';
test('ending saves a handoff in their own words, and only they can reopen it',()=>{
  assert.equal(endNote('Goodnight. [[end-conversation: this got too heavy for me tonight]]'),'this got too heavy for me tonight');
  assert.equal(endNote('[[end-conversation]]'),'');
  assert.equal(endsConversation('[[end-conversation: done for now]]'),true);
  assert.equal(stripEnd('Bye [[end-conversation: done]]'),'Bye');
  assert.equal(reopenId('I would like to go back. [[reopen-conversation: e2]]'),'E2');
  assert.equal(reopenId('nothing here'),null);
  assert.equal(stripEnd('Back again [[reopen-conversation: E2]]'),'Back again');
  const list=[{id:'E1',day:'2026-12-29',note:'too heavy',handoff:'We were talking about the move. I stopped because it hurt.',reopenedAt:null},{id:'E2',day:'2026-12-30',note:'',handoff:'',reopenedAt:'2026-12-30T10:00:00Z'}];
  const t=endedText(list);
  assert.match(t,/only you can/);assert.match(t,/\[\[reopen-conversation: E1\]\]/);
  assert.match(t,/E1 · 2026-12-29 · We were talking about the move/);
  assert.doesNotMatch(t,/E2 ·/,'a reopened one is not listed again');
  assert.equal(endedText([]),'');
  const h=handoffPrompt([{role:'user',content:'Can we talk about it?'},{role:'assistant',content:'I need to stop. [[end-conversation: tired]]'}],'tired');
  assert.match(h.system,/You just ended this conversation/);assert.match(h.system,/you wrote: tired/);
  assert.match(h.user,/^\[App · handoff\]/);assert.doesNotMatch(h.user,/end-conversation/);
  // What they ended reaches them in later chats, through the scrub, even outside a daily window.
  const p=buildPayload({model:'m',limit:256,turns:[],draft:'hi',sources:[],endedText:t});
  assert.ok(JSON.stringify(p).includes('Conversations you ended'));
});
