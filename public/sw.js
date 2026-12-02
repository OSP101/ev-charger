const CACHE = 'wae-charge-v2';
const REQUIRED = ['/logos/charge24.png', '/logos/altervim.png', '/logos/mg.png', '/logos/chargeplus.png', '/logos/eosvolt.png', '/logos/galvanic.png', '/logos/spark.png', '/logos/evolt.svg', '/logos/elexa.webp', '/logos/pttor.svg', '/logos/gac.png', '/logos/ea.png', '/logos/tocharge.png', '/logos/sharge.png', '/logos/pea.png', '/', '/data/stations.json', '/data/status-snapshot.json', '/data/tariffs.json', '/icon.svg', '/icon-192.png', '/icon-512.png', '/manifest.webmanifest'];
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const key of await caches.keys()) if (key.startsWith('wae-charge-') && key !== CACHE) await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('message', event => {
  if (event.data?.type !== 'SAVE_OFFLINE') return;
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(CACHE);
      const assets = (event.data.urls || []).filter(url => {
        try { const u = new URL(url); return u.origin === self.location.origin && u.pathname.startsWith('/_next/static/'); } catch { return false; }
      }).slice(0, 150);
      const urls = [...new Set([...REQUIRED, ...assets])];
      for (let i=0; i<urls.length; i+=6) await Promise.all(urls.slice(i,i+6).map(async url=>{
        const response=await fetch(url,{cache:'reload',signal:AbortSignal.timeout(15000)});
        if(!response.ok)throw new Error('ดาวน์โหลดข้อมูลไม่ครบ โปรดลองใหม่เมื่อสัญญาณดี');
        await cache.put(url,response);
      }));
      event.ports[0]?.postMessage({ok:true});
    } catch(error) { event.ports[0]?.postMessage({ok:false,error:error.message || 'ดาวน์โหลดข้อมูลไม่สำเร็จ'}); }
  })());
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if(event.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/') || event.request.headers.has('rsc')) return;
  if(url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/data/') || url.pathname.startsWith('/logos/') || url.pathname==='/icon.svg') {
    event.respondWith((async()=>{
      const cache=await caches.open(CACHE);const saved=await cache.match(event.request);
      if(saved)return saved;
      const response=await fetch(event.request);
      if(response.ok)await cache.put(event.request,response.clone());
      return response;
    })());return;
  }
  if(event.request.mode==='navigate' && url.pathname==='/')event.respondWith((async()=>{
    try {const response=await fetch(event.request,{signal:AbortSignal.timeout(3000)});if(response.ok)return response;throw new Error();}
    catch { return await caches.match('/') || new Response('ยังไม่มีสำเนาออฟไลน์ กรุณาเชื่อมต่ออินเทอร์เน็ตและกดดาวน์โหลดทริปก่อน',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}}); }
  })());
});
