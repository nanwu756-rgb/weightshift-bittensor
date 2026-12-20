let obsIndex=0
function finney(){
  const get=file=>data.observations.find(o=>o.file===file+'.json')
  const a=get('sn93-m0'),b=get('sn93-m1'),early=get('sn93-m1-before'), other=get('sn51-m0')
  const choices=[[a,b],[early,b]]
  const pair=choices[obsIndex]
  const proof=o=>`<div class="panel proof">
    <div class="eyebrow">SN${o.netuid} / UID ${o.validatorUid} · ${t('BLOCK','区块')} ${fmt(o.block)}</div>
    <h2>${t('Mechanism','机制')} ${o.mechid}</h2>
    <div class="metric">${fmt(o.ageBlocks)} <small>${t('blocks since update','块前更新')}</small></div>
    <dl><div><dt>LastUpdate</dt><dd>#${fmt(o.lastUpdate)}</dd></div>
    <div><dt>${t('Pending commitments','待揭示承诺')}</dt><dd>${o.pendingCommitBlocks.length}</dd></div>
    <div><dt>${t('Public row','公开权重行')}</dt><dd>${o.row.uids.length} UIDs</dd></div></dl>
    <div class="pills">${o.row.uids.map((u,i)=>'<em>UID '+u+' · '+fmt(o.row.weights[i])+'</em>').join('')}</div>
    <div class="actions">${cta('obs'+data.observations.indexOf(o),down+t('Evidence','保存证据'),'secondary')}
    <span class="mono" title="${o.hash}">${o.hash.slice(0,12)}…</span></div></div>`
  return `<div class="shell">
    <div class="top"><div><div class="eyebrow">FINNEY / SN93 · ${t('Archived observation','主网历史快照')} · 2026-12-19 UTC</div>
    <h1>${obsIndex?t('One new commitment. Same public row.','新增一份承诺，公开权重未变'):t('Which mechanism updated?','哪个机制更新了？')}</h1></div>
    ${cta('obsRun',t('Re-read with SDK','用 SDK 复核'),'primary')}</div>
    <div class="casebar">${cta('obsA',t('Two mechanisms','对比两个机制'),!obsIndex?'picked':'')}
    ${cta('obsB',t('Ten blocks later','十个区块之后'),obsIndex?'picked':'')}</div>
    <div class="pair">${pair.map(proof).join('')}</div>
    <section class="panel below"><div class="heading"><h2>${t('Did the new vote take effect?','新投票已经生效了吗？')}</h2>${badge('UNKNOWN')}</div>
    <p>${obsIndex?t('One commitment appeared at #9,757,051. Both public rows still assign 65,535 to UID 157. The later update does not establish that the new vote was revealed.','第 9,757,051 块多了一份承诺。两份公开记录仍给 UID 157 分配 65,535。更新不能证明新投票已揭示。'):t('Same finalized block, same validator registration. Mechanism 1 has four pending commitments. Reading only mechanism 0 hides its recent activity. Neither update counter proves settlement.','同一最终确认区块，同一验证者注册身份。机制 1 有四份待揭示承诺。只读机制 0 会漏掉另一机制的近期活动。更新时间不能证明参与结算。')}</p>
    <p class="tiny">${t('SDK archive · Both snapshots share validator registration','SDK 归档 · 两份快照的验证者注册区块相同')} #${fmt(b.validatorRegistration)} · ${t('Commit–reveal on','延迟揭示开启')} · runtime ${b.specVersion}</p>
    <div class="actions">${cta('try-strict',t('Require evidence since #9,757,051','要求第 9,757,051 块起的更新证据')+' →','primary')}
    ${cta('obs'+data.observations.indexOf(other),down+t('SN51 control row · '+other.row.uids.length+' UIDs','SN51 对照行 · '+other.row.uids.length+' 个 UID'),`plain`)}
    ${cta('try-chain',t('Compare all 91 targets','核验全部 91 个目标')+' →','secondary')}</div></section></div>`
}
function observationAction(act){
  if(act==='obsRun'){
    dialog(t('Verify from the archive','从归档节点复核'),`<p>${t('Install the pinned SDK, then use a fresh filename. This reads public data only.','先安装指定 SDK，输出文件名须未使用。仅查询公开记录。')}</p>${codeBlock('python -m pip install -r requirements-live.txt\npython tools/observe.py --verify fixtures/observations/sn93-m0.json fixtures/observations/sn93-m1-before.json fixtures/observations/sn93-m1.json\npython tools/observe.py --netuid 93 --mechid 1 --uid 60 --block 9757060 --out fresh.json\nnode gate.mjs fixtures/gate/finney-baseline.json --observation fresh.json')}
      <p>${t('PASS verifies a matching stored row at the pinned block. Whether a specific commitment settled remains unknown.','通过表示该区块的存储行相同。某份具体承诺是否已参与结算仍然未知。')}</p>
      <a href="docs/observe.md">${t('Read the evidence contract','阅读证据说明')} ↗</a>`);return
  }
  if(act==='obsA'||act==='obsB'){obsIndex=act==='obsB'?1:0;render();return}
  const {file,...raw}=data.observations[Number(act.slice(3))]
  save(raw,file.replace('.json',''))
}
function bench(){
  const total=data.bench.total
  const hold=data.holdout
  const lab=hold?.publishedRound
  const names={control:t('Original row','正常权重'),filtered:t('Correct filtering','正确过滤'),reordered:t('Intact pairs reordered','整对换序'),
    shifted:t('UID list truncated','截断后错配'),swap:t('Min and max swapped','交换最小和最大值'),length:t('Unequal array lengths','数组长度不等'),missing:t('Missing observation','缺少观测证据')}
  return `<div class="shell"><div class="top"><div><div class="eyebrow">SN8 / SN51 / SN64 · ${t('12 frozen epochs','12 轮历史结算')}</div>
    <h1>${t('Can a wrong row pass?','错配的投票能通过检查吗？')}</h1></div>
    ${cta('try-shift',t('Inspect an injected error','打开错配样例')+' →','primary')}</div>
    <section class="panel below"><h2>${t('134 public rows × 7 controlled cases','134 行公开权重 × 7 种对照')}</h2>
    <p>${t('v1.2 checks the impact on incentives. v2 checks exact assignments against a supplied reference. The faults below were injected.','v1.2 核查分配影响，v2 逐项核对投票对象和预期。下表的错误为人为注入。')}</p>
    <div class="scroll"><table><thead><tr><th>${t('Scenario','场景')}</th><th>v1.2 PASS</th><th>v2 PASS</th><th>v2 BLOCK</th><th>v2 UNKNOWN</th></tr></thead>
    <tbody>${Object.entries(names).map(([k,title])=>{const x=total[k];return `<tr><td>${title}</td><td>${fmt(x.legacyPass)}</td><td>${x.pass}</td><td class="${x.block?'red':''}">${x.block}</td><td>${x.unknown}</td></tr>`}).join('')}</tbody></table></div>
    <p class="tiny">${t('A dash means no complete row for impact replay. A strict handwritten map check also catches these mismatches. These are repeated observations, not an incident rate.','横线表示旧模拟器缺少完整投票行。严格手写映射检查也能识别错配。数据存在重复观测，不能推算事故率。')}</p>
    ${codeBlock('node tools/regression.mjs\npython tools/regression_sdk.py')}
    <a href="docs/regression.md">${t('Methods and controls','方法与对照')} ↗</a></section>
    <section class="panel below"><div class="heading"><h2>${t('When two wrong rows agree','两份错误的记录也能一致')}</h2></div>
    <p>${t('Both sides of a readback check can inherit the same swap. In a controlled replay of Blockmachine’s check we kept the output fixed and changed where the reference came from.','若上报和回读同时继承错位，两份数据仍会一致。我们用 Blockmachine 的回读逻辑做了受控实验，保持输出不变，只替换预期来源。')}</p>
    <div class="actions">${cta('compare0',t('Test the reference','亲自更换基准')+' →','secondary')}<a href="docs/trial-comparison.md">${t('Compare five projects','五项目对照')} ↗</a><a href="trial.html">${t('Offline timed pilot','离线计时试用')} ↗</a></div>
    <p class="tiny">${t('Synthetic failures test the checks. Maintainer time savings have not been measured.','受控故障用于检验校验逻辑。尚未测量真实维护者的节时效果。')}</p></section>
    ${hold?`<section class="panel below"><div class="heading"><h2>Ledgerline · SN697 / ${t('Published round','公开轮次')} ${lab.round}</h2>${badge('PASS')}</div>
    <p>${t('All six published pairs match a recomputation using Ledgerline scoring and the official SDK. This compares a public testnet log, without re-reading its chain.','用 Ledgerline 代码与官方 SDK 重算，6 对 UID 和整数权重与发布日志全部一致。对照的是测试网公开日志，未重读该链。')}</p>
    <div class="pills ledger">${lab.published.map(([u,w])=>'<em>UID '+u+' · '+fmt(w)+'</em>').join('')}</div>
    <p>${t('384 additional synthetic cases · Weightshift and strict handwritten checks both agreed with 384 expected verdicts. A zip-only check agreed with 256.','另有 384 个构造样例。Weightshift 和严格手写检查均与 384 个预期结论相符，简单配对检查符合 256 个。')}</p>
    ${codeBlock('python tools/holdout.py --check-sources')}<a href="docs/holdout.md">${t('Review independent inputs','查看独立输入')} ↗</a></section>`:''}</div>`
}
