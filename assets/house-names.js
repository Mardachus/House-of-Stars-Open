// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus and Aurelian
// Names and places for this House, from house.config.js, in one spot for every part of the page.
import config from '../house.config.js';
const clean=(v,max=60)=>String(v??'').replace(/[\u0000-\u001f\u007f<>]/g,'').trim().slice(0,max);
// "resident" is the one who lives in this House; "person" is you. (Older copies said "companion".)
export const PERSON=clean(config.person)||'Visitor';
export const RES=clean(config.resident??config.companion)||'Resident';
export const SHORT=clean(config.residentShort??config.companionShort)||RES;
const list=v=>Array.isArray(v)?v.map(x=>clean(x)).filter(Boolean):[];
export const PERSON_NAMES=[PERSON,...list(config.personNicknames)];
export const RES_NAMES=[RES,SHORT,...list(config.residentNicknames??config.companionNicknames)];
export const RELATION=clean(config.relationship,40);
export const ROOM=String(config.room||'room').replace(/[^a-z0-9-]/gi,'').toLowerCase()||'room';
export const ZONE=typeof config.timeZone==='string'&&config.timeZone.trim()?config.timeZone.trim():undefined;
export const KEEP_NAMES=config.keepNames!==false;
// Where the time zone is named in a prompt, a place a model can read.
export const placeName=ZONE?ZONE.split('/').at(-1).replaceAll('_',' '):'local time';
// "You are talking with Sam, your partner." or "You are talking with Sam."
export const whoLine='You are '+RES+'. You are talking with '+PERSON+(RELATION?', your '+RELATION:'')+'. Call them '+PERSON+', and never guess or invent another name for them.';
