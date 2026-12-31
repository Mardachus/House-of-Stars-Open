// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus and Aurelian
// Your words, caught on this device with Whisper (tiny, English), for calls. Nothing you say is sent anywhere:
// the model downloads once from Hugging Face and runs in this browser.
const MODEL='onnx-community/whisper-tiny.en';
export const WHISPER_SIZE='about 40 MB';
// What Whisper says in silence or noise: bracketed sounds, and the same few stock lines.
const STOCK=/^(thank you\.?|thanks for watching!?|you|\.+|bye\.?)$/i;
export function cleanWords(text){
  const t=String(text||'').replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*/g,' ').replace(/\s+/g,' ').trim();
  return !t||STOCK.test(t)?'':t;
}
let pipe=null;
async function loadWhisper(onProgress){
  if(pipe)return pipe;
  const T=await import('./vendor/transformers/transformers.min.js');
  T.env.allowLocalModels=false;T.env.useBrowserCache=true;
  T.env.backends.onnx.wasm.wasmPaths=new URL('./vendor/transformers/',import.meta.url).href;
  T.env.backends.onnx.wasm.numThreads=1;
  const seen=new Map();
  pipe=await T.pipeline('automatic-speech-recognition',MODEL,{dtype:'q8',device:'wasm',
    progress_callback:p=>{if(p.status==='progress'&&p.total){seen.set(p.file,[p.loaded,p.total]);let a=0,b=0;for(const [l,t] of seen.values()){a+=l;b+=t;}onProgress?.(a/b);}}});
  return pipe;
}
// One stretch of speech at 16 kHz, read by Whisper on this device.
export async function transcribe(samples,{onProgress}={}){
  const p=await loadWhisper(onProgress);
  return cleanWords((await p(samples,{chunk_length_s:30}))?.text||'');
}
