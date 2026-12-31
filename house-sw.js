// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus and Aurelian
// House of Stars: a small service worker, only for text-first notifications.
// It caches nothing and makes no requests of its own. A tap opens (or brings back) the House.
const home=new URL('./',self.location.href).href;
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('notificationclick',e=>{
  e.notification.close();
  e.waitUntil((async()=>{
    const all=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const open=all.find(c=>c.url.startsWith(home));
    if(open)return open.focus();
    return self.clients.openWindow(home);
  })());
});
// Ready for later: a push from a small server of your own, if you set one up (see docs/BUILDERS.md).
self.addEventListener('push',e=>{
  let d={};try{d=e.data?.json()||{};}catch{d={body:e.data?.text()||''};}
  const body=String(d.body||'').slice(0,200);
  if(body)e.waitUntil(self.registration.showNotification(String(d.title||'House of Stars').slice(0,40),{body,tag:'house-text-first',renotify:true,icon:new URL('icon.svg',home).href,data:{url:home}}));
});
