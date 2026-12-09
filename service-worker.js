const CACHE_NAME='comenzi-floresti-pwa-v33';
const APP_SHELL='./index.html';
const STORE_IMAGES=new Set([
  './assets/bravo-logo-optimized.webp',
  './assets/amore-sushi-optimized.webp',
  './assets/panda-logo-optimized.webp',
  './assets/farmacie-logo-optimized.webp',
  './assets/davidan-store-optimized.webp',
  './assets/casa-perfecta-si-curata-optimized.webp',
  './assets/flori-buchet.jpeg',
  './assets/sampanie-bauturi.png'
].map(path=>new URL(path,self.location.href).pathname));

self.addEventListener('install',event=>{
  event.waitUntil(caches.open(CACHE_NAME).then(cache=>cache.add(APP_SHELL)).then(()=>self.skipWaiting()));
});

self.addEventListener('activate',event=>{
  event.waitUntil(
    caches.keys()
      .then(names=>Promise.all(names.filter(name=>name.startsWith('comenzi-floresti-pwa-')&&name!==CACHE_NAME).map(name=>caches.delete(name))))
      .then(()=>self.clients.claim())
  );
});

self.addEventListener('fetch',event=>{
  const request=event.request;
  const url=new URL(request.url);
  const home=new URL('./',self.location.href);
  if(request.method!=='GET'||url.origin!==home.origin)return;
  if(STORE_IMAGES.has(url.pathname)){
    event.respondWith(caches.open(CACHE_NAME).then(async cache=>{
      const cached=await cache.match(request);
      let response;
      try{
        response=await fetch(request);
      }catch(error){
        if(cached)return cached;
        throw error;
      }
      if(response.ok){
        await cache.put(request,response.clone());
        return response;
      }
      return cached||response;
    }));
    return;
  }
  if(request.mode!=='navigate'||(url.pathname!==home.pathname&&url.pathname!==new URL(APP_SHELL,home).pathname))return;
  event.respondWith(
    fetch(request).then(response=>{
      if(response.ok)return caches.open(CACHE_NAME).then(cache=>cache.put(APP_SHELL,response.clone()).then(()=>response));
      return response;
    }).catch(()=>caches.match(APP_SHELL).then(response=>response||Response.error()))
  );
});
