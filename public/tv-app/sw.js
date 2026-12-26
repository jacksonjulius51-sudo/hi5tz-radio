const CACHE="hi5tz-tv-v38";
const CORE=[
  "/tv-app/",
  "/tv-app/tv.css?v=38",
  "/tv-app/tv.js?v=62",
  "/tv-app/playback-controls.js?v=4",
  "/tv-app/manifest.webmanifest",
  "/hi5tz-tv-official-logo.webp"
];
self.addEventListener("install",event=>event.waitUntil((async()=>{
  const cache=await caches.open(CACHE);
  await cache.addAll(CORE);
  await self.skipWaiting();
})()));
self.addEventListener("activate",event=>event.waitUntil((async()=>{
  const keys=await caches.keys();
  await Promise.all(keys.filter(key=>key.startsWith("hi5tz-tv-")&&key!==CACHE).map(key=>caches.delete(key)));
  await self.clients.claim();
})()));
self.addEventListener("fetch",event=>{
  const request=event.request,url=new URL(request.url);
  if(request.method!=="GET"||url.origin!==location.origin||url.pathname==="/tv-catalog.json"||url.pathname==="/tv-local-regions.json"||url.pathname==="/tanzania-test-channels.json")return;
  if(url.pathname.startsWith("/tv-app/")){
    event.respondWith((async()=>{
      try{
        const response=await fetch(request,{cache:"no-store"});
        if(response.ok){
          const cache=await caches.open(CACHE);
          await cache.put(request,response.clone());
        }
        return response;
      }catch(error){
        const cached=await caches.match(request);
        if(cached)return cached;
        throw error;
      }
    })());
    return;
  }
  event.respondWith(caches.match(request).then(cached=>cached||fetch(request).then(response=>{
    if(response.ok)caches.open(CACHE).then(cache=>cache.put(request,response.clone()));
    return response;
  })));
});
