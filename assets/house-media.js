// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus and Aurelian
// Pictures and attachments stay on this device. Nothing here touches the network.
// Profile pictures are encrypted with the House key and never sent to a provider.
// Attachments go once, with one reviewed OpenRouter send, and are not autosaved.
import {PERSON,RES} from './house-names.js';
export const pictureRoles={visitor:PERSON,resident:RES};
const pictureData=/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/;
export const attachmentLimits={count:4,image:25e6,pdf:3e6,text:300000};
export const textFile=/\.(txt|md|markdown|csv|tsv|json|log|html?|xml|ya?ml)$/i;

export function pictureStore(vault,storage=localStorage,room='room'){
  const root='house.pictures.v1.'+room+'.';
  const slot=role=>{if(!pictureRoles[role])throw Error('Unknown picture');return root+role;};
  return {
    async read(role){
      const key=slot(role),value=storage.getItem(key);
      const core=value?(await vault.unseal(value,key))?.core:'';
      return typeof core==='string'&&pictureData.test(core)?core:'';
    },
    async save(role,dataUrl,active=()=>true){
      const key=slot(role);
      if(!pictureData.test(dataUrl)||dataUrl.length>400000)throw Error('Picture too large');
      const packet=await vault.seal({core:dataUrl},key);
      if(!active())return false;
      storage.setItem(key,packet);
      return true;
    },
    forget(role){storage.removeItem(slot(role));}
  };
}

export function dataUrlToBlob(dataUrl){
  const [head,body]=dataUrl.split(',');
  const type=head.slice(5).split(';')[0];
  return new Blob([Uint8Array.from(atob(body),c=>c.charCodeAt(0))],{type});
}
export async function blobToDataUrl(blob){
  const bytes=new Uint8Array(await blob.arrayBuffer());
  let data='';
  for(let i=0;i<bytes.length;i+=8192)data+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return 'data:'+blob.type+';base64,'+btoa(data);
}

// Phones don't always say what a file is: some pickers, cloud photos and file apps give no type,
// or a generic one, so the name decides when the type is missing.
const pictureName=/\.(jpe?g|png|webp|gif|heic|heif|avif)$/i;
export const isPicture=file=>/^image\//i.test(file?.type||'')||(!file?.type||file.type==='application/octet-stream')&&pictureName.test(file?.name||'');
const heic=file=>/heic|heif/i.test(file?.type||'')||/\.(heic|heif)$/i.test(file?.name||'');
// Opens a picture to draw. createImageBitmap first; an <img> as the fallback, which some phone
// browsers handle when createImageBitmap refuses a format or a very large photo.
async function openPicture(file,{createBitmap=globalThis.createImageBitmap,doc=globalThis.document,url=globalThis.URL}={}){
  if(typeof createBitmap==='function'){
    try{const b=await createBitmap(file);return {image:b,width:b.width,height:b.height,done:()=>b.close?.()};}catch{}
  }
  if(doc?.createElement&&url?.createObjectURL){
    const src=url.createObjectURL(file),img=doc.createElement('img');
    try{
      img.decoding='async';img.src=src;
      if(img.decode)await img.decode();
      else await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=reject;});
      const width=img.naturalWidth||img.width,height=img.naturalHeight||img.height;
      if(!width||!height)throw Error();
      return {image:img,width,height,done:()=>url.revokeObjectURL(src)};
    }catch{url.revokeObjectURL(src);}
  }
  throw Error(heic(file)
    ?'This browser can’t open HEIC photos. On iPhone, choose it from Photos in Safari (it turns into a JPEG), or set Settings › Camera › Formats to Most Compatible.'
    :'This browser could not open that picture. Try a JPEG or PNG.');
}

// Redrawing the picture drops its metadata, including any location tag.
export async function shrinkImage(file,{max=1568,square=false,quality=0.85}={},env={}){
  if(!isPicture(file))throw Error('Choose a JPEG, PNG, WebP or GIF picture.');
  if(file.size>attachmentLimits.image)throw Error('That picture is over 25 MB. Choose a smaller one.');
  const doc=env.doc||globalThis.document;
  const pic=await openPicture(file,env);
  let sw=pic.width,sh=pic.height,sx=0,sy=0;
  if(square){const side=Math.min(sw,sh);sx=(sw-side)/2;sy=(sh-side)/2;sw=sh=side;}
  const scale=Math.min(1,max/Math.max(sw,sh));
  const width=Math.max(1,Math.round(sw*scale)),height=Math.max(1,Math.round(sh*scale));
  const canvas=doc.createElement('canvas');
  canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext('2d');
  if(!ctx){pic.done();throw Error('This phone ran out of room to prepare the picture. Close a few tabs and try again.');}
  ctx.fillStyle='#ffffff';ctx.fillRect(0,0,width,height);
  try{ctx.drawImage(pic.image,sx,sy,sw,sh,0,0,width,height);}finally{pic.done();}
  const blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('This phone could not prepare the picture. Try again, or choose a smaller one.')),'image/jpeg',quality));
  return {blob,width,height,dataUrl:await blobToDataUrl(blob.type?blob:new Blob([blob],{type:'image/jpeg'}))};
}

export async function prepareAttachment(file,env){
  const name=String(file.name||'file').slice(0,120);
  if(isPicture(file)){
    const picture=await shrinkImage(file,undefined,env);
    if(picture.dataUrl.length>2600000)throw Error('That picture is still too large after shrinking.');
    return {kind:'image',name,dataUrl:picture.dataUrl,bytes:picture.blob.size,width:picture.width,height:picture.height};
  }
  if(file.type==='application/pdf'||/\.pdf$/i.test(name)){
    if(file.size>attachmentLimits.pdf)throw Error('Choose a PDF under 3 MB.');
    const bytes=new Uint8Array(await file.arrayBuffer());
    if(String.fromCharCode(...bytes.subarray(0,5))!=='%PDF-')throw Error('That file is not a readable PDF.');
    return {kind:'pdf',name,dataUrl:await blobToDataUrl(new Blob([bytes],{type:'application/pdf'})),bytes:bytes.length};
  }
  if(textFile.test(name)){
    if(file.size>attachmentLimits.text)throw Error('Choose a text file under 300 KB.');
    let text;
    try{text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer());}
    catch{throw Error('That text file is not UTF-8.');}
    if(!text.trim())throw Error('That file is empty.');
    return {kind:'text',name,text,bytes:file.size};
  }
  throw Error('Choose a picture, a PDF, or a text file such as .txt, .md, .csv or .json.');
}

export function describeFiles(files=[]){
  const count=kind=>files.filter(f=>f.kind===kind).length;
  const parts=[];
  const pictures=count('image'),pdfs=count('pdf');
  if(pictures)parts.push(pictures+(pictures===1?' picture':' pictures'));
  if(pdfs)parts.push(pdfs+(pdfs===1?' PDF':' PDFs'));
  return parts.join(' · ');
}

// Builds the OpenRouter content parts for the newest user message.
// Generic filenames only: real names can hold private details.
export function attachParts(text,files=[]){
  const binary=files.filter(f=>f.kind==='image'||f.kind==='pdf');
  if(!binary.length)return {content:text,plugins:undefined};
  if(binary.length>attachmentLimits.count)throw Error('Attach up to four pictures or PDFs. Nothing sent.');
  const content=[{type:'text',text}];
  let pdf=0;
  for(const f of binary){
    if(f.kind==='image'){
      if(!pictureData.test(f.dataUrl))throw Error('Picture changed before sending. Attach it again. Nothing sent.');
      content.push({type:'image_url',image_url:{url:f.dataUrl}});
    }else{
      if(!/^data:application\/pdf;base64,[A-Za-z0-9+/]+={0,2}$/.test(f.dataUrl))throw Error('PDF changed before sending. Attach it again. Nothing sent.');
      content.push({type:'file',file:{filename:'document-'+(++pdf)+'.pdf',file_data:f.dataUrl}});
    }
  }
  // cloudflare-ai is OpenRouter's free PDF reader. Without it OpenRouter may pick a paid OCR engine.
  return {content,plugins:pdf?[{id:'file-parser',pdf:{engine:'cloudflare-ai'}}]:undefined};
}
