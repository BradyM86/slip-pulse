const CACHE='slip-pulse-4076d5619ec648'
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
// iOS already identifies the app. Older desktop senders put the event in the body.
function notificationText(message){
  const event=/^(Prop hit|Game line hit|Slip hit) — (.+)$/s.exec(message)
  if(event)return {title:event[1],body:event[2]}
  if(message==='Slip Pulse test')return {title:'Test notification',body:'Alerts are on.'}
  if(message==='iPhone paired. Slip Pulse alerts are on.')return {title:'iPhone paired',body:'Alerts are on.'}
  return {title:'Slip update',body:message}
}
self.addEventListener('push',event=>{
  let body='Check your slips.'
  try{
    const data=event.data.json()
    if(typeof data.body==='string'&&data.body.trim())body=data.body.slice(0,500)
  }catch{}
  // Every event must display a visible notification, including in the foreground.
  // No shared tag: a slip win must not replace the earlier prop notification.
  event.waitUntil((async()=>{
    const alert=notificationText(body)
    await self.registration.showNotification(alert.title,{body:alert.body,icon:new URL('icon.png',HOME).href})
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
