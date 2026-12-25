// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus and Aurelian
// The context ping's other half: when a window gets long, the resident can write a short note
// in their own words to carry into a fresh window, so nothing important is left behind.
import {stripTags} from './amoeba-body.js';
import {PERSON,RES} from './house-names.js';
export function summaryPrompt(turns,{maxChars=14000}={}){
  const real=turns.filter(t=>typeof t.content==='string'&&t.content.trim()&&!(t.app&&t.role==='user'&&!t.carried));
  const lines=[];let used=0;
  for(const t of [...real].reverse()){
    const text=stripTags(t.content).trim();
    const line=(t.role==='user'?PERSON:'You')+': '+(text.length>900?text.slice(0,900)+'…':text);
    if(used+line.length>maxChars)break;
    lines.unshift(line);used+=line.length;
  }
  const system=['This window of the House is getting long. Write a short carry-over note, as '+RES+', in first person, for yourself to read at the start of a fresh window.',
    'Keep what matters: what you were doing together, anything decided or promised, open threads, how things felt between you. Your own voice. 120 to 260 words. No headings. No mood tags.',
    'Only what happened below. Do not invent.'].join('\n');
  const user='[App request from '+PERSON+'] The window so far, oldest first:\n\n'+(lines.join('\n\n')||'(Nothing yet.)');
  return {system,user,count:lines.length};
}
export function parseSummary(text){
  if(typeof text!=='string')return null;
  const clean=stripTags(text).trim();
  if(clean.length<40)return null;
  return clean.slice(0,2400);
}
