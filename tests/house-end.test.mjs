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
  assert.match(chat,/const windowEnded=\(\)=>endsConversation\(s\.turns\.filter\(t=>t\.role==='assistant'\)\.at\(-1\)\?\.content\);/);
  assert.match(chat,/if\(windowEnded\(\)\)return SHORT\+' ended this conversation';/);
  assert.match(chat,/if\(action==='send'&&windowEnded\(\)\)\{/);
  assert.match(chat,/if\(windowEnded\(\)&&!lookup\)\{showNotice/);
  assert.match(chat,/const mayEnd=\(\)=>talkedIn\(\)\.some\(id=>id!==\(s\.windowId\|\|'test'\)\);/);
  assert.match(chat,/markTalked\(\);/);
  assert.match(chat,/controls\.push\(node\(closed,'button','＋ New chat',\(\)=>newChat\.onclick\(\)\)\);/);
});
