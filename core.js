// Slip Pulse tracking logic. No iOS APIs here, so saved feeds can be replayed in Node.
const routes = {NBA:'basketball/nba', NFL:'football/nfl', NHL:'hockey/nhl'}
const stats = {
  NBA:'PTS REB AST 3PM STL BLK TO RA PR PA',
  NHL:'SOG G A P SV',
  NFL:'PASS PTD CMP ATT RUSH CAR RECY LREC REC TD SACK INT TKL'
}
const key = n => n.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g,'')
const textOK = n => typeof n==='string' && n.trim().length>0
const propKey = l => JSON.stringify([l.id,key(l.name),l.k,l.op,l.t])
const marks = ['Pending','Close','Hit','Miss','Unknown','Push']
const terminal = ['Hit','Miss','Push','Unverified']
const gameLines = ['ML','SPREAD','TOTAL','TT','DTD']
const tracking = s => !s.archived || s.legs.some(l=>l.follow)

function parse(input){
  const rows=Array.isArray(input)?input:input?.slips
  const completed=input?.completed??[]
  if(!Array.isArray(rows)||!Array.isArray(completed)) throw Error('Choose a Slip Pulse JSON export.')
  const games={}
  const slips=[...rows,...completed].map((s,i)=>{
    const archived=i>=rows.length, title=s?.title||s?.name
    if(!textOK(title)||!Array.isArray(s.legs)||!s.legs.length ||
       (s.matches!=null && (!Array.isArray(s.matches)||s.matches.length!==s.legs.length)))
      throw Error('Check slip '+(i+1)+' and its matchups.')
    const legs=s.legs.map((l,j)=>{
      const fail=()=>{throw Error('Check '+title+', leg '+(j+1)+'.')}
      if(!l)fail()
      const [name,k,op,t]=Array.isArray(l)?l:[l.player||l.n,l.stat||l.k,l.direction||l.op,l.target??l.t]
      const match=s.matches?.[j]||[l.game_id||l.id||s.id,l.game||s.game]
      if(!Array.isArray(match))fail()
      const id=String(match[0]), game=match[1]
      const fallback=stats.NFL.split(' ').includes(k)||k==='DTD'?'NFL':
        stats.NHL.split(' ').includes(k)||k==='TT'?'NHL':'NBA'
      const sport=s.legSports?.[j]||l.sport||s.sport||games[id]?.sport||(archived?fallback:'NBA')
      if(!/^\d{6,12}$/.test(id)||!textOK(game)||!textOK(name)||!textOK(k)||!Number.isFinite(t))fail()
      const follow=archived&&s.early===true&&['Pending','Unknown','Close'].includes(l.result)
      if(!archived||follow){
        if(!Object.keys(routes).includes(sport)||(games[id]&&games[id].sport!==sport))fail()
        if(['ML','SPREAD','DTD'].includes(k)){
          if(op!=='team'||(k==='DTD'&&(sport!=='NFL'||t!==1))||(k==='ML'&&t!==0))fail()
        }else if(!['over','under'].includes(op)||(!['TOTAL','TT'].includes(k)&&
          (!stats[sport].split(' ').includes(k)||t<=0)))fail()
        if(!games[id]){
          const snap=input.scores?.[id]
          games[id]={id,sport,game:game.split(' · ')[0], label:typeof snap?.label==='string'?snap.label:'',
            checked:0, next:0, final:false, stale:!!snap}
        }
      }
      const [value,mark]=archived?[l.actual,l.result]:(input.rows?.[i]?.[j]||[])
      return {name,k,op,t,id,game,follow,v:Number.isFinite(value)?value:null,r:marks.includes(mark)?mark:'Pending'}
    })
    const result=archived?(terminal.includes(s.result)?s.result:'Unverified'):outcome(legs)
    return {title,legs,payout:Number.isFinite(s.payout)?s.payout:null,archived,result}
  })
  return {slips,games,alerts:input.pushEnabled!==true,seen:{},imported:Date.now()}
}

function box(d,sport,id){
  const c=d.header.competitions[0], state=c.status.type
  if(String(d.header.id||c.id)!==id||!['pre','in','post'].includes(state.state)||c.competitors.length!==2)
    throw Error('No matching ESPN game.')
  const teams=[...c.competitors].sort((a,b)=>Number(a.homeAway==='home')-Number(b.homeAway==='home'))
    .map(x=>({abbr:x.team.abbreviation,score:x.score,id:String(x.team.id)}))
  const players=new Map()
  for(const team of d.boxscore?.teams||[]){
    const club=teams.find(x=>x.id===String(team.team.id))
    const count=team.statistics?.find(s=>s.name==='defensiveTouchdowns')?.displayValue
    if(club&&/^\d+$/.test(count))club.dtd=Number(count)
  }
  for(const team of d.boxscore?.players||[]){
    const groups=team.statistics||[]
    const hasInt=groups.some(g=>g.name==='interceptions'&&g.labels?.includes('INT'))
    for(const group of groups){
      const cat=group.name
      for(const row of group.athletes||[]){
        const name=row.athlete?.displayName
        if(!name||row.didNotPlay||!row.stats?.length)continue
        const aid=row.athlete.id||name
        const p=players.get(aid)||{name}
        players.set(aid,p)
        const raw={}, fields={}
        ;(group.labels||[]).forEach((k,i)=>raw[k.trim().toUpperCase()]=row.stats[i])
        ;(group.keys||[]).forEach((k,i)=>fields[k]=row.stats[i])
        function put(k,v){if(/^-?(?:\d+(?:\.\d+)?|\.5)$/.test(String(v)))p[k]=Number(v)}
        if(sport==='NBA'){
          for(const k of ['PTS','AST','STL','BLK'])put(k,raw[k])
          put('REB',raw.REB??raw.TREB)
          put('TO',raw.TO??raw.TOV)
          for(const label of ['3PT','3PM-A','3PTM-A','3P','3PM','3PTM']){
            const pair=/^(\d{1,3})(?:\s*[-–—/]\s*(\d{1,3}))?$/.exec(String(raw[label]).trim())
            if(!pair)continue
            const att=pair[2]??raw['3PA']??raw['3PTA']
            if(!/^\d+$/.test(att)||+pair[1]<=+att)put('3PM',pair[1])
            break
          }
          for(const [k,a,b] of [['PR','PTS','REB'],['PA','PTS','AST'],['RA','REB','AST']])
            put(k,p[a]+p[b])
        }else if(sport==='NHL'){
          put('G',fields.goals??raw.G)
          put('A',fields.assists??raw.A)
          put('SV',fields.saves??raw.SV)
          put('P',p.G+p.A)
          // ESPN's NHL label SOG denotes shootout goals, S denotes shots.
          put('SOG',fields.shotsTotal??raw.S)
        }else{
          if(cat==='passing'){
            put('PASS',raw.YDS); put('PTD',raw.TD)
            const pair=/^(\d+)\/(\d+)$/.exec(raw['C/ATT'])
            if(pair){put('CMP',pair[1]);put('ATT',pair[2])}
          }
          if(cat==='rushing'||cat==='receiving'){
            put(cat==='rushing'?'RUSH':'RECY',raw.YDS)
            if(cat==='receiving'){put('LREC',raw.LONG);put('REC',raw.REC)}
            else put('CAR',raw.CAR)
            if(/^\d+$/.test(raw.TD))p.TD=(p.TD||0)+Number(raw.TD)
          }
          if(cat==='defensive'){
            put('SACK',raw.SACKS);put('TKL',raw.TOT)
            if(hasInt&&p.INT==null)p.INT=0
          }
          if(cat==='interceptions')put('INT',raw.INT)
        }
      }
    }
  }
  const phase=state.shortDetail||state.description||''
  const pre=state.state==='pre', final=!!state.completed, live=state.state==='in'
  const score=teams.map(x=>x.abbr+(pre?'':' '+(x.score??'–'))).join(pre?' @ ':' · ')
  return {teams,players:[...players.values()],final,live,pre,label:score+'   '+phase}
}

function grade(l,g){
  const {name,k,op,t}=l
  if(!g||(!g.final&&!g.live))return [null,'Pending']
  const a=g.teams.find(x=>x.abbr===name),b=g.teams.find(x=>x!==a)
  if(['ML','SPREAD','TOTAL','TT'].includes(k)){
    if((!a&&k!=='TOTAL')||g.teams.some(x=>!/^\d+$/.test(x.score)))return [null,'Unknown']
    const v=k==='TOTAL'?g.teams.reduce((s,x)=>s+Number(x.score),0):k==='TT'?+a.score:a.score-b.score
    const edge=(k==='TOTAL'||k==='TT')?(v-t)*(op==='under'?-1:1):v+t
    return [v,!g.final?'Pending':edge>0?'Hit':edge<0?'Miss':'Push']
  }
  const found=g.players.filter(p=>key(p.name)===key(name))
  const v=k==='DTD'?a?.dtd:found.length===1?found[0][k]:null
  if(v==null)return [null,'Unknown']
  if(op==='under')return [v,v>=t?'Miss':g.final?'Hit':'Pending']
  return [v,v>=t?'Hit':g.final?'Miss':'Pending']
}

function outcome(legs){
  if(legs.some(l=>l.r==='Miss'))return 'Miss'
  if(legs.every(l=>['Hit','Push'].includes(l.r)))return legs.some(l=>l.r==='Hit')?'Hit':'Push'
  return 'Open'
}

function lineText(l){
  if(l.k==='ML')return 'Moneyline'
  if(l.k==='SPREAD')return 'Spread '+(l.t>0?'+':'')+l.t
  if(l.k==='DTD')return 'Defense TD'
  if(['TT','TOTAL'].includes(l.k))return (l.k==='TT'?'Team total ':'')+(l.op==='over'?'Over ':'Under ')+l.t
  return l.k+' '+(l.op==='under'?'< '+l.t:l.t+'+')
}

// One fetch per game, even when several slips reference the same prop.
// The first successful sample is a silent baseline. Corrections update the
// display without ringing a second time for the same achievement.
async function refresh(db,load,now,force=false){
  const active=db.slips.filter(tracking)
  const ids=[...new Set(active.flatMap(s=>s.legs.filter(l=>!s.archived||l.follow).map(l=>l.id)))]
  const queue=ids.filter(id=>force||now>=db.games[id].next)
  const updates=new Map(), hits=[]
  async function worker(){
    while(queue.length){
      const id=queue.shift(), game=db.games[id]
      try{updates.set(id,box(await load(game.sport,id),game.sport,id))}
      catch(e){game.stale=true; game.next=now+20000}
    }
  }
  await Promise.all(Array.from({length:Math.min(4,queue.length)},worker))
  const prior=new Set(ids.filter(id=>db.games[id].checked))
  for(const [id,g] of updates){
    const game=db.games[id]
    game.finalAt=g.final?(game.finalAt||now):null
    Object.assign(game,{label:g.label,final:g.final,live:g.live,checked:now,stale:false,
      next:now+(g.final?40000:g.live?10000:60000)})
  }
  for(const s of active){
    const wasReady=s.legs.every(l=>prior.has(l.id))
    for(const l of s.legs){
      if(s.archived&&!l.follow)continue
      const g=updates.get(l.id)
      if(!g)continue
      ;[l.v,l.r]=grade(l,g)
      if(s.archived&&g.final)l.follow=false
      if(l.r!=='Hit')continue
      const tag=propKey(l)
      if(prior.has(l.id)&&!db.seen[tag]&&db.alerts){
        const subject=l.k==='TOTAL'?l.game:l.name
        hits.push({title:gameLines.includes(l.k)?'Game line hit':'Prop hit',body:subject+' · '+lineText(l)})
      }
      db.seen[tag]=true
    }
    if(s.archived)continue
    s.result=outcome(s.legs)
    if(s.result==='Hit'&&s.legs.every(l=>db.games[l.id].checked)&&!s.notified){
      if(wasReady&&db.alerts)hits.push({title:'Slip hit',body:s.title})
      s.notified=true
    }
    // Keep the desktop's one-minute correction window before archiving.
    const settled=l=>{
      const g=db.games[l.id]
      return g.final&&!g.stale&&g.checked-g.finalAt>=60000
    }
    if(s.legs.every(settled)||s.legs.some(l=>l.r==='Miss'&&settled(l))){
      s.archived=true
      for(const l of s.legs)l.follow=!db.games[l.id].final&&!terminal.includes(l.r)
      if(s.result==='Open')s.result='Unverified'
    }
  }
  return hits
}
