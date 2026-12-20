function renderRows(s,packet){
  if(!['FLOOR','MISMATCH','MATCH'].includes(s.code))return `<p>${t('Pair-level comparisons unavailable. See the two raw vectors in the packet.','无法逐项匹配，请查看数据包里的原始向量。')}</p>`
  const results=new Map(s.diffs.map(d=>[d.uid,d]))
  const expected=packet.expected
  expected?.uids.forEach((uid,j)=>{
    const weight=expected.weights[j]
    if(!results.has(uid)) results.set(uid,{uid,expected:weight,observed:weight,code:'MATCH'})
  })
  const rows=[...results.values()].filter(x=>String(x.uid).includes(search))
  return `<table><thead><tr><th>UID</th><th>${t('Expected','预期')}</th><th>${stageName(s.key)}</th><th>${t('Finding','结果')}</th></tr></thead>
    <tbody>${rows.slice(0,60).map(d=>`<tr><td>${d.uid}</td><td>${fmt(d.expected)}</td><td>${fmt(d.observed)}</td><td class="${d.code==='MATCH'?'green':'red'}">${label(d.code)}</td></tr>`).join('')}</tbody></table>
    <p class="tiny">${Math.min(60,rows.length)} / ${rows.length}　${t('— means absent. Download the report for all differences.','— 表示缺失。导出报告可查看全部差异。')}</p>`
}
function breakdown(s,r,packet){
  return `<section class="panel below">
    <div class="heading"><h2>${t('UID comparison','逐项对照')}</h2><div class="actions"><input id="query" inputmode="numeric" type="search" aria-label="UID" placeholder="${t('Find UID','查找 UID')}" value="${safe(search)}">${cta('packet',down+t('Packet','数据包'),'secondary')}</div></div>
    <div id="rows">${renderRows(s,packet)}</div></section>`
}
function dialog(title,contents){
  const box=$('dialog')
  box.innerHTML=`<div class="heading"><h2 id="modalTitle">${title}</h2>${cta('close','×','plain','aria-label="'+t('Close','关闭')+'"')}</div>${contents}`
  if(!box.open)box.showModal()
}
function codeBlock(str){return `<pre>${safe(str)}</pre>`}
function loadEditor(txt,lock=''){
  dialog(t('Inspect a v2 packet','核验 v2 数据包'),`<p>${t('Paste the independent reference and actual output. Or load the pinned SN51 or SN93 M1 observation. Processing stays local.','粘贴独立预期和实际输出。也可导入本页固定的 SN51 或 SN93 M1 观测文件。仅本地处理。')}</p>
  <textarea id="editor" aria-label="JSON" spellcheck="false">${safe(txt)}</textarea>
  <details id="locked" ${lock?'open':''}><summary>${t('Separate reviewed lock (optional)','加载独立审核的基准（可选）')}</summary>
  <p class="tiny">${t('Pin a separate reference. A conflicting packet is rejected. A blank field compares only the supplied data.','锁定独立预期，遇到冲突会拒绝该输入。此处留空只核验所给数据。')}</p>
  <textarea id="lockText" aria-label="Lock JSON" spellcheck="false">${safe(lock)}</textarea>
  ${cta('lockFile',upload+t('Choose lock JSON','选择基准 JSON'),'secondary')}</details>
  <p role="alert" id="parse"></p><div class="actions">${cta('file',upload+t('Choose JSON','选择 JSON'),'secondary')}${cta('run',t('Check weights','执行核验')+' →','primary')}</div>`)
}
function inspect(txt,lockText=''){
  try{
    let p=parseDocument(txt)
    const lock=lockText.trim()?parseDocument(lockText):undefined
    let packet=p,raw
    if(p.schema==='weightshift/observation/1'){
      const pin=data.pins.find(x=>['netuid','mechid','validatorUid','block','hash'].every(k=>p[k]===x.context[k]))
      if(!pin)throw Error('NO_PINNED_BASELINE')
      raw=p;packet=pin
      p=bindObservation(pin,raw)
    }
    const r=verify(p,lock)
    reviewFiles.set(p,{packet,raw,lock})
    pasted=p;pageName='review';$('dialog').close()
    selected=Math.max(0,r.stages.findIndex(s=>s.key===r.first));search='';render()
    scrollTo(0,0)
  }catch(e){
    if(!$('#parse')) loadEditor(txt,lockText)
    $('#parse').textContent=t('Input rejected · ','未接受输入 · ')+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'JSON')
  }
}
function save(obj,name) {
  const a=document.createElement('a'), url=URL.createObjectURL(new Blob([JSON.stringify(obj,null,2)+'\n'],{type:'application/json'}))
  a.href=url;a.download=name+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)
}
function switchTo(dest){pageName=dest;search='';render();scrollTo(0,0)}
function click(act) {
  if(act==='lang'){zh=!zh;history.replaceState(null,'',zh?'#zh':'#en');render();return}
  if(['review','bench','chain'].includes(act))return switchTo(act)
  if(act==='home'){caseIdx=step=selected=0;pasted=null;switchTo('review');return}
  if(act==='close')return $('dialog').close()
  if(act==='load')return loadEditor(JSON.stringify(data.split,null,2))
  if(act==='file')return $('#pick').click()
  if(act==='run')return inspect($('#editor').value,$('#lockText').value)
  if(act==='lockFile')return $('#pick-lock').click()
  if(act==='lock')return save(reviewFiles.get(pasted).lock,'weightshift-lock')
  if(act==='raw')return save(reviewFiles.get(pasted).raw,'weightshift-observation')
  if(act==='compare0')return openComparison(0)
  if(/^(?:reference|advance)[0-2]$/.test(act))return openComparison(Number(act.at(-1)))
  if(act==='whyCompare')return comparisonNotes()
  if(act==='try-strict'){
    const {file,...raw}=data.observations.find(o=>o.file==='sn93-m1.json')
    return inspect(JSON.stringify(raw),JSON.stringify(data.strict))
  }
  if(act==='repair'){pasted=pasted===data.split?data.repaired:data.split;selected=0;search='';render();return}
  if(act==='captureHelp'){
    dialog(t('Capture before signing','签名前捕获'),'<p>'+t('The SDK builds the real typed call against a local preflight fixture. A separate rational calculation supplies the expected row. With two scores [1, 0.000001] and a minimum of two targets, the SDK rejects the request before composition.','使用固定本地参数运行真实 SDK 构造过程，独立有理数计算提供基准。另一个案例中两项分数为 [1, 0.000001]，最低要求两个非零目标，SDK 在构造前拒绝。')+'</p>'+codeBlock('python examples/capture_v11.py --out capture\nnode gate.mjs capture/bad.json\nnode gate.mjs capture/fixed.json')+'<a href="docs/capture-v11.md">'+t('Read the setup','查看接入说明')+' ↗</a>');return
  }
  if(act==='split'){pasted=data.split;selected=0;switchTo('review');return}
  if(act==='cli'){
    const key=pageName==='review'&&!pasted?data.incidents[caseIdx].id:null
    if(pageName==='review'&&pasted)return reviewCommand()
    const file=key?key+'-'+data.incidents[caseIdx].versions[step].id:'split'
    const pin=(key??'split')+'-lock'
    dialog(t('Reproduce the check','复现检查'),`<p>${t('From the project root with Node 22+. Bundled example shown.','从项目根目录运行，使用 Node 22 及以上版本。下面使用内置示例。')}</p>
      ${codeBlock('node gate.mjs fixtures/gate/'+file+'.json --lock fixtures/gate/'+pin+'.json')}
      <h3>GitHub Actions</h3>${codeBlock('- uses: ./gate\n  with:\n    packet: fixtures/gate/'+file+'.json\n    lock: fixtures/gate/'+pin+'.json')}
      <p>${t('Keep the lock file under independent review. Only PASS returns zero.','锁定文件应由独立审核者维护。仅通过返回 0。')}</p>
      <p class="mono">0 PASS　1 BLOCK　2 ERROR　3 UNKNOWN</p><a href="docs/integrity.md">${t('Integration guide','接入指南')} ↗</a>`)
    return
  }
  if(act.startsWith('obs'))return observationAction(act)
  if(act==='try-chain'){const {file,...raw}=data.observations.find(o=>o.netuid===51);return inspect(JSON.stringify(raw))}
  if(act==='try-shift')return inspect(JSON.stringify(data.example))
  if(act.startsWith('case')){caseIdx=Number(act.slice(4));pasted=null;step=selected=0;search='';render();return}
  if(act.startsWith('step')||act==='next'){step=act==='next'?step+1:Number(act.slice(4));search='';render();return}
  if(act.startsWith('output')){selected=Number(act.slice(6));search='';render();return}
  const {packet,result,c,v}=evidence()
  const files=reviewFiles.get(pasted)
  if(act==='edit')loadEditor(JSON.stringify(files?.raw??files?.packet??packet,null,2),files?.lock?JSON.stringify(files.lock,null,2):'')
  if(act==='packet')save(files?.packet??packet,'weightshift-packet')
  if(act==='save')save(result,'weightshift-'+result.status.toLowerCase())
  if(act==='source'){
    const link=c.source.replace(/\/commit\/.+$/,'/commit/'+v.revision)
    const proof=c.proof?.[step]
    dialog(c.name+' / '+v.revision.slice(0,8),`<p>${t('Historical code replay with controlled inputs. No live submission.','使用受控输入回放历史代码，未提交交易。')}</p>
      <p><a target="_blank" rel="noreferrer" href="${link}">${t('Open pinned revision','打开固定版本')} ↗</a>　<a href="docs/${c.id==='leadpoet'?'leadpoet':'floors'}.md">${t('Reproduction notes','复现说明')} ↗</a></p>
      <h3>${t('Input scores','输入分数')}</h3>${codeBlock(v.input.map(([k,w])=>'UID '+k+'   '+w).join('\n'))}
      ${proof?`<h3>${t('Separate 227-target stress test','另一个 227 目标压力测试')}</h3><p>${proof.uidCount} UIDs / ${proof.weightCount} ${t('weights','权重')} · ${proof.rejected?t('Rejected upstream','上游拒绝'):proof.agrees?t('Matched','一致'):t('Misaligned','错位')}</p>`:''}
      ${codeBlock('python tools/'+(c.id==='leadpoet'?'upstream_lead.py --check-sources':'upstream_floor.py --fetch'))}
      ${cta('packet',down+t('Download packet','下载数据包'),'primary')}`)
  }
}
function start(){
  if(['#zh-cases','#cases','#mainnet','#zh-mainnet'].includes(location.hash)){
    location.replace('lab.html'+location.hash);return
  }
  if(location.hash.endsWith('-reference')){pasted=data.references[0];reviewFiles.set(pasted,{packet:pasted})}
  if(location.hash.endsWith('-proof'))pageName='chain'
  if(location.hash.endsWith('-bench'))pageName='bench'
  render()
  document.addEventListener('click',event=>{
    const el=event.target.closest('[data-do]')
    if(!el)return
    event.preventDefault()
    const act=el.dataset.do
    click(act)
    if(!document.contains(el)&&!$('dialog').open)document.querySelector('[data-do="'+act+'"]')?.focus({preventScroll:true})
  })
  document.addEventListener('input',e=>{
    if(e.target.id==='query'){
      search=e.target.value.trim()
      const {stage,packet}=evidence()
      $('#rows').innerHTML=renderRows(stage,packet)
    }
  })
  for(const id of ['pick','pick-lock'])$('#'+id).onchange=async e=>{
    const file=e.target.files[0]
    if(!file)return
    e.target.value=''
    if(file.size>LIMIT){$('#parse').textContent=t('File exceeds 2 MiB.','文件超过 2 MiB。');return}
    const editor=$('#editor')
    try{
      const txt=await file.text()
      if(editor!==$('#editor')||!$('dialog').open)return
      if(id==='pick-lock'){$('#lockText').value=txt;$('#parse').textContent='';return}
      editor.value=txt
      inspect(txt,$('#lockText').value)
    }catch{if($('#parse'))$('#parse').textContent=t('Cannot read file.','无法读取文件。')}
  }
  $('dialog').addEventListener('click',e=>{if(e.target===$('dialog'))e.target.close()})
}
