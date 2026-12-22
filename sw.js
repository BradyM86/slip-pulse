const CACHE='slip-pulse-bbad7b823bf805'
const HOME=self.registration.scope
const ASSETS=['./','./index.html','./app.js','./app.css','./core.js','./manifest.webmanifest','./icon.png']
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(CACHE)
  await cache.addAll(ASSETS.map(url=>new Request(new URL(url,HOME),{cache:'reload'})))
  await self.skipWaiting()
})()))
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const name of await caches.keys())if(name.startsWith('slip-pulse-')&&name!==CACHE)await caches.delete(name)
  await self.clients.claim()
})()))
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url)
  if(event.request.method!=='GET'||!url.href.startsWith(HOME))return
  event.respondWith((async()=>{
    const cache=await caches.open(CACHE)
    const cached=await cache.match(event.request,{ignoreSearch:true})
    return cached||fetch(event.request)
  })())
})
self.addEventListener('push',event=>{
  let body='Check your slips.'
  try{
    const data=event.data.json()
    if(typeof data.body==='string'&&data.body.trim())body=data.body.slice(0,500)
  }catch{}
  // Every event must display a visible notification, including in the foreground.
  // No shared tag: a slip win must not replace the earlier prop notification.
  event.waitUntil((async()=>{
    await self.registration.showNotification('Slip Pulse',{body,icon:new URL('icon.png',HOME).href})
    for(const client of await self.clients.matchAll({type:'window',includeUncontrolled:true})){
      if(client.url.startsWith(HOME))client.postMessage({type:'hit',body})
    }
  })())
})
self.addEventListener('notificationclick',event=>{
  event.notification.close()
  event.waitUntil((async()=>{
    for(const client of await self.clients.matchAll({type:'window',includeUncontrolled:true})){
      if(client.url.startsWith(HOME)&&'focus' in client)return client.focus()
    }
    return self.clients.openWindow(HOME)
  })())
})
