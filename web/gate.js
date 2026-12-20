const $=s=>document.querySelector(s)
let zh=location.hash.startsWith('#zh'),pageName='review',caseIdx=0,step=0,pasted=null,selected=0,search=''
const t=(a,b)=>zh?b:a
const safe=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[c]))
const fmt=x=>x==null?'—':x.toLocaleString('en-US')
const cta=(act,label,cls='',extra='')=>`<button type="button" data-do="${act}" class="${cls}" ${extra}>${label}</button>`
const i=(paths)=>`<svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths}"/></svg>`
const upload=i('M3 15v5h18v-5M12 15V3m-5 5 5-5 5 5')
const down=i('M3 16v5h18v-5M12 3v13m-5-5 5 5 5-5')
const branch=i('M4 3v12a5 5 0 0 0 5 5h10M4 9h9a5 5 0 0 0 5-5M15 16l4 4-4 4')
const badge=status=>`<span class="badge ${status}">${status==='PASS'?'✓':status==='BLOCK'?'×':'?'} ${{PASS:t('Pass','通过'),BLOCK:t('Blocked','拦截'),UNKNOWN:t('Unknown','证据不足')}[status]}</span>`
function dual(){return pasted===data.split||pasted===data.repaired}
function evidence(){
  const c=data.incidents[caseIdx]
  const v=c?.versions[step]
  const original=pasted??v.packet
  const lock=reviewFiles.get(pasted)?.lock
  const result=verify(original,lock)
  const packet=lock?{...original,expected:lock.expected}:original
  return {packet,result,c:pasted?null:c,v:pasted?null:v,stage:result.stages[selected]}
}
function render(){
  document.documentElement.lang=zh?'zh-CN':'en'
  const nav=(id,label)=>cta(id,label,pageName===id?'active':'')
  $('header').innerHTML=`<div class="bar shell">
  <a class="brand" href="${zh?'#zh':'#en'}" data-do="home"><svg width="34" height="34" viewBox="0 0 40 40"><rect width="40" height="40" rx="10" fill="#5445ea"/><path d="M6 13h5l4 13 5-15h5l-7 19h-6z" fill="white"/><path d="M22 30l7-20h5l-7 20z" fill="#aaffa8"/></svg>Weightshift <small>2.0</small></a>
  <nav>${nav('review',t('Weight check','权重核验'))}${nav('chain',t('Finney evidence','主网证据'))}${nav('bench',t('Benchmarks','对照实验'))}
  <a href="lab.html${zh?'#zh':''}">${t('Impact lab','分配模拟')} ↗</a></nav>
  <div class="actions">${cta('lang',zh?'EN':'中文','plain')}${cta('load',upload+t('Open packet','导入数据'),'primary')}</div></div>`
  $('main').innerHTML=pageName==='review'?review():pageName==='chain'?finney():bench()
  $('footer').innerHTML=`<div class="shell"><span>●　${t('Runs locally · No wallet or telemetry','本地运行 · 不连接钱包，不上传数据')}</span>${cta('cli',t('CLI & GitHub Actions','接入命令行与 CI'),'plain')}<a href="docs/integrity.md">${t('Protocol','数据协议')} ↗</a></div>`
}
const stageName=k=>({budget:t('Budget','预算行'),gateway:t('Gateway','网关'),sdk:'SDK',chain:t('Chain','链上行')})[k]
function label(x){
  return {LENGTH:t('Unpaired values','数组长度不符'),DUPLICATE:t('Duplicate UID','UID 重复'),
  MISSING_REFERENCE:t('Expected row required','缺少独立预期行'),MISSING_STAGE:t('No capture','缺少观测行'),
  MISMATCH:t('Recipients differ','权重与对象不符'),FLOOR:t('Missing minimum vote','最低正票丢失'),
  MATCH:t('Exact match','逐项一致'),MISSING_UID:t('Absent','丢失'),EXTRA_UID:t('Unexpected','多出'),CHANGED:t('Changed','变更')}[x]
}
function review(){
  const {packet,c,v,result:r,stage:s}=evidence()
  const proof=proofIndex()>=0, locked=!!reviewFiles.get(pasted)?.lock
  const name=proof?t('Reference test','基准对照'):c?.name??(dual()?t('Two outputs','双出口对照'):t('Local packet','本地数据'))
  const {netuid,mechid}=packet.context
  const titles=[t('Original','原始版本'),t('First patch','第一次修复'),t('Fixed','最终修复')]
  const intro=proof?t('Controlled swap · Blockmachine check on 91 SN51 pairs. No live submission.','人为互换 · 用 91 对 SN51 输入回放 Blockmachine 检查，未上链。'):c?c.id==='leadpoet'?t('The gateway must keep each UID paired with its weight after the SDK removes zeros.','SDK 移除零权重后，网关必须保留每个整数权重对应的 UID。'):
  c.id==='lium'?t('Lium protects a tiny positive score that would round to zero.','Lium 需要为可能舍入到零的正分数保留最低一票。'):
  t('Preserve one tick for the miner and debit it from the burn budget.','保留矿工最低一票，从销毁额度中扣回同等数值。')
  :dual()?t('Official SDK 11.3.15 · SetWeights.build · 40% cap · simulated chain state, no signing.','官方 SDK 11.3.15 · SetWeights.build · 40% 上限 · 模拟链参数，未签名。'):locked?t('A separate lock sets the expected pairs and required checks.','独立基准指定预期配对和必需的检查。'):t('Compare every supplied output to a common reference.','对照同一份预期，逐项检查所有输出。')
  const options=data.incidents.map((h,j)=>cta('case'+j,`<span>${h.name}</span><small>${h.id==='gm'?t('test case','测试例'):'SN'+h.versions[0].packet.context.netuid}</small>`,c===h?'picked':'')).join('')
  const chosen=proof?comparisonSteps():c?.versions.map((x,j)=>{
    const rr=verify(x.packet)
    return cta('step'+j,`<b class="${rr.status}">${rr.status==='PASS'?'✓':'×'}</b>${titles[x.id==='fixed'?2:j]}`,step===j?'picked':'')
  }).join('')??r.stages.map((a,j)=>cta('output'+j,stageName(a.key)+' · '+a.status,j===selected?'picked':'')).join('')
  return `<div class="shell">
    <div class="top"><div><div class="eyebrow">${t('Bittensor  /  Release review','BITTENSOR  /  发布审查')}</div>
    <h1>${t('Check who gets each weight','核对每一票的归属')}</h1></div>
    <div class="actions">${cta('edit',t('Edit JSON','编辑 JSON'),'secondary')}${cta('save',down+t('Report','导出报告'),'secondary')}</div></div>
    <div class="casebar">${options}${cta('split',t('Two outputs','双出口对照'),dual()?'picked':'')}${cta('compare0',t('Reference test','基准对照'),proof?'picked':'')}${pasted&&!proof&&!dual()?'<strong>'+name+'</strong>':''}</div>
    <section class="workspace">
      <div class="panel visual">
        <div class="heading"><div><div class="eyebrow">${netuid===null?'TEST':('SN'+netuid)} · M${mechid} / ${c?t('Historical code · Test input','历史源码 · 测试输入'):packet.context.network}</div>
          <h2>${name} <span>/ ${stageName(s.key)}</span></h2></div>${badge(r.status)}</div>
        <div class="stepbar">${chosen}</div>
        <div class="map">${diagram(packet,s)}</div>
        <div class="caption">${intro}</div>
      </div>
      <aside class="panel details">
        <div class="eyebrow">${t('Review findings','核验结果')} · ${s.key.toUpperCase()}</div>
        <h2>${label(s.code)}</h2>
        <p>${reason(s,c,v,r)}</p>
        <dl><div><dt>${t('UIDs / weights','UID / 权重数量')}</dt><dd>${fmt(s.uids)} / ${fmt(s.weights)}</dd></div>
        <div><dt>${t('Different UIDs','差异 UID')}</dt><dd>${s.rowTvPercent!==null||s.diffs.length?s.diffs.length:'—'}</dd></div>
        <div><dt>${t('Row share moved','行内份额转移')}</dt><dd>${s.rowTvPercent===null?'—':pct(s.rowTvPercent)}</dd></div></dl>
        <div class="tiny">${t('Share of this vote row only. Miner rewards depend on consensus.','仅比较本行投票份额。矿工激励取决于共识结算。')}</div>
        ${proof&&proofIndex()<2?cta('advance'+(proofIndex()+1),proofIndex()===0?t('Use reviewed lock','改用独立基准'):t('Restore both pairs','恢复两笔配对'),'primary wide'):dual()?cta('repair',pasted===data.split?t('Use repaired gateway','切换至修复版网关'):t('Replay broken gateway','回放错误网关'),'primary wide'):c&&step+1<c.versions.length?cta('next',t('Inspect next revision','查看下一次修复')+'　→','primary wide'):cta('cli',t('Run this check in CI','接入 CI')+'　→','primary wide')}
        ${proof?cta('whyCompare',branch+t('Inspect the evidence','查看对照依据'),'plain wide'):dual()?cta('captureHelp',branch+t('Reproduce SDK capture','查看 SDK 捕获过程'),'plain wide'):c?cta('source',branch+t('Inspect source & inputs','查看源码与输入'),'plain wide'):cta('packet',down+t('Save packet','保存数据包'),'plain wide')}
      </aside>
    </section>
    ${updatePanel(r)}
    ${breakdown(s,r,packet)}
    </div>`
}
function pct(n){return n===0?'0%':n<0.000001?'<0.000001%':parseFloat(n.toFixed(n<.01?6:2))+'%'}
function reason(s,c,v,r){
  if(proofIndex()>=0)return comparisonReason()
  if(s.key==='chain'&&s.status==='PASS'&&r.update?.status==='UNKNOWN')return t('The stored pairs match. The required update is unconfirmed. See update evidence below.','公开权重逐项一致。尚未证明要求的更新，请查看下方更新证据。')
  if(s.code==='LENGTH')return t('There are '+s.uids+' UIDs and '+s.weights+' weights. Pairing by position would discard data. Stop before sending.','共有 '+s.uids+' 个 UID、'+s.weights+' 个权重。按位置配对会丢失数据，必须终止。')
  if(s.code==='DUPLICATE')return t('UID '+s.uid+' occurs twice. Define how to combine it before exporting.','UID '+s.uid+' 重复出现，请先明确合并规则。')
  if(s.status==='UNKNOWN')return t('Missing evidence prevents a verdict. Supply an independent reference and every required output.','当前证据不足。请提供独立预期和所有必需的输出。')
  if(s.status==='PASS'&&r.status!=='PASS')return t('This output agrees. The packet still needs attention at '+r.first+'.','当前输出一致，整份报告仍需检查 '+r.first+'。')
  if(s.status==='PASS')return t('Each value matches its expected UID. Reordering intact pairs is safe. This verdict covers the supplied rows only.','每个权重都匹配预期 UID。完整配对可换序。结论仅覆盖提供的数据。')
  if(dual())return t('The gateway sorted UIDs alone. All four values stayed in their original positions. Inspect the SDK tab, then sort complete pairs.','网关只排序了 UID，四个权重仍在原位置。对照 SDK 输出，再将 UID 与权重成对排序。')
  if(c?.id==='leadpoet')return t('The total is unchanged, but UID 0 gets 65,535 intended for UID 5. The gateway reused the original UID list after filtering.','总权重没变，原本给 UID 5 的 65,535 却配给了 UID 0。过滤后网关仍沿用了原始 UID 列表。')
  if(s.code==='FLOOR')return t('Protected UID '+s.diffs.find(x=>x.code==='FLOOR').uid+' has no positive weight. Check the minimum vote policy before submitting.','受保护的 UID '+s.diffs.find(x=>x.code==='FLOOR').uid+' 没有保留最低一票。请核对舍入和保底策略。')
  if(s.assignment?.sameValues){
    const m=s.assignment.moves[0]
    return m?t('All amounts are present. Weight '+fmt(m.value)+' belongs to UID '+m.expectedUid+' in the reference and UID '+m.observedUid+' in this output. Check sorting and filtering.','整数值都在。权重 '+fmt(m.value)+' 的预期对象是 UID '+m.expectedUid+'，实际输出为 UID '+m.observedUid+'。请核对排序和过滤。'):
      t('The same values occur under different UIDs. Repeated amounts hide individual paths. Compare the pairs below.','整数值相同，但 UID 配对有变。重复数值不能确定唯一去向，请查看下表。')
  }
  return t('Compare the UID and weight arrays together. The first difference in UID order is UID '+s.diffs[0].uid+'.','请同时核对 UID 和权重。按编号排序后，首个差异为 UID '+s.diffs[0].uid+'。')
}
function diagram(packet,s) {
  const a=packet.expected,b=packet.observed[s.key]
  const left=t('Expected','预期归属'),right=stageName(s.key)
  let body=''
  if(s.status==='UNKNOWN'||s.code==='DUPLICATE'||!a)body=`<div class="empty">${label(s.code)}</div>`
  else if(s.code==='LENGTH')body=`<div class="badrow"><div>${t('UID list','UID 列表')} <b>${b.uids.length}</b></div><div class="pills">${b.uids.slice(0,6).map(x=>'<em>'+x+'</em>').join('')}</div><div>${t('u16 weights','u16 权重')} <b>${b.weights.length}</b></div><div class="pills">${b.weights.slice(0,6).map(x=>'<em>'+fmt(x)+'</em>').join('')}<em>…</em></div></div>`
  else {
    const sides=[a,b].map(x=>new Map(x.uids.map((u,j)=>[u,x.weights[j]])))
    const order=[...new Set([...s.diffs.map(x=>x.uid),...sides[0].keys(),...sides[1].keys()])]
    const ids=order.slice(0,6).sort((x,y)=>x-y)
    const h=235,y=j=>(j+.5)*h/ids.length
    function side(n,uid,j){
      const w=sides[n].get(uid)
      return `<div class="endpoint side${n} ${w===undefined?'off':''}" style="top:${y(j)/h*100}%"><span>UID ${uid}</span><b>${fmt(w)}</b></div>`
    }
    const links=[]
    for (let i=0;i<ids.length;i++){
      const uid=ids[i],w=sides[0].get(uid)
      if(w===undefined) continue
      const m=s.assignment?.moves.find(m=>m.expectedUid===uid)
      const target=sides[1].get(uid)===w?i:m?ids.indexOf(m.observedUid):-1
      if(target<0)continue
      const color=i===target?'#83f0ce':'#ffab81'
      links.push(`<path d="M2 ${y(i)} C116 ${y(i)} 122 ${y(target)} 238 ${y(target)}" fill="none" stroke="${color}" stroke-width="${2+6*Math.sqrt(w/65535)}" stroke-linecap="round"/><circle cx="2" cy="${y(i)}" r="4.5" fill="${color}"/><circle cx="238" cy="${y(target)}" r="4.5" fill="${color}"/>`)
    }
    body=`<div class="wires">${ids.map((id,j)=>side(0,id,j)+side(1,id,j)).join('')}
      <svg viewBox="0 0 240 235" preserveAspectRatio="none" aria-hidden="true">${links.join('')}</svg>
      ${!links.length?'<div class="unequal">≠</div>':''}</div>
      <div class="legend">${order.length>6?t('First 6 UIDs · ','前 6 项 · '):''}${t('Equal values · unique links','等值配对 · 歧义不连线')}<span>● ${t('Same UID','一致')}</span><span>● ${t('Different UID','错位')}</span></div>`
  }
  return `<div class="maphead"><strong>${left}</strong><small>u16</small><strong>${right}</strong></div>${body}`
}
