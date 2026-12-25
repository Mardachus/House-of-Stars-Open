import test from 'node:test';
import assert from 'node:assert/strict';
import {attachParts,describeFiles,pictureStore,prepareAttachment,dataUrlToBlob} from '../assets/house-media.js';
import {routerRequest,buildPayload} from '../assets/house-chat.js';

const jpeg='data:image/jpeg;base64,/9j/4AAQSkZJRg==';
const pdf='data:application/pdf;base64,JVBERi0xLjQK';

test('pictures are sealed per role, only small JPEG data is accepted, forgetting removes them',async()=>{
  const store=new Map();
  const storage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
  const vault={async seal(v,binding){return JSON.stringify({v,binding});},async unseal(x,binding){if(!x)return null;const o=JSON.parse(x);assert.equal(o.binding,binding);return o.v;}};
  const pics=pictureStore(vault,storage,'test-room');
  await pics.save('resident',jpeg);assert.ok([...store.keys()].every(k=>k.startsWith('house.pictures.v1.test-room.')));pics.forget('resident');
  assert.equal(await pics.read('resident'),'');
  assert.equal(await pics.save('resident',jpeg),true);
  assert.equal(await pics.read('resident'),jpeg);
  assert.equal(await pics.read('visitor'),'');
  await assert.rejects(pics.save('visitor','data:image/svg+xml;base64,PHN2Zz4='));
  await assert.rejects(pics.save('someone',jpeg));
  assert.equal(await pics.save('visitor',jpeg,()=>false),false);
  assert.equal(await pics.read('visitor'),'');
  pics.forget('resident');assert.equal(await pics.read('resident'),'');
  assert.equal((await dataUrlToBlob(jpeg).arrayBuffer()).byteLength,10);
});

test('attachments: text is read locally, PDFs are checked, other files refused',async()=>{
  const text=await prepareAttachment(new File(['hello'],'notes.csv',{type:'text/csv'}));
  assert.deepEqual([text.kind,text.text],['text','hello']);
  const doc=await prepareAttachment(new File(['%PDF-1.4\n'],'Private medical.pdf',{type:'application/pdf'}));
  assert.equal(doc.kind,'pdf');assert.match(doc.dataUrl,/^data:application\/pdf;base64,/);
  await assert.rejects(prepareAttachment(new File(['MZ'],'fake.pdf',{type:'application/pdf'})));
  await assert.rejects(prepareAttachment(new File(['x'],'tool.exe',{type:'application/octet-stream'})));
  await assert.rejects(prepareAttachment(new File([new Uint8Array([0xff,0xfe,0x00])],'bad.txt',{type:'text/plain'})));
});

test('content parts hide real filenames and pin the free PDF reader',()=>{
  assert.deepEqual(attachParts('hi',[]),{content:'hi',plugins:undefined});
  const {content,plugins}=attachParts('look',[{kind:'image',dataUrl:jpeg},{kind:'pdf',name:'Private medical.pdf',dataUrl:pdf}]);
  assert.deepEqual(content[0],{type:'text',text:'look'});
  assert.deepEqual(content[1],{type:'image_url',image_url:{url:jpeg}});
  assert.equal(content[2].file.filename,'document-1.pdf');
  assert.deepEqual(plugins,[{id:'file-parser',pdf:{engine:'cloudflare-ai'}}]);
  assert.equal(attachParts('x',[{kind:'image',dataUrl:jpeg}]).plugins,undefined);
  assert.throws(()=>attachParts('x',Array(5).fill({kind:'image',dataUrl:jpeg})));
  assert.throws(()=>attachParts('x',[{kind:'image',dataUrl:'data:text/html;base64,PGI+'}]));
  assert.equal(describeFiles([{kind:'image'},{kind:'image'},{kind:'pdf'}]),'2 pictures · 1 PDF');
});

test('pictures go only to models that list image input at zero price on the free route',async()=>{
  const before=globalThis.fetch,sent=[];
  const pricing={prompt:'0',completion:'0'};
  globalThis.fetch=async(url,opts)=>{
    if(url.endsWith('/models'))return Response.json({data:[
      {id:'see/it:free',pricing,architecture:{input_modalities:['text','image'],output_modalities:['text']}},
      {id:'paid/eyes:free',pricing:{...pricing,image:'0.01'},architecture:{input_modalities:['text','image'],output_modalities:['text']}},
      {id:'text/only:free',pricing,architecture:{input_modalities:['text'],output_modalities:['text']}}]});
    sent.push(JSON.parse(opts.body));
    return Response.json({choices:[{message:{content:'ok'}}]});
  };
  try{
    const config={free:true,key:'sk-or-test',signal:new AbortController().signal,verify:async()=>true};
    const listed=await routerRequest(config);
    assert.deepEqual(listed.vision,['see/it:free']);
    assert.equal(listed.models.length,3);
    const payload=buildPayload({model:'text/only:free',limit:512,turns:[],draft:'look at this',core:'',sources:[]});
    const files=[{kind:'image',dataUrl:jpeg}];
    await assert.rejects(routerRequest({...config,payload,files}),/cannot see pictures/);
    await assert.rejects(routerRequest({...config,payload:{...payload,model:'paid/eyes:free'},files}),/cannot see pictures/);
    assert.equal(sent.length,0);
    assert.equal((await routerRequest({...config,payload:{...payload,model:'see/it:free'},files})).text,'ok');
    const body=sent[0];
    assert.equal(body.messages.at(-1).content[1].image_url.url,jpeg);
    assert.equal(body.messages[0].role,'system');
    assert.equal(typeof body.messages[0].content,'string');
    assert.equal((await routerRequest({...config,payload:{...payload,model:'text/only:free'},files:[{kind:'pdf',dataUrl:pdf}]})).text,'ok');
    assert.deepEqual(sent[1].plugins,[{id:'file-parser',pdf:{engine:'cloudflare-ai'}}]);
    assert.deepEqual(sent[1].provider.max_price,{prompt:0,completion:0,request:0});
  }finally{globalThis.fetch=before;}
});
