
const $=id=>document.getElementById(id)
const main=document.querySelector('main')
let state={slips:[],games:{},alerts:true}, mode='all', selected='', busy=false
const esc=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
function leg(l){
  const progress=l.op==='over'&&l.k!=='TOTAL'&&l.k!=='TT'&&l.v!=null&&l.t>0
  const percent=Math.min(100,Math.max(0,100*l.v/l.t))
  const label=l.r==='Pending'||l.r==='Close'?(progress&&l.t-l.v>0?'Need '+(l.t-l.v):'Open'):l.r
  return '<div class="leg"><div class="grow">'+esc(l.name)+'<small>'+esc(l.line)+'</small>'+
    (progress?'<div class="bar"><i class="'+esc(l.r)+'" style="width:'+percent+'%"></i></div>':'')+
    '</div><b>'+esc(l.v??'–')+'</b><span class="status '+esc(l.r)+'">'+esc(label)+'</span></div>'
}
function card(s){
  const count=s.legs.filter(l=>l.r==='Hit').length
  const paid=s.payout==null?'':' · $'+s.payout.toFixed(2)+' payout'
  const byGame=new Map()
  for(const l of s.legs){
    if(!byGame.has(l.id))byGame.set(l.id,[])
    byGame.get(l.id).push(l)
  }
  let html='<article><div class="ticket"><div class="grow"><h2>'+esc(s.title)+'</h2><small>'+count+' of '+s.legs.length+' hit'+paid+'</small></div><span class="tag '+esc(s.result)+'">'+esc(s.result)+'</span></div>'
  for(const [id,legs] of byGame){
    const g=state.games[id]
    html+='<div class="match '+(g?.live&&!g.stale?'live':'')+'">'+esc(g?.label||legs[0].game)+(g?.stale?' · Saved':'')+'</div>'+legs.map(leg).join('')
  }
  return html+'</article>'
}
function render(){
  const active=state.slips.filter(s=>!s.archived), done=state.slips.filter(s=>s.archived)
  const ids=[...new Set(active.flatMap(s=>s.legs.map(l=>l.id)))]
  if(!ids.includes(selected))selected=ids[0]||''
  const options=ids.length?'<option value="">All games</option>'+ids.map(id=>'<option value="'+id+'">'+esc(state.games[id].game)+'</option>').join(''):''
  if($('game').dataset.options!==options){
    $('game').innerHTML=options||'<option>No games</option>'
    $('game').dataset.options=options
  }
  $('game').value=mode==='slips'?selected:''
  $('game').disabled=$('slips').disabled=!ids.length
  $('filters').hidden=mode==='completed'
  $('archive').hidden=mode!=='completed'
  $('all').setAttribute('aria-pressed',mode==='all')
  $('slips').setAttribute('aria-pressed',mode==='slips')
  $('completed').textContent='Completed ('+done.length+')'
  const list=mode==='completed'?done:mode==='all'?active:active.filter(s=>s.legs.some(l=>l.id===selected))
  $('count').textContent=list.length+(list.length===1?' slip':' slips')
  const stale=ids.some(id=>state.games[id].stale)
  const checked=Math.max(0,...ids.map(id=>state.games[id].checked))
  $('feed').className=stale?'stale':''
  $('feed').textContent=mode==='completed'?'Saved results':!ids.length?'':stale?'ESPN · Retry pending':checked?
    'ESPN · '+new Date(checked).toLocaleTimeString([],{hour:'numeric',minute:'2-digit',second:'2-digit'}):'Checking ESPN…'
  const empty=mode==='completed'?'<h2>No completed slips</h2><p>Final results will appear here.</p>':done.length?
    '<h2>All slips completed</h2><p>View the results or import a new list from the menu.</p><button class="primary" data-go="completed">View completed</button>':
    '<h2>Bring in your slips</h2><p>In desktop Settings, choose Export for phone. Open the saved JSON here from OneDrive.</p><button class="primary" data-go="import">Import JSON</button>'
  const html=list.length?list.map(card).join(''):'<div class="empty">'+empty+'</div>'
  if(html!==main.dataset.last){main.innerHTML=html;main.dataset.last=html}
}
function switchTo(next){mode=next;render();window.scrollTo(0,0)}
const STORE='slip-pulse:web:1'
const installed=window.navigator.standalone===true||matchMedia('(display-mode: standalone)').matches
const isiOS=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)
let db={slips:[],games:{},seen:{},alerts:false},generation=0
let registration=null, subscription=null, ready=false
let noticeTimer
function notice(text){
  clearTimeout(noticeTimer)
  $('notice').textContent=text
  noticeTimer=setTimeout(()=>$('notice').textContent='',8500)
}
function warn(text){$('warning').textContent=text}
function save(value){localStorage.setItem(STORE,JSON.stringify(value))}
function bytes(value){
  const base=value.replace(/-/g,'+').replace(/_/g,'/')
  return Uint8Array.from(atob(base+'='.repeat((4-base.length%4)%4)),c=>c.charCodeAt(0))
}
function samePC(){
  if(!subscription||!db.serverKey)return false
  const a=new Uint8Array(subscription.options.applicationServerKey),b=bytes(db.serverKey)
  return a.length===b.length&&a.every((x,i)=>b[i]===x)
}
function draw(){
  state={games:db.games,slips:db.slips.map(s=>({...s,legs:s.legs.map(l=>({...l,line:lineText(l)}))}))}
  render()
  const panel=$('setup')
  const paired=samePC()&&db.fileSaved
  panel.hidden=!db.imported||paired
  if(!panel.hidden){
    const label=document.createElement('strong'),btn=document.createElement('button')
    label.textContent=!db.serverKey?'Fresh export needed for alerts':samePC()?'Finish pairing your PC':'Get lock-screen alerts'
    btn.className='primary'
    btn.textContent=!db.serverKey?'How to pair':samePC()?'Save pairing file':'Enable iPhone alerts'
    btn.onclick=()=>{if(db.serverKey&&ready&&installed&&!subscription)enablePush();else setup()}
    panel.replaceChildren(label,btn)
  }
}
async function summary(sport,id){
  if(!Object.keys(routes).includes(sport)||!/^\d{6,12}$/.test(id))throw Error('Invalid game')
  const controller=new AbortController()
  const timer=setTimeout(()=>controller.abort(),10000)
  try{
    const r=await fetch('https://site.api.espn.com/apis/site/v2/sports/'+routes[sport]+'/summary?event='+id,
      {cache:'no-store',credentials:'omit',signal:controller.signal})
    if(!r.ok)throw Error('ESPN unavailable')
    return await r.json()
  }finally{clearTimeout(timer)}
}
async function update(force=false){
  if(busy||!db.slips.some(tracking))return
  const now=Date.now()
  if(!force&&!db.slips.some(s=>s.legs.some(l=>(!s.archived||l.follow)&&db.games[l.id].next<=now)))return
  const token=generation,target=db
  busy=true;$('refresh').disabled=true
  try{
    await refresh(target,summary,now,force)
    if(token!==generation)return
    draw()
    save(target)
  }catch(e){if(token===generation)warn('Could not update stored slips. Check your connection and available space.')}
  finally{if(token===generation){busy=false;$('refresh').disabled=false}}
}
function replace(value){
  generation++;busy=false;$('refresh').disabled=false
  db=value;mode='all';selected='';draw();window.scrollTo(0,0)
}
async function imported(file){
  try{
    if(file.size>8*1024*1024)throw Error('Choose a smaller Slip Pulse export.')
    const input=JSON.parse((await file.text()).replace(/^\uFEFF/,''))
    const next=parse(input)
    const publicKey=input.applicationServerKey
    if(publicKey!=null&&(!/^[A-Za-z0-9_-]{87}$/.test(publicKey)||bytes(publicKey)[0]!==4))throw Error('Invalid desktop pairing key.')
    next.serverKey=publicKey||db.serverKey||null
    next.fileSaved=next.serverKey===db.serverKey&&db.fileSaved===true
    // Alerts come from the PC even while this viewer is closed. Do not duplicate them locally.
    next.alerts=false
    save(next)
    replace(next);warn('')
    notice('Imported '+next.slips.length+(next.slips.length===1?' slip.':' slips.'))
    update(true)
  }catch(e){warn('Import failed. '+(e instanceof SyntaxError?'Choose a valid JSON export.':e.message))}
}
function setup(){
  if($('menu').open)$('menu').close()
  if(!$('pairing').open)$('pairing').showModal()
  $('pairError').textContent=''
  for(const id of ['enable','savePair','download','renew'])$(id).hidden=true
  const info=$('pairMessage')
  if(!installed){
    info.textContent='Open this page in Safari. Use Share → Add to Home Screen. Open the new icon before importing and enabling alerts.'
  }else if(!db.serverKey){
    info.textContent='On the PC, choose Settings → Export for phone. Save a fresh JSON to OneDrive and import it here to start pairing.'
  }else if(!ready){
    info.textContent='Apple Web Push needs iOS 16.4 or later and an internet connection. If you just installed the app, reopen it from the Home Screen.'
  }else if(Notification.permission==='denied'){
    info.textContent='Allow notifications in iPhone Settings → Notifications → Slip Pulse. Then reopen the app.'
  }else if(!subscription){
    info.textContent='Allow Slip Pulse to notify you about player props, game lines and winning slips. Keep the desktop tracker running for these alerts.'
    $('enable').hidden=false
  }else if(!samePC()){
    info.textContent='This subscription belongs to a different desktop key. Replace it to use the PC from your latest export.'
    $('renew').hidden=false
  }else{
    info.textContent='1. Save Slip-Pulse-Pair.json to OneDrive using Save to Files.\n\n2. On your PC, open Settings → Phone alerts → Pair iPhone and choose that file. Apple will send a test notification.\n\nAlready paired? No further action is needed.'
    $('savePair').hidden=$('download').hidden=false
  }
}
async function enablePush(){
  if(!installed||!ready||!db.serverKey||subscription)return setup()
  $('enable').disabled=true
  try{
    // Call subscribe synchronously within the user's tap, before any awaits.
    subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes(db.serverKey)})
    db.fileSaved=false
    save(db);draw();setup()
  }catch(e){
    setup()
    $('pairError').textContent=e.name==='NotAllowedError'?'Allow notifications in iPhone Settings, then open Slip Pulse from its Home Screen icon.':'Could not subscribe. Check your connection and try again. '+e.name
  }finally{$('enable').disabled=false}
}
async function savePair(share){
  if(!samePC())return setup()
  const record={format:'slip-pulse-iphone/1',applicationServerKey:db.serverKey,subscription:subscription.toJSON()}
  const file=new File([JSON.stringify(record)],'Slip-Pulse-Pair.json',{type:'application/json'})
  try{
    if(share&&navigator.canShare?.({files:[file]})){
      await navigator.share({files:[file]})
    }else{
      const a=document.createElement('a')
      a.href=URL.createObjectURL(file);a.download=file.name
      document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000)
    }
    db.fileSaved=true;save(db);draw()
    $('pairMessage').textContent='On your PC choose Settings → Phone alerts → Pair iPhone. Select Slip-Pulse-Pair.json to send a test and switch to Apple. You can save the file again below.'
  }catch(e){if(e.name!=='AbortError')$('pairError').textContent='Try Download instead, then move the file to OneDrive using Files.'}
}
async function boot(){
  try{
    const stored=localStorage.getItem(STORE)
    if(stored)db=JSON.parse(stored)
  }catch(e){warn('Saved slips unavailable. Import your desktop export again.')}
  draw()
  if(!installed&&isiOS)$('install').hidden=false
  if('serviceWorker' in navigator){
    try{
      navigator.serviceWorker.addEventListener('message',e=>{
        if(e.data?.type==='hit'){notice(e.data.body);update(true)}
      })
      await navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'})
      registration=await navigator.serviceWorker.ready
      if('PushManager' in window&&'Notification' in window){
        subscription=await registration.pushManager.getSubscription()
        ready=true;draw()
        if($('pairing').open)setup()
      }
    }catch(e){warn('Push setup unavailable. Reopen from the Home Screen while online.')}
  }
}
$('all').onclick=$('back').onclick=()=>switchTo('all')
$('slips').onclick=()=>switchTo('slips')
$('game').onchange=e=>{if(e.target.value)selected=e.target.value;switchTo(e.target.value?'slips':'all')}
$('more').onclick=()=>$('menu').showModal()
$('close').onclick=()=>$('menu').close()
$('completed').onclick=()=>{$('menu').close();switchTo('completed')}
$('refresh').onclick=()=>update(true)
$('import').onclick=()=>{$('menu').close();$('picker').click()}
$('picker').onchange=e=>{const file=e.target.files[0];e.target.value='';if(file)imported(file)}
$('preview').onclick=()=>$('install').hidden=true
$('configure').onclick=setup
$('enable').onclick=enablePush
$('savePair').onclick=()=>savePair(true)
$('download').onclick=()=>savePair(false)
$('exit').onclick=()=>$('pairing').close()
$('renew').onclick=async()=>{
  try{
    if(!confirm('Stop the old subscription on this iPhone?'))return
    await subscription.unsubscribe()
    subscription=null;db.fileSaved=false;save(db);draw();setup()
  }catch(e){$('pairError').textContent='Unable to replace the previous subscription.'}
}
$('clear').onclick=()=>{
  if(!confirm('Remove the local slip list? Alerts are managed separately on the PC.'))return
  $('menu').close()
  const blank={games:{},slips:[],seen:{},alerts:false,serverKey:db.serverKey,fileSaved:db.fileSaved}
  save(blank);replace(blank)
}
main.onclick=e=>{if(e.target.dataset.go)$(e.target.dataset.go).click()}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)update()})
setInterval(()=>{if(!document.hidden)update()},5000)
boot();update(true)
