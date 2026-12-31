import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {albumStore,searchAlbum,albumText} from '../assets/house-sight.js';
import {createLibrary,parseLookup,instructionsFor} from '../assets/house-fetch.js';
import {parseDrawTags,drawEstimate,drawInstructions,drawRequest,readDraw,saveDraw} from '../assets/house-draw.js';
import {routerRows} from '../assets/house-models.js';
import {PERSON} from '../assets/house-names.js';

const pic='data:image/jpeg;base64,'+'A'.repeat(400);
const vault={async seal(v){return 'sealed:'+JSON.stringify(v);},async unseal(p){return JSON.parse(p.slice(7));}};

test('the gallery: your pictures with an optional name and keywords, and their drawings, found by a word',async()=>{
  const m=new Map();const asyncStore={getItem:async k=>m.get(k)??null,setItem:async(k,v)=>{m.set(k,v);},removeItem:async k=>{m.delete(k);}};
  const g=albumStore(vault,asyncStore);
  await g.add({dataUrl:pic,label:'Pepper on the blue blanket',keywords:'pepper, dog, cozy',from:'person',day:'2026-12-30'});
  await g.add({dataUrl:pic,label:'the porch at night',from:'watch',day:'2026-07-18'});
  let items=await g.add({dataUrl:pic,label:'a lighthouse in fog',from:'drawn',day:'2026-12-30'});
  await assert.doesNotReject(g.add({dataUrl:pic,label:'odd',from:'somewhere-else'}));
  items=(await g.list()).slice(0,3);
  assert.deepEqual(items.map(i=>i.from),['person','watch','drawn']);
  assert.equal((await g.list())[3].from,'chat','an unknown source becomes chat');
  assert.deepEqual(searchAlbum(items,'cozy dog').map(i=>i.label),['Pepper on the blue blanket']);
  assert.deepEqual(searchAlbum(items,'drawing').map(i=>i.from),['drawn']);
  assert.equal(searchAlbum(items,'recent')[0].from,'drawn','newest first');
  items=await g.relabel(items[1].id,'the porch in July','porch, summer');
  assert.equal(items[1].keywords,'porch, summer');
  assert.match(albumText(items),/Your gallery holds 4 pictures[\s\S]*\(you drew it\)/);
  assert.ok([...m.values()].every(v=>v.startsWith('sealed:')),'everything sealed');
});

test('they search the gallery by word and look at one; the picture rides as an image, never as text',async()=>{
  assert.deepEqual(parseLookup('{"tool":"gallery","query":"pepper"}'),{tool:'gallery',query:'pepper',ref:'',page:1,part:1});
  assert.equal(parseLookup('{"tool":"gallery_look","ref":"Pabcde1","query":"x"}'),null);
  const items=[{id:'a1',day:'2026-12-30',label:'Pepper asleep',keywords:'dog',from:'person'}];
  let see=true;
  const lib=createLibrary({list:()=>[],writings:async()=>[]},null,null,null,{gallery:{search:q=>searchAlbum(items,q),picture:async()=>pic,canSee:()=>see}});
  const found=await lib({tool:'gallery',query:'dog'},()=>true);
  const ref=found.text.match(/P[a-z]{5}1/)[0];
  assert.ok(found.text.includes('Pepper asleep · dog · '+PERSON+' added it'));
  const look=await lib({tool:'gallery_look',ref,page:1,part:1},()=>true);
  assert.equal(look.picture.dataUrl,pic);assert.equal(look.picture.gallery,true);
  assert.doesNotMatch(JSON.stringify(look),/AAAA/,'the picture is not in the text of the request');
  see=false;await assert.rejects(lib({tool:'gallery_look',ref,page:1,part:1},()=>true),/can’t see pictures/);
  assert.match(instructionsFor({gallery:true}),/"tool":"gallery"/);
  const chat=readFileSync(new URL('../assets/house-chat.js',import.meta.url),'utf8');
  assert.match(chat,/const now=lookup\?\.picture\?\[lookup\.picture\]:first\|\|lookup\?\[\]:s\.files;/);
  assert.match(chat,/const idb=idbStore\('house-'\+ROOM\+'-gallery'\);albumBook=albumStore\(vault,idb\|\|storage\);/);
  assert.match(chat,/const files=lookup\?\.picture\?\[lookup\.picture\]:first\|\|lookup\?\[\]:\[\.\.\.s\.files\];/,'the preview and the send agree on the picture');
  assert.match(chat,/const pics=\(files\|\|\[\]\)\.filter\(f=>f\.kind==='image'&&f\.dataUrl&&!f\.gallery\);/,'a looked-at picture is not saved twice');
  assert.doesNotMatch(chat,/trash_file|files\/[^']*\?[^']*method:'DELETE'/);
});

test('drawing: off with no model, one tag a reply, its cost shown, and the image comes back from OpenRouter',async()=>{
  const st=new Map(),storage={getItem:k=>st.get(k)??null,setItem:(k,v)=>st.set(k,v)};
  assert.equal(readDraw(storage).model,'');
  saveDraw({model:'google/gemini-2.5-flash-image',perDay:99},storage);assert.deepEqual(readDraw(storage),{model:'google/gemini-2.5-flash-image',perDay:20});
  const t=parseDrawTags('For you. [[draw: a lighthouse in fog, warm lamplight | with: lighthouse]] [[draw: a second one]]');
  assert.equal(t.text,'For you.');assert.deepEqual(t.draws,[{prompt:'a lighthouse in fog, warm lamplight',with:'lighthouse'}]);
  assert.equal(parseDrawTags('plain  text').text,'plain  text');
  assert.equal(drawEstimate({free:true}),0);assert.ok(Math.abs(drawEstimate({price:{input:0.3,output:30}})-(400*0.3+1300*30)/1e6)<1e-12);
  assert.match(drawInstructions({perDay:3,refs:true}),/\| with:/);
  const rows=routerRows([{id:'google/gemini-2.5-flash-image',name:'Nano',architecture:{input_modalities:['text','image'],output_modalities:['image','text']},pricing:{prompt:'0.0000003',completion:'0.00003'}},
    {id:'x/text',name:'Text',architecture:{input_modalities:['text'],output_modalities:['text']},pricing:{prompt:'0.000001',completion:'0.000002'}}]);
  assert.equal(rows.find(r=>r.id==='google/gemini-2.5-flash-image').draws,true);assert.equal(rows.find(r=>r.id==='x/text').draws,undefined);
  let sent;
  const out=await drawRequest({key:'sk-or-test',model:'google/gemini-2.5-flash-image',prompt:'lighthouse',refs:[pic],http:async(u,o)=>{sent=JSON.parse(o.body);
    return {ok:true,json:async()=>({choices:[{message:{content:'',images:[{type:'image_url',image_url:{url:'data:image/png;base64,iVBOR'}}]}}],usage:{cost:0.039}})};}});
  assert.deepEqual(sent.modalities,['image','text']);assert.equal(sent.messages[0].content[1].image_url.url,pic);assert.deepEqual(sent.provider,{data_collection:'deny'});
  assert.equal(out.dataUrl,'data:image/png;base64,iVBOR');assert.equal(out.cost,0.039);
  await assert.rejects(drawRequest({key:'sk-or-test',model:'m',prompt:'x',http:async()=>({ok:true,json:async()=>({choices:[{message:{content:'no'}}]})})}),/without a picture/);
  const chat=readFileSync(new URL('../assets/house-chat.js',import.meta.url),'utf8');
  assert.match(chat,/if\(today>=d\.perDay\)return refuse\('today’s drawing cap is used'\);/);
  assert.match(chat,/const due=freeDue\(\{settings:\{\.\.\.freeSettings,on:true\},log:freeLog,estimate:est,chain:true\}\);/,'drawings count against their free-time credit cap');
});

import {folderId,googleClient} from '../assets/house-google.js';
test('pictures from a Drive folder you choose come in read only, once each',async()=>{
  assert.equal(folderId('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp?usp=sharing'),'1AbCdEfGhIjKlMnOp');
  assert.equal(folderId('1AbCdEfGhIjKlMnOp'),'1AbCdEfGhIjKlMnOp');assert.equal(folderId('not a folder!'),'');
  const seen=[];
  const http=async(url,opt={})=>{seen.push({url:String(url),method:opt.method||'GET'});
    if(String(url).startsWith('https://oauth2'))return {ok:true,json:async()=>({})};
    return {ok:true,status:200,json:async()=>({files:[{id:'abcdefghijk1',name:'IMG_0001.jpg',mimeType:'image/jpeg',createdTime:'2026-07-18T10:00:00Z',size:'1000'}],nextPageToken:''}),blob:async()=>new Blob(['x']),text:async()=>''};};
  const g=googleClient({fetch:http});
  assert.equal(typeof g.driveFolderImages,'function');
  const chat=readFileSync(new URL('../assets/house-chat.js',import.meta.url),'utf8');
  assert.match(chat,/google\.driveFolderImages\(folder,40,folderNext\)/);
  assert.match(chat,/Drive is only read: nothing there moves or changes\./);
  const goo=readFileSync(new URL('../assets/house-google.js',import.meta.url),'utf8');
  assert.match(goo,/in parents and mimeType contains 'image\/' and trashed=false/);
  const m=new Map();const store={getItem:async k=>m.get(k)??null,setItem:async(k,v)=>{m.set(k,v);},removeItem:async k=>{m.delete(k);}};
  const items=await albumStore(vault,store).add({dataUrl:pic,label:'a picture from Drive',from:'person',driveId:'abcdefghijk1'});
  assert.equal(items[0].driveId,'abcdefghijk1','remembered, so the same picture is not brought in twice');
});
