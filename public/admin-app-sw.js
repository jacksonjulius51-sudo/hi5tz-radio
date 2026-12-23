const CACHE="hi5tz-admin-shell-v5";
const SHELL=["/admin-app.html","/admin-app.css","/admin-app.js","/admin-app.webmanifest","/histz-logo.jpg"];
self.addEventListener("install",event=>{
  event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(SHELL)).then(()=>self.skipWaiting()));
});
self.addEventListener("activate",event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim()));
});
self.addEventListener("fetch",event=>{
  const request=event.request;
  const url=new URL(request.url);
  if(url.origin!==location.origin||url.pathname.startsWith("/api/"))return;
  const alwaysFresh=["/admin-app.html","/admin-app.js","/admin-app.css","/admin-app-sw.js"].includes(url.pathname);
  if(alwaysFresh){
    event.respondWith(fetch(request).then(response=>{
      if(response.ok){const copy=response.clone();caches.open(CACHE).then(cache=>cache.put(request,copy));}
      return response;
    }).catch(()=>caches.match(request)));
    return;
  }
  event.respondWith(caches.match(request).then(cached=>cached||fetch(request)));
});