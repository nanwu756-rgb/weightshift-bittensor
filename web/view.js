// One local document. All strings originating from file uploads are escaped.
const $=q=>document.querySelector(q)
const paths={
  import:'M12 16V3M7 8l5-5 5 5M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5',
  export:'M12 3v13M7 11l5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
  guide:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  chart:'M3 18l5-7 4 3 7-10M15 4h5v5M3 21h18',
  report:'M6 2h9l5 5v15H4V2zM14 2v6h6M8 12h8M8 16h6',
  reset:'M3 11a9 9 0 1 1 2 7M3 5v6h6',
  down:'M6 9l6 6 6-6', arrow:'M4 12h16m-6-6 6 6-6 6', next:'M9 6l6 6-6 6',prev:'M15 6l-6 6 6 6',
  sub:'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  x:'M6 6l12 12M6 18 18 6',block:'M8 3h8l5 5v8l-5 5H8l-5-5V8zM12 8v5m0 3v.1',
  pass:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M8 12l3 3 5-6',
  info:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 11v5m0-9v.2',
  sliders:'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h3m4 0h11M7 4h4v4H7zM13 10h4v4h-4zM6 16h4v4H6z',
  shield:'M12 2q4 3 9 3v6q0 7-9 11-9-4-9-11V5q5 0 9-3M8 11l3 3 5-5',
  zoom:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6',
  bolt:'M14 2 4 14h7l-1 8 10-12h-7z',
  code:'M7 7l-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
  cube:'M12 2l9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10'
}
const icon=(k,w=17)=>`<svg aria-hidden="true" width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[k]}"/></svg>`
const brand=`<svg width="34" height="34" viewBox="0 0 40 40" fill="none" aria-hidden="true"><rect width="40" height="40" rx="11" fill="#5445ED"/><path d="M6 13h5l4 13 5-15h5l-7 19h-6z" fill="white"/><path d="M22 30 29 10h5l-7 20z" fill="#B7F2E7"/></svg>`
const safe=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
let zh=['#zh','#zh-mainnet','#zh-cases'].includes(location.hash)
const t=(en,cn)=>zh?cn:en
const number=(v,d=2)=>v!==0&&Math.abs(v)<0.5*10**-d&&d<6?(Math.abs(v)<5e-7?v.toExponential(2):v.toFixed(6)):v.toFixed(d)
const pct=(v,d=2)=>number(v,d)+'%'
const prop=v=>v>0&&v<0.00005?(v<1e-8?'&lt;0.000001%':pct(v*100,6)):pct(v*100)
const diff=v=>Math.abs(v)<1e-10?'0.00':(v<0?'−':'+')+number(Math.abs(v))
const color=v=>Math.abs(v)<1e-10?'muted':v<0?'negative':'positive'
const nameOf=s=>'SN'+s.netuid+' · '+safe(s.name||t('Imported','导入数据'))
const blockNum=s=>'#'+s.block.toLocaleString('en-US')
const details=(s)=>`${nameOf(s)} &nbsp; / &nbsp; ${blockNum(s)}`
const tab=(view,ico,label)=>`<button data-act="tab" data-id="${view}" class="tab ${state.view===view?'active':''}" aria-pressed="${state.view===view}">${icon(ico)}${label}</button>`
const btn=(a,txt,cl='',title='')=>`<button class="${cl}" data-act="${a}" ${title?'title="'+title+'" aria-label="'+title+'"':''}>${txt}</button>`
let state,loaded=null,pageSize=12,filter='all',query='',count=pageSize,busy=false,flashTimer
function reset() {
  state={s:embedded[0],kind:mixed?'mixed':'sharpen',amount:2,limits:{...defaults},view:'sim',n:0}
  loaded=null
  recalc()
}
function alertUser(msg,err=false) {
  clearTimeout(flashTimer)
  const el=$('#toast')
  el.textContent=msg
  el.hidden=false
  el.className=err?'err':''
  flashTimer=setTimeout(()=>el.hidden=true,err?6500:3000)
}
const yieldUI=()=>new Promise(resolve=>setTimeout(resolve,0))
async function recalc(next=state) {
  if (busy) return
  busy=true
  try {
    const {s,kind,amount,limits}=next
    const candidate=kind==='custom'?next.custom:kind==='mixed'?mixed:kind==='topk'?topK(s,next.voter,amount):scenario(s,kind,amount)
    const r=prepare(s,candidate,limits)
    let started=performance.now()
    const points=[]
    for(let i=0;i<=r.order.length;i++) {
      points.push(r.step(i).point)
      if(performance.now()-started>48) {
        $('main').inert=true
        alertUser(t('Replaying','正在回放')+' '+i+' / '+r.order.length)
        await yieldUI()
        started=performance.now()
      }
    }
    const run={...r,points,...summarize(points)}
    const n=run.first??run.order.length
    let tune=null
    if(run.first!==null && s.validators.length*(s.miners.length+s.validators.reduce((a,v)=>a+v.weights.length,0))<90000)
      tune=calibration(s,kind,amount,limits)
    const orders=analyzeOrders(s,candidate,limits)
    state={...next,candidate,run,n,tune,orders}
    filter='all';query='';count=pageSize
    $('#toast').hidden=true
    draw()
  } catch(e) {
    alertUser(e.message,true)
  } finally { $('main').inert=false;busy=false }
}
const label=k=>Array.isArray(k)?t('Custom sequence','指定顺序'):({
  mixed:t('Mixed rollout','混合升级'),
  topk:t('Top K · one validator','单个验证者 · 前 K 名'),
  sharpen:t('Sharpen scores','强化高分'),prune:t('Trim small weights','裁剪低权重'),shift:t('UID offset','UID 错位'),
  empty:t('Clear weight rows','清空权重行'),control:t('No change','原样对照'),custom:t('Imported candidate','自定义候选权重'),
  largest:t('Largest stake first','质押从高到低'),smallest:t('Smallest stake first','质押从低到高'),uid:t('Ascending UID','UID 升序'),
  moved:t('Incentive moved','转移份额'),drop:t('Largest loss','最大单户降幅'),lost:t('Miners lost','归零矿工'),emptyGate:t('No rank left','有效得分为空'),baseline:t('Empty baseline','基线得分为空')
})[k]
const reason=k=>k==='cleared'?t('Validator votes cleared','有效投票被清空'):label(k==='empty'?'emptyGate':k)
const options=(items,value,fn=label)=>items.map(k=>`<option value="${k}" ${k===value?'selected':''}>${fn(k)}</option>`).join('')
const select=(id,desc,opts,prefix='')=>`<label class="field">${desc}<span class="select">${prefix}<select aria-label="${desc}" id="${id}" class="${prefix?'padded':''}">${opts}</select>${icon('down',16)}</span></label>`
function inputs() {
  const {s,kind,amount,limits,run,custom}=state
  const sets=loaded?[...embedded,loaded]:embedded
  const changes=[...strategies]
  if(mixed&&s===embedded[0]) changes.splice(2,0,'mixed')
  const voters=s.validators.filter(row=>row.weights.length)
  if(voters.length) changes.splice(1,0,'topk')
  if(custom) changes.push('custom')
  const selections=['largest','smallest','uid']
  if(Array.isArray(limits.order)) selections.unshift('path')
  const desc={
    topk:t('Keep the highest scores and ties for one validator. All other rows stay fixed.','仅修改一个验证者，保留前 K 名和同分项。其他行保持原样。'),
    mixed:t('Simulate two validators softening scores (x⁰·⁶) and three sharpening them (x³).','模拟两位验证者平滑评分（0.6 次幂），另三位强化高分（3 次幂）。'),
    sharpen:t('Raise each weight to a power, then quantize to u16.','对每个权重取幂，然后量化为 u16。'),
    prune:t('Remove votes below a fraction of the row maximum.','移除低于每行最大权重指定比例的投票。'),
    shift:t('Move each vote to the next listed UID, wrapping at the end.','把每票移到下一个目标 UID，末尾回到首位。'),
    control:t('Keep every original weight unchanged.','保留所有原始权重。'),
    empty:t('Replace each row with zero votes. Stake stays active.','每行清零，仍保留活跃质押。'),
    custom:t('Only the imported rows change. All other validators stay fixed.','只替换导入的行，其他验证者保持原样。')
  }
  const gate=(key,unit,max,step)=>`<label class="gate"><span>${label(key)}</span><span class="valueInput"><input type="number" step="${step}" min="0" max="${max}" value="${limits[key]}" data-key="${key}" aria-label="${label(key)}"><small>${unit}</small></span></label>`
  return `<section class="panel controls">
    <div class="row"><h2>${icon('sliders')}${t('Configuration','回放设置')}</h2>${btn('reset',icon('reset'),'plain',t('Reset all','全部重置'))}</div>
    <div class="settings">
    <div>${select('network',t('Subnet snapshot','子网快照'),options(sets.map((_,i)=>i),sets.indexOf(s),i=>nameOf(sets[i])),icon('sub',17))}
    <button class="mini hint" data-act="source">${blockNum(s)} · ${s.validators.length} ${t('validators','个验证者')} ${icon('info',14)}</button></div>
    <div>${select('scenario',t('Candidate change','候选改动'),options(changes,kind))}
    <div class="hint">${desc[kind]}</div></div>
    ${kind==='topk'?`<div>${select('voter',t('Validator','验证者'),options(voters.map(v=>v.uid),state.voter,uid=>'UID '+uid+' · '+prop(voters.find(v=>v.uid===uid).stake/s.validators.reduce((n,v)=>n+v.stake,0))))}
    <div class="kPicker"><label for="keep">Top K</label><input id="keep" type="number" min="1" max="4096" step="1" value="${amount}">
    ${amount<4096?btn('plusK',t('Try top ','试用前 ')+(amount+1),'soft'):''}</div>
    <div class="hint">${t('Votes kept','保留投票')} · ${state.candidate.rows[0].weights.length} / ${voters.find(v=>v.uid===state.voter).weights.length}</div></div>`:''}
    ${['sharpen','prune'].includes(kind)?`<label class="slider">
      <span class="row">${kind==='sharpen'?t('Exponent','指数'):t('Cutoff','截断点')}<output>${kind==='sharpen'?number(amount,1):amount+'%'}</output></span>
      <input type="range" aria-label="${kind}" id="amount" ${kind==='sharpen'?'min="1" max="4" step="0.1"':'min="0" max="100" step="1"'} value="${amount}" style="--fill:${kind==='sharpen'?(amount-1)/3*100:amount}%"></label>`:''}
    <div>${select('order',t('Rollout order','升级顺序'),options(selections,Array.isArray(limits.order)?'path':limits.order,k=>k==='path'?t('Custom sequence','指定顺序'):label(k)))}
    ${Array.isArray(limits.order)?'<div class="hint">UID '+limits.order.join(' → ')+'</div>':''}</div>
    </div>
    <div class="gates">
    <div class="row"><h2>${icon('shield')}${t('Release gates','发布阈值')}</h2>${btn('guide',icon('info',16),'plain',t('Gate definitions','规则释义'))}</div>
    ${gate('moved','%',100,'any')}${gate('drop','pp',100,'any')}${gate('lost',t('UIDs','人'),4096,1)}
    <div class="hint">${t('Every step must stay within all three limits.','每一步都须符合三项限制。')}</div></div>
    </section>`
}
function badge(blocked){
  return `<span class="badge ${blocked?'red':'green'}">${icon(blocked?'block':'pass',15)}${blocked?t('Blocked','已拦截'):t('Passed','已通过')}</span>`
}
function draw() {
  const {s,run,view,kind,tune}=state
  document.documentElement.lang=zh?'zh-CN':'en'
  $('header').innerHTML=`<div class="wrap nav">
   <div class="brand">${brand}Weightshift</div>
   <nav>${tab('sim','chart',t('Replay','回放'))}${tab('cases','sub',t('Cases','子网案例'))}${tab('report','report',t('Report','报告'))}${tab('chain','cube',t('Mainnet','主网验证'))}</nav>
   <div class="tools">
   ${btn('lang',t('中文','EN'),'plain lang')}
   ${btn('guide',icon('guide')+'<span>'+t('Guide','说明')+'</span>','plain',t('Guide','使用说明'))}
   <i></i>${btn('import',icon('import')+'<span>'+t('Import','导入')+'</span>','outline',t('Import','导入'))}
   ${['chain','cases'].includes(view)?btn('toReplay',icon('chart')+'<span>'+t('Back to replay','回到回放')+'</span>','primary',t('Back to replay','回到回放')):btn('export',icon('export')+'<span>'+t('Export case','导出案例')+'</span>','primary',t('Export case','导出案例'))}
   </div></div>`
  if(view==='chain'||view==='cases'){
    $('main').innerHTML=view==='chain'?chainPage():fieldPage()
    $('footer').innerHTML=''
    return
  }
  const block=run.status==='BLOCK'
  const first=run.points[run.first]
  const idle=kind==='prune'&&state.candidate.rows.every((v,i)=>v.weights.length===s.validators[i].weights.length)
  const title=t('Validator release check','验证者发布检查')
  const summary=block?`${t('First breach at step','首次超限在第')} <strong>${first.n}</strong>${t('',' 步')} · ${first.violations.map(reason).join(' + ')}`:
    idle?t('All steps passed. This cutoff removes no votes.','已通过。这个阈值未移除任何投票。'):t('All rollout steps passed the current gates.','全部升级步骤通过当前规则。')
  $('main').innerHTML=`<div class="wrap">
    <div class="hero">
    <div><div class="title"><h1>${view==='sim'?title:t('Gate report','检查报告')}</h1>${badge(block)}</div>
    <div class="subtext">${summary}</div></div>
    ${view==='report'?btn('json',icon('export')+t('Report JSON','报告 JSON'),'outline'):
    block&&!run.points.at(-1).violations.length?btn('route',icon('bolt',16)+t('Find passing order','寻找可通过的顺序')+icon('arrow',15),'soft'):
    tune?btn('tune',icon('bolt',16)+t('Test passing ','试用可通过的')+(kind==='sharpen'?t('exponent ','指数 ')+number(tune.value,1):t('cutoff ','阈值 ')+tune.value+'%')+icon('arrow',15),'soft'):
    btn('toReport',t('View full report','查看完整报告')+icon('arrow',16),'outline')}</div>
    ${view==='sim'?`<div class="workspace"><aside>${inputs()}</aside><div class="results"><section class="panel plot"></section><section class="panel deltas"></section></div></div>`:report()}
    </div>`
  $('footer').innerHTML=`<div class="wrap"><span>Weightshift 1.2 &nbsp; · &nbsp; Bittensor Yuma &nbsp; · &nbsp; ${t('Modeled incentive shares only','只模拟激励份额')}</span>${btn('source',details(s),'plain')}</div>`
  if(view==='sim'){drawPlot();drawTable()}
}

function drawPlot() {
  const {run,n,limits}=state
  const p=run.points[n],end=run.order.length
  const metric=(key,value,unit,caption)=>`<div class="metric"><div>${caption||label(key)}</div><b>${value}<small>${unit}</small></b>${p.violations.includes(key)?'<i></i>':''}</div>`
  $('.plot').innerHTML=`<div class="row"><h2>${t('Rollout impact','升级影响')}<span class="protocol">Bittensor · Yuma</span></h2><div class="row steps">
    <span class="stepUID ${p.violations.length?'negative':'positive'}">${n?'UID '+p.uid:t('Baseline','基线')} · ${p.violations.length?t('Fail','超限'):t('Pass','通过')}</span>
    <button data-act="move" data-id="${n-1}" ${!n?'disabled':''} aria-label="${t('Previous step','上一步')}">${icon('prev',15)}</button>
    <b>${t('Step','步骤')} ${n} <span>/ ${end}</span></b>
    <button data-act="move" data-id="${n+1}" ${n===end?'disabled':''} aria-label="${t('Next step','下一步')}">${icon('next',15)}</button></div>
    </div><div class="stats">${metric('moved',number(p.moved),'%')}${metric('drop',number(p.drop),' pp')}${metric('lost',p.lost,'')}${metric('stake',number(p.stake),'%',t('Stake updated','已升级质押'))}</div>
    <div id="graph" role="group" aria-label="${t('Incentive moved by step','按步骤展示转移份额')}"></div>
    <div class="row legend"><div class="keys"><span><i></i>${t('Moved','转移份额')}</span><span class="limit"><i></i>${t('Limit','上限')} ${limits.moved}%</span></div>
    <div class="jumps">${run.first!==null?btn('first',t('First breach','首次超限'),'link'):''}${btn('peak',t('Peak','峰值'),'link')}${btn('end',t('Final','最终'),'link')}</div></div>
    ${p.cleared?`<div class="warning">${reason('cleared')} · UID ${p.clearedUids.join(', ')}<br>${t('Rank retained','保留得分')} ${prop(run.base.retained)} → ${prop(p.retained)}</div>`:''}
    ${orderStrip()}`
  drawGraph()
}
function drawGraph() {
  if(!$('#graph')) return
  const {run,n,limits}=state
  const points=run.points,max=points.length-1
  const width=Math.max(200,$('#graph').clientWidth),height=$('#graph').clientHeight,l=45,r=17,top=17,base=height-29
  const largest=Math.max(run.peak,limits.moved,0.1)
  const upper=([0.1,0.2,0.4,0.8,1,2,4,6,8,10,12,16,20,24,32,40,50,60,80,100].find(v=>v>=largest*1.035)??100)
  const x=i=>l+i/max*(width-l-r),y=v=>base-v/upper*(base-top)
  const path=points.map((p,i)=>(i?'L':'M')+x(i)+' '+y(p.moved)).join(' ')
  const skip=Math.max(1,Math.ceil(36*max/(width-l-r)))
  const active=points[n]
  const cx=x(n),cy=y(active.moved)
  const mark=active.violations.length?'#e6465c':'#5747ee'
  const line=(a,b,c,d,stroke,dash='')=>`<path d="M${a} ${b}L${c} ${d}" fill="none" stroke="${stroke}" stroke-dasharray="${dash}"/>`
  $('#graph').innerHTML=`<svg width="100%" height="100%" aria-hidden="true">
    <defs><linearGradient id="area" x1="0" x2="0" y1="0" y2="1"><stop stop-color="#6654FF" stop-opacity=".22"/><stop offset="1" stop-color="#776BFF" stop-opacity=".015"/></linearGradient></defs>
    ${[0,1,2,3,4].map(i=>{const v=i*upper/4;return line(l,y(v),width-r,y(v),'#e6e8f0')+`<text x="${l-11}" y="${y(v)+4}" text-anchor="end">${Number(v.toFixed(3))}%</text>`}).join('')}
    <path d="${path} L${x(max)} ${base}L${l} ${base}Z" fill="url(#area)"/>
    ${line(l,y(limits.moved),width-r,y(limits.moved),'#e54d62','5 4')}
    ${line(cx,top,cx,base,'#8f89bc','3 3')}
    <path d="${path}" fill="none" stroke="#5847ED" stroke-width="2.8" stroke-linejoin="round"/>
    ${points.map((p,i)=>`${max<32||i===run.first?`<circle cx="${x(i)}" cy="${y(p.moved)}" r="3.8" fill="${i===run.first?'#e6465c':'#fff'}" stroke="${i===run.first?'#e6465c':'#5847ed'}" stroke-width="2"/>`:''}
    ${i===n||((i%skip===0||i===max)&&Math.abs(x(i)-cx)>25&&(i===max||x(max)-x(i)>25))?`<text x="${x(i)}" y="${height-7}" class="${i===n?'chosen':''}" text-anchor="middle">${i}</text>`:''}`).join('')}
    <circle cx="${cx}" cy="${cy}" r="11" fill="${mark}" fill-opacity=".15"/>
    <circle cx="${cx}" cy="${cy}" r="6" fill="${mark}" stroke="white" stroke-width="2"/>
    </svg>
    <input id="scrub" aria-label="${t('Select rollout step','选择升级步骤')}" type="range" min="0" max="${max}" value="${n}" style="left:${l-7}px;width:${width-r-l+14}px">`
}
function drawTable() {
  const {run,n}=state,p=run.points[n]
  $('.deltas').innerHTML=`<div class="row tableHead">
    <h2>${t('Miner impact','矿工影响')} <span class="numTag">${state.s.miners.length}</span></h2>
    <div class="filter"><label>${icon('zoom',15)}<input aria-label="${t('Filter by UID','筛选 UID')}" placeholder="UID" inputmode="numeric" id="search" value="${safe(query)}"></label>
    <span class="select"><select id="filter" aria-label="${t('Show miners','显示矿工')}">${options(['all','loss','gain','lost','subunit'],filter,k=>({all:t('All miners','全部矿工'),loss:t('Losses','下降'),gain:t('Gains','上升'),lost:label('lost'),subunit:t('Below 1 u16','不足 1 单位')})[k])}</select>${icon('down',14)}</span></div>
    </div><div id="rows"></div>`
  drawRows()
}
function drawRows(){
  const {run,n}=state
  const changes=run.step(n).changes
  const a=changes.filter(m=>String(m.uid).includes(query.trim()) && (filter==='all'||filter==='loss'&&m.delta< -1e-10||filter==='gain'&&m.delta>1e-10||filter==='lost'&&m.disappears||filter==='subunit'&&m.after>0&&Math.floor(m.after*65535)===0))
    .sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta)||a.uid-b.uid)
  const span=Math.max(0.000001,...changes.map(m=>Math.abs(m.delta)))
  $('#rows').innerHTML=`<table class="minerTable"><thead><tr><th>${t('Miner','矿工')}</th><th>${t('Baseline','基线')}</th><th>${t('Step','步骤')} ${n}</th><th class="barCell">${t('Share change','份额变化')}</th><th>${t('Delta','变化')} (pp)</th><th></th></tr></thead><tbody>
    ${a.slice(0,count).map(m=>`<tr data-act="miner" data-id="${m.uid}"><td><button>UID ${m.uid}${m.disappears?'<em>'+t('Lost','归零')+'</em>':''}</button></td><td>${prop(m.before)}</td><td>${prop(m.after)}</td>
    <td class="barCell"><div class="bar"><i class="${m.delta<0?'minus':'plus'}" style="width:${Math.abs(m.delta)/span*50}%"></i></div></td>
    <td class="${color(m.delta)}">${diff(m.delta)}</td><td>${icon('next',14)}</td></tr>`).join('')}</tbody></table>
    ${a.length?'':`<p class="none">${t('No miners match this filter.','没有符合条件的矿工。')}</p>`}
    ${a.length>count?btn('more',t('Show more','显示更多')+' · '+(a.length-count),'more'):''}`
}
function report() {
  const {s,run,candidate,kind,limits}=state
  const p=run.points.at(-1)
  return `<section class="panel summary">
    <div class="row"><h2>${details(s)}</h2><span class="hint">${label(kind)} · ${label(limits.order)}</span></div>
    <div class="stats"><div class="metric">${t('Peak moved','最大转移')}<b>${pct(run.peak)}</b></div><div class="metric">${t('Final moved','最终转移')}<b>${pct(p.moved)}</b></div><div class="metric">${t('Updated rows','更新行数')}<b>${candidate.rows.length} / ${s.validators.length}</b></div><div class="metric">${t('Steps blocked','超限步数')}<b>${run.points.filter(x=>x.violations.length).length}</b></div></div>
    <div class="hint">${label('moved')} ≤ ${limits.moved}% &nbsp; · &nbsp; ${label('drop')} ≤ ${limits.drop} pp &nbsp; · &nbsp; ${label('lost')} ≤ ${limits.lost}</div>
    </section>
    <section class="panel report"><div class="tableHead row"><h2>${t('Step audit','逐步检查')}</h2><span class="hint">${t('Select a step to replay it','点击步骤查看详情')}</span></div>
    <div class="overflow"><table><thead><tr>${[t('Step','步骤'),t('Validator','验证者'),t('Stake updated','已升级质押'),label('moved'),label('drop'),label('lost'),t('Result','结果')].map(x=>'<th>'+x+'</th>').join('')}</tr></thead>
    <tbody>${run.points.map(p=>`<tr data-act="inspect" data-id="${p.n}"><td><button>${p.n} ${icon('next',14)}</button></td><td>${p.n?'UID '+p.uid:'–'}</td><td>${pct(p.stake)}</td><td>${pct(p.moved,3)}</td><td>${number(p.drop,3)} pp</td><td>${p.lost}</td><td>${p.violations.length?'<span class="negative">'+p.violations.map(reason).join(' · ')+'</span>':'<span class="positive">'+t('Passed','通过')+'</span>'}</td></tr>`).join('')}</tbody></table></div></section>
    <section class="panel summary"><h2>${icon('code')}${t('Reproduce in CI','在 CI 中复现')}</h2><p>${t('Export this case and run from the project root. Exit 1 blocks a release. Exit 2 indicates invalid input.','导出案例并从项目根目录执行。退出码 1 表示拦截，2 表示输入有误。')}</p><pre>node cli.mjs check ${fileName('case')} --format md</pre></section>`
}

function modal(title,body) {
  const el=$('dialog')
  el.innerHTML=`<div class="row modalHead"><h2 id="dialogtitle">${title}</h2>${btn('close',icon('x',20),'plain',t('Close','关闭'))}</div><article>${body}</article>`
  if(!el.open) el.showModal()
  el.scrollTop=0
}
function inspectMiner(uid) {
  const {n,run,s}=state
  const step=run.step(n)
  const c=step.changes.find(x=>x.uid===uid)
  const rows=explain(step,uid)
  const drop=c.supportAfter<s.kappa&&c.supportBefore>=s.kappa
  const msg=drop?t('Positive votes fell below κ. The consensus cap is zero, so no weight for this UID survives clipping.','投正权重的质押占比跌破 κ，共识上限归零，该 UID 的全部投票在裁剪后归零。'):
   c.capAfter===0?t('Support is below κ. No positive weight survives for this UID.','支持率低于 κ。这个 UID 没有正权重通过裁剪。'):
   t('The cap is the highest weight backed by at least κ of stake. Each vote is clipped to that cap. Rank is then normalized across all miners.','共识上限为至少 κ 比例质押支持的最高权重。先按上限裁剪每票，再将所有矿工的加权得分归一化。')
  const line=(name,x,y)=>`<div class="proof"><span>${name}</span><b>${prop(x)} ${icon('arrow',14)} ${prop(y)}</b></div>`
  modal(t('Miner','矿工')+' UID '+uid+' · '+t('Step ','步骤 ')+n,`
    <div class="row"><h3>${t('Incentive change','激励份额变化')}</h3><strong class="${color(c.delta)}">${diff(c.delta)} pp</strong></div>
    ${line(t('Incentive share','激励份额'),c.before,c.after)}
    ${line(t('Positive stake','正权重质押占比')+' (κ = '+prop(s.kappa)+')',c.supportBefore,c.supportAfter)}
    ${line(t('Consensus cap','共识上限'),c.capBefore,c.capAfter)}
    ${[c.before,c.after].some(v=>v>0&&Math.floor(v*65535)===0)?`<p class="note">${t('Stored precision · modeled u16','按存储精度换算 · 模型 u16')} <b>${Math.floor(c.before*65535)} → ${Math.floor(c.after*65535)}</b><br>${t('A positive share below 1/65535 truncates to zero. The incentive field alone cannot establish a payment.','小于 1/65535 的正份额会截断为零。仅凭激励字段无法确认实际发放。')}</p>`:''}
    <p class="note">${msg}</p>
    <h3>${t('Validator contributions','验证者贡献')}</h3>
    <p>${t('Before and after row weights, then the signed change in stake-weighted rank after clipping. Colored dots indicate upgraded rows.','先看投票权重变化，再看裁剪和质押加权后的得分变化。圆点代表已升级的行。')}</p>
    <div class="overflow"><table class="votes"><thead><tr><th>UID</th><th>${t('Stake','质押')}</th><th>${t('Before','原投票')}</th><th>${t('After','新投票')}</th><th>Δ ${t('Rank','得分')} (pp)</th></tr></thead>
    <tbody>${rows.map(v=>`<tr><td>${run.order.slice(0,n).includes(v.uid)?'<i></i>':''}${v.uid}</td><td>${prop(v.stake)}</td><td>${prop(v.before)}</td><td>${prop(v.after)}</td><td class="${color(v.rawDelta)}">${diff(v.rawDelta*100)}</td></tr>`).join('')}</tbody></table></div>`)
}
function guide(){
  modal(t('Replay guide','回放说明'),zh?`<h3>在升级前看清激励变化</h3><p>选一个子网快照，导入候选权重，或选择一个模拟改动。每一步只更新一位验证者，质押、资格和其他行保持固定。点击图表定位步骤，点击矿工查看各验证者的贡献。</p><h3>试试遗漏的矿工</h3><p>在 Chutes 上试试 10% 的低权重裁剪。看第 2 步，点击 UID 110，检查支持率为何跌破 κ。然后试用上方提示的更低阈值。</p>${btn('demo','载入此案例','soft')}
    <h3>只修改自己的一行</h3><p>打开“主网验证”，选择“测试前 30 名”。检查 UID 66，再试用前 31 名。可在任意快照的候选改动中选择“单个验证者 · 前 K 名”，指定有投票的验证者。边界同分都保留。</p>
    <h3>三项默认阈值</h3><p>转移份额是各矿工激励份额的总变差距离，等于份额增量或减量之和中较大的一项。单户降幅用百分点表示。归零矿工只统计基线至少占 0.1% 的矿工。有效得分为空，或验证者原有的有效投票全部被清空，均会拦截。</p><p>建议值按指数 0.1 或裁剪 1% 的间隔往下测试，取全部步骤通过的最高测试值。仅对较小输入显示。这些限制由使用者定义，和链上硬性限制无关。</p>
    <h3>接入自己的权重</h3><p>导入快照、候选行或完整案例。先加载相同子网和区块的快照。用报告对照每一步，再导出案例给本地命令行或 CI。文件在浏览器本地处理。</p>`:
    `<h3>Before a validator release</h3><p>Choose a pinned snapshot. Import candidate weights or use a simulated change. Each step replaces one validator row with stake and eligibility held fixed. Pick a chart point, then open a miner to trace its votes.</p>
    <h3>Try the missing miner case</h3><p>Trim small weights by 10% on Chutes. Open UID 110 at step 2 to see why its stake support fell below κ. Then try the lower passing cutoff.</p>${btn('demo','Load this case','soft')}
    <h3>Change your own row</h3><p>Open Mainnet, choose Test top 30, inspect UID 66, then try top 31. On any snapshot, choose Top K to keep one validator’s highest scores and ties.</p>
    <h3>Reading the gates</h3><p>Moved share is total variation distance, the larger of summed gains or losses including unassigned mass. Largest loss uses percentage points. Lost counts miners with at least 0.1% baseline incentive falling to zero. An empty allocation or a validator losing its last effective vote always blocks.</p>
    <p>Limits are local policy. For small cases, we test lower settings in 0.1 exponent or 1% cutoff steps and suggest the highest tested value passing every step. This does not guarantee a successful deployment.</p>
    <h3>Use your own weights</h3><p>Import a snapshot, a patch for the same subnet and block, or an entire saved case. Use the report to review every prefix. Export a case for the CLI or CI. Files stay in this tab.</p>`)
}
function source(){
  const {s}=state
  const hist=new Map(s.miners.map(m=>[m.uid,m.incentive]))
  const sum=s.miners.reduce((v,m)=>v+m.incentive,0)
  const dist=state.run.base.miners.reduce((v,m)=>v+Math.abs(m.incentive-hist.get(m.uid)/sum),0)/2
  modal(t('Snapshot details','快照详情'),`<h3>${details(s)}</h3>
  <p>${safe(s.source)} · ${safe(s.capturedAt)}<br>${s.validators.length} ${t('validators','个验证者')} · ${s.miners.length} ${t('targets','个目标')} · κ = ${prop(s.kappa)}</p>
  ${sum>0&&state.run.base.retained?`<p class="note">${t('Baseline distance to normalized observed incentives','基线与观测激励归一化后的差异')} &nbsp; <b>${pct(dist*100,4)}</b></p>`:''}
  <p>${t('Counterfactual single-mechanism Yuma replay. Current weights and the last settled incentives may represent different moments. Eligibility, unseen commits and fixed-point rounding can differ from the runtime.','单机制 Yuma 的假设性回放。当前权重与最近结算的激励时间可能不同，资格、未揭示的提交和定点舍入会与链上存在差异。')}</p>
  <p>${t('No dividends, emissions, trading or wallet operations. A passing case checks only the selected order and policy.','不计算分红和实际排放，不连接钱包。通过仅代表当前顺序和当前限制下未触发拦截。')}</p>
  ${btn('snapshot',icon('export')+t('Save snapshot','保存快照'),'outline')}
  <details><summary>Inter · SIL Open Font License</summary><pre>${safe(interLicense)}</pre></details>`)
}
function fileName(type) {
  return 'sn'+state.s.netuid+'-'+state.s.block+'-'+type+'.json'
}
function download(type,data) {
  const blob=new Blob([JSON.stringify(data)],{type:'application/json'})
  if(type!=='report'&&blob.size>byteLimit) throw Error('Combined case exceeds 6 MiB')
  const url=URL.createObjectURL(blob),a=document.createElement('a')
  a.href=url;a.download=fileName(type);a.click()
  setTimeout(()=>URL.revokeObjectURL(url),15000)
}
function move(n){
  if(n<0||n>state.run.order.length||busy) return
  state.n=n
  $('#tip').hidden=true
  drawPlot();drawTable()
}
function page(view) {state.view=view;draw();window.scrollTo(0,0)}
function handleAction(a,id,el) {
  const {s,candidate,run,limits,kind,tune}=state
  switch(a) {
    case 'lang': zh=!zh;draw();break
    case 'tab':page(id); break
    case 'toReport':page('report');break
    case 'toReplay':page('sim');break
    case 'guide':guide();break
    case 'source':source();break
    case 'demo':$('dialog').close();recalc({...state,s:embedded[0],kind:'prune',amount:10,view:'sim',custom:null,limits:{...defaults}});window.scrollTo(0,0);break
    case 'close':$('dialog').close();break
    case 'reset':reset();break
    case 'single': {
      const snap=observations.find(x=>x.netuid===51&&x.block===9756416)
      loaded=snap
      recalc({s:snap,kind:'topk',amount:30,voter:3,view:'sim',limits:{...defaults}})
      window.scrollTo(0,0)
      break
    }
    case 'plusK':recalc({...state,amount:state.amount+1});break
    case 'orders':orderDetails();break
    case 'field':launchField(id);break
    case 'caseHelp':caseHelp();break
    case 'chainhelp':modal(t('Repeat a public read','复现实网读取'),`<p>${t('Use a Python environment with the official SDK. Capture two finalized states for a settlement. The script verifies the Finney genesis hash and never calls a wallet.','使用已安装官方 SDK 的 Python 环境，读取结算前后的两个已最终确认区块。脚本验证 Finney 创世区块哈希，不调用钱包。')}</p><pre>python tools/live.py 64 --out observed.json
node cli.mjs check observed.json --scenario control</pre><p>${t('Select a row to see the exact historical block command. Import the resulting file to replay your own patch.','点击具体行查看指定历史区块的命令。导入得到的文件即可测试自己的权重。')}</p>`);break
    case 'best':$('dialog').close();recalc({...state,limits:{...limits,order:state.orders.bestOrder}});break
    case 'reviewBlock':openBlock(+id);break
    case 'useBlock': {
      const snap=observations[+id]
      loaded=snap
      $('dialog').close()
      recalc({s:snap,kind:'control',amount:2,view:'sim',limits:{...defaults}})
      window.scrollTo(0,0)
      break
    }
    case 'route': {
      const exact=state.orders.status==='exact'
      const trial=exact?{order:state.orders.bestOrder,peak:state.orders.bestPeak,checked:state.orders.checked}:plan(s,candidate,limits)
      if(!trial.order) {
        alertUser(trial.status==='budget'?t('Search budget reached. Result inconclusive.','达到搜索上限，结论未定。'):t('No order passes these gates.','没有满足这些规则的顺序。'))
        break
      }
      const verified=replay(s,candidate,{...limits,order:trial.order})
      if(verified.status!=='PASS') throw Error('Order verification failed')
      modal(exact?t('Lowest peak among passing orders','通过检查的最低峰值顺序'):t('Passing rollout found','找到通过检查的顺序'),`<h3>UID ${trial.order.join(' → ')}</h3>
       <p class="note">${t('Peak incentive moved','转移峰值')} &nbsp; <b>${pct(run.peak)} → ${pct(trial.peak)}</b></p>
       <p>${t('Only the sequence changes. The final weights and limits stay fixed. The full replay passed every step of this order.','只改变顺序，最终权重和限制保持不变。已复跑每一步并通过。')}</p>
       ${exact?comparePaths(run,verified):''}
       <p>${t('Subsets checked','已检查组合数')} · ${trial.checked} ${exact?' · '+state.orders.passing+' / '+state.orders.total+' '+t('orders pass','种顺序通过'):''}</p> ${btn('apply',t('Replay this order','按此顺序回放')+icon('arrow'),'primary')}`)
      $('dialog').proposal=trial.order
      break
    }
    case 'apply':$('dialog').close();recalc({...state,limits:{...limits,order:$('dialog').proposal}});break
    case 'tune':recalc({...state,amount:tune.value});break
    case 'move': {
      const forward=+id>state.n
      move(+id)
      const buttons=$('.steps').querySelectorAll('button')
      const target=buttons[+forward]
      ;(target.disabled?buttons[+!forward]:target).focus({preventScroll:true})
      break
    }
    case 'inspect':state.n=+id;page('sim');break
    case 'first':move(run.first);break
    case 'peak':move(run.worst);break
    case 'end':move(run.order.length);break
    case 'more':count+=50;drawRows();break
    case 'miner':inspectMiner(+id);break
    case 'import':$('#file').click();break
    case 'export':download('case',bundle(s,candidate,limits));break
    case 'json':download('report',evidence(run,s));break
    case 'snapshot':download('snapshot',s);break
  }
}
document.addEventListener('click',e=>{
  const el=e.target.closest('[data-act]')
  if(el&&!busy) try{handleAction(el.dataset.act,el.dataset.id,el)}catch(err){alertUser(err.message,true)}
})
async function importFile(file){
  if(!file) return
  if(file.size>byteLimit) throw Error('File exceeds 6 MiB')
  const doc=JSON.parse(await file.text())
  let s,custom,limits={...defaults}
  if(doc?.kind==='weightshift-case') {
    const result=unpack(doc)
    s=result.snapshot;custom=result.candidate;limits=result.limits
  } else if(doc?.rows) {
    s=state.s;custom=validateCandidate(s,doc);limits=Array.isArray(state.limits.order)?{...state.limits,order:'largest'}:state.limits
  } else s=validateSnapshot(doc)
  if(!embedded.includes(s)) loaded=s
  await recalc({s,custom,kind:custom?'custom':'control',amount:2,view:'sim',limits})
}
document.addEventListener('change',async e=>{
  if(busy) return
  const el=e.target,v=el.value
  const next={...state}
  if(el.id==='file'){
    const file=el.files[0]
    el.value=''
    try{await importFile(file)}catch(error){alertUser(error.message,true)}
    return
  }
  if(el.id==='network'){
    next.s=[...embedded,loaded][+v];next.custom=null
    if(['custom','mixed','topk'].includes(next.kind)) next.kind='control'
    if(Array.isArray(next.limits.order)) next.limits={...next.limits,order:'largest'}
  }else if(el.id==='scenario'){
    next.kind=v;next.amount=v==='prune'?10:2
    if(v==='topk'){
      next.voter=next.s.validators.filter(row=>row.weights.length).sort((a,b)=>b.stake-a.stake)[0].uid
      next.amount=3
    }
    if(Array.isArray(next.limits.order)) next.limits={...next.limits,order:'largest'}
  }
  else if(el.id==='voter') next.voter=+v
  else if(el.id==='keep'){
    if(!v||!el.validity.valid){el.value=state.amount;alertUser(t('K must be an integer from 1 to 4096.','K 须为 1 至 4096 的整数。'),true);return}
    next.amount=+v
  }
  else if(el.id==='order') next.limits={...state.limits,order:v}
  else if(el.id==='amount') next.amount=+v
  else if(el.dataset.key){
    if(v===''||!el.validity.valid){el.value=state.limits[el.dataset.key];alertUser(t('Outside the valid gate range','超出阈值可用范围'),true);return}
    next.limits={...state.limits,[el.dataset.key]:+v}
  }else if(el.id==='filter'){filter=v;count=pageSize;drawRows();return}
  else return
  await recalc(next)
  if(el.id) $('#'+el.id)?.focus({preventScroll:true})
})
document.addEventListener('input',e=>{
  const el=e.target
  if(el.id==='amount'){
    const level=+el.value
    $('output').textContent=state.kind==='sharpen'?number(level,1):level+'%'
    el.style.setProperty('--fill',(state.kind==='sharpen'?(level-1)/3*100:level)+'%')
  }
  if(el.id==='search'){query=el.value;count=pageSize;drawRows()}
  if(el.id==='scrub'){state.n=+el.value;drawTable()}
})
document.addEventListener('change',e=>{
  if(e.target.id==='scrub'){move(+e.target.value);$('#scrub').focus({preventScroll:true})}
})
document.addEventListener('pointermove',e=>{
  const tip=$('#tip')
  if(e.target.id!=='scrub'){tip.hidden=true;return}
  const rect=e.target.getBoundingClientRect()
  const index=Math.round(Math.max(0,Math.min(1,(e.clientX-rect.x-7)/(rect.width-14)))*state.run.order.length)
  const p=state.run.points[index]
  tip.innerHTML=`<b>${t('Step','步骤')} ${index} · ${p.n?'UID '+p.uid:t('Baseline','基线')}</b><br>${pct(p.moved)} ${t('moved','已转移')}<br>${pct(p.stake)} ${t('stake updated','已升级质押')}`
  tip.hidden=false
  tip.style.left=Math.max(5,Math.min(window.innerWidth-195,e.clientX+13))+'px'
  tip.style.top=Math.max(5,e.clientY-96)+'px'
})
window.addEventListener('scroll',()=>$('#tip').hidden=true,{passive:true})
window.addEventListener('resize',drawGraph)
reset()
if(['#mainnet','#zh-mainnet'].includes(location.hash)) page('chain')
if(['#cases','#zh-cases'].includes(location.hash)) page('cases')
