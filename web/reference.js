// Retain the external files apart from the display row. Switching cases must
// never carry a user-selected policy into an unrelated review.
const reviewFiles=new WeakMap()
const proofIndex=()=>data.references.indexOf(pasted)
function openComparison(i){
  const p=data.references[i]
  reviewFiles.set(p,{packet:p,lock:i?data.independent:undefined})
  pasted=p;selected=0;switchTo('review')
}
function comparisonSteps(){
  return [t('Submitted row','上报行'),t('Reviewed lock','独立基准'),t('Repair','修复')].map((name,i)=>{
    const r=verify(data.references[i],i?data.independent:undefined)
    return cta('reference'+i,`<b class="${r.status}">${r.status==='PASS'?'✓':'×'}</b>${name}`,i===proofIndex()?'picked':'')
  }).join('')
}
function comparisonReason(){
  return [
    t('The submitted row and the simulated readback agree on all 91 pairs. Both inherited the same swap. Compare the unchanged output to the independently preserved input.','上报行和模拟回读的 91 对数值全部一致，但两边都继承了同一次错位。换用独立保存的原始行，实际输出保持不变。'),
    t('Only the reference changed. UID 1 should get 37 and UID 7 should get 1,083. Both values changed owners before the readback.','只更换了核对基准。UID 1 应得 37，UID 7 应得 1,083。两者在回读之前已互换。'),
    t('Restoring the two original pairs is sufficient. The same reviewed reference now agrees with all 91 targets.','恢复两笔原始配对后，同一份独立基准与 91 个目标全部相符。')
  ][proofIndex()]
}
function comparisonNotes(){
  dialog(t('What changed between checks?','两次检查之间改变了什么？'),
    '<p>'+t('A synthetic replay of the Blockmachine readback comparison, using a frozen public SN51 row. No transaction or SN19 incident. The SDK slot represents an offline vector.','借用 SN51 的公开历史权重构造样本，回放 Blockmachine 回读检查。没有提交交易，也没有发现 SN19 实网事故。SDK 栏用于承载离线数组。')+'</p>'+
    codeBlock('node gate.mjs fixtures/gate/shared-error.json\nnode gate.mjs fixtures/gate/review-candidate.json --lock fixtures/gate/review-lock.json\nnode gate.mjs fixtures/gate/review-fixed.json --lock fixtures/gate/review-lock.json')+
    '<p>'+t('The second command deliberately exits 1. A handwritten test with the same prior reference can detect this too. Keep the validator’s own timing check.','第二条命令应返回 1。有同一份独立参考，手写检查也能发现这个问题。仍需保留验证者自己的更新时间检查。')+'</p>'+
    codeBlock('python tools/trial_blockmachine.py --check-sources')+
    '<a href="docs/trial-blockmachine.md">'+t('Read the 14 controls','查看 14 组对照')+' ↗</a>')
}
function updatePanel(r){
  const u=r.update
  if(!u)return ''
  const strict=u.since!==null
  const row=r.stages.find(x=>x.key==='chain')
  const caption=u.source==='observation'?
    t('Local file matched the pinned context. Re-read the archive independently to establish provenance.','本地观测文件与固定上下文相符，来源需另行从归档节点复核。'):
    t('No bound observation. Plain arrays carry no update evidence.','未绑定原始观测。单独的权重数组不含更新时间证据。')
  const note={
    PENDING_COMMITS:t('A pending commitment does not establish which vote was revealed.','待揭示承诺无法证明哪一票已揭示。'),
    COMMIT_REVEAL:t('Commit–reveal is enabled. The counter alone cannot identify the revealed vote.','已开启延迟揭示。计数器不能指明已揭示的投票。'),
    UPDATE_TOO_OLD:t('The last update predates the required block.','最近更新早于要求的区块。'),
    NO_OBSERVATION:t('Load the original observation file.','请加载原始观测文件。'),
    UPDATE_RECENT:t('The update meets the height requirement. It cannot prove the source transaction.','更新时间符合高度要求。它不能证明交易来源。'),
    NOT_REQUIRED:t('The policy only compares stored pairs. No settlement inference is possible.','当前策略只核对公开权重配对，无法据此判断结算。')
  }[u.code]??''
  return `<section class="panel below update"><div class="heading"><h2>${t('Update evidence','更新证据')}</h2>
    ${strict?badge(u.status):'<strong>'+t('Row only','仅比对权重')+'</strong>'}</div>
    <p>${t('Public row','公开行')} · ${row.status}　${u.source==='observation'?'LastUpdate #'+fmt(u.lastUpdate)+' · '+fmt(u.ageBlocks)+t(' blocks ago',' 块前')+' · '+u.pendingCommitBlocks.length+t(' pending',' 条待揭示'):''}</p>
    <p>${strict?'LastUpdate ≥ #'+fmt(u.since)+' · '+u.code+'　':''}${note}</p>
    <p class="tiny">${caption}</p>
    ${reviewFiles.get(pasted)?.raw?cta('raw',down+t('Observation','保存观测'),'secondary'):''}</section>`
}
function reviewCommand(){
  const files=reviewFiles.get(pasted)
  const cmd='node gate.mjs weightshift-packet.json'+(files?.lock?' --lock weightshift-lock.json':'')+(files?.raw?' --observation weightshift-observation.json':'')+' --format json'
  dialog(t('Re-run this check','复核这份数据'),codeBlock(cmd)+
    '<p>'+t('Keep the same filenames. Store the approved reference separately from the proposed change. The browser cannot authenticate the source.','保存下列文件并保留原文件名。独立审核的基准应与待测改动分开保存。浏览器无法验证文件来源。')+'</p>'+
    '<div class="actions">'+cta('packet',down+t('Packet','数据包'),'primary')+
    (files?.lock?cta('lock',down+t('Lock','独立基准'),'secondary'):'')+
    (files?.raw?cta('raw',down+t('Observation','原始观测'),'secondary'):'')+'</div>'+
    '<p><a href="docs/integrity.md">'+t('Use a protected CI reference','在 CI 中使用受保护的基准')+' ↗</a></p>')
}
