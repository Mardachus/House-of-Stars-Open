// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus and Aurelian
// Google returns here after sign-in. Hand the token to the House tab, then forget it.
import {parseReturn,channelName,handoffKey} from './house-google.js';
const status=document.getElementById('status');
const value=parseReturn(location.hash);
history.replaceState(null,'',location.pathname);
const done=()=>{
  status.textContent=value.error?'Google sign-in did not finish. You can close this window and try again.':'Connected. You can close this window and go back to the House.';
  setTimeout(()=>{try{window.close();}catch{}},900);
};
if(!value)status.textContent='Nothing to finish here. You can close this window.';
else{
  let acked=false,channel=null;
  try{
    channel=new BroadcastChannel(channelName);
    channel.onmessage=e=>{if(e.data?.ack===value.state){acked=true;channel.close();done();}};
    channel.postMessage(value);
  }catch{}
  // Phones can open sign-in outside the House window, where the channel does not reach.
  // Then leave a short handoff that the House removes when it reads it, and that this page removes after two minutes.
  setTimeout(()=>{
    if(acked)return;
    try{channel?.close();}catch{}
    try{localStorage.setItem(handoffKey,JSON.stringify(value));}catch{}
    status.textContent='Go back to the House window. It picks this up by itself. This page clears it after two minutes.';
    setTimeout(()=>{try{if(JSON.parse(localStorage.getItem(handoffKey)||'null')?.state===value.state)localStorage.removeItem(handoffKey);}catch{}},120000);
  },1500);
}
