const groupCount=n=>n.toLocaleString(zh?'zh-CN':'en-US')
function comparePaths(original,chosen) {
  const max=Math.max(original.peak,chosen.peak,0.001)
  const path=r=>r.points.map(p=>(p.n?'L':'M')+(17+466*p.n/r.order.length)+' '+(120-99*p.moved/max)).join(' ')
  return `<div class="paths"><div class="row"><span>${t('Current','当前')} · ${pct(original.peak)}</span><b>${t('Proposed','建议')} · ${pct(chosen.peak)}</b></div>
   <svg viewBox="0 0 500 137" width="100%" aria-hidden="true">
   <path d="M17 21H483M17 70H483M17 120H483" stroke="#e6eaf4"/>
   <path d="${path(original)}" fill="none" stroke="#8489a5" stroke-dasharray="6 5" stroke-width="2.5"/>
   <path d="${path(chosen)}" fill="none" stroke="#5344ea" stroke-linejoin="round" stroke-width="3"/>
   ${chosen.points.map(p=>`<circle cx="${17+466*p.n/chosen.order.length}" cy="${120-99*p.moved/max}" r="4" fill="#5344ea"/>`).join('')}
   </svg></div>`
}
function orderStrip(){
  const a=state.orders
  if(a.status!=='exact') return `<div class="orderStrip limited">${icon('info',15)} ${t('Selected sequence only. Too many combinations for an exact check.','仅检查当前顺序。组合数量超出精确分析上限。')}</div>`
  if(a.total===1) return ''
  return `<button data-act="orders" class="orderStrip">
    <span class="tinyBar"><i style="width:${a.passing/a.total*100}%"></i></span>
    <span><strong>${groupCount(a.passing)} / ${groupCount(a.total)}</strong> ${t('orders pass','种顺序通过')}</span>
    <span class="orderAction">${t('Explore orders','分析顺序')} ${icon('arrow',15)}</span>
    </button>`
}
function orderDetails(){
  const a=state.orders
  const bar=(key,n,cl='')=>`<div class="firstFail ${cl}"><span>${key}</span><div><i style="width:${100*n/a.total}%"></i></div><b>${groupCount(n)}</b></div>`
  modal(t('What if upgrades arrive out of order?','无法控制升级顺序时会怎样？'),`
    <h3>${groupCount(a.passing)} / ${groupCount(a.total)} ${t('orders pass all checks','种顺序通过了全部检查')}</h3>
    <p>${t('Each sequence is counted once, at its first failed step or as a pass. These counts describe the saved inputs. They do not estimate how likely any real order is.','每个顺序只计一次，按首次失败的步骤或最终通过归类。计数基于当前输入，不能当作真实发生概率。')}</p>
    ${a.firstFailures.map((num,i)=>i===0&&num===0?'':bar(t('Step ','步骤 ')+i,num)).join('')}
    ${bar(t('Passed','通过'),a.passing,'passing')}
    <p class="note">${t('Worst peak','最差峰值')} <b>${pct(a.worstPeak)}</b> &nbsp; · &nbsp; ${groupCount(a.checked)} ${t('distinct subsets evaluated','种子集已计算')}</p>
    ${a.bestOrder?`<h3>${t('Lowest passing peak','通过检查的最低峰值')} · ${pct(a.bestPeak)}</h3>
    <p>UID ${a.bestOrder.join(' → ')}</p>
    ${btn('best',t('Replay this order','按此顺序回放')+icon('arrow'),'primary')}`:`<p>${t('No ordering can pass. Revise the proposed weights and rerun.','没有顺序可以通过。请修改候选权重后重试。')}</p>`}
    <p>${t('When coordination is impossible, require every order to pass before release.','无法协调升级顺序时，可以要求每种顺序都通过再发布。')}</p>
    <pre>node cli.mjs orders ${fileName('case')}</pre>`)
}
function chainPage(){
  const results=observations.map(pairedMetrics)
  const networks=new Set(observations.map(s=>s.netuid))
  const main=observations[0]?.metadata.chain
  if(!main) return `<div class="wrap hero">${t('No pinned captures in this build.','此版本没有预置实网数据。')}</div>`
  const counts=observations.reduce((sum,s)=>sum+s.metadata.chain.sdkParity.comparisons,0)
  const maxTV=Math.max(...results.map(m=>m.tv))
  const sum=fn=>results.reduce((acc,m)=>acc+fn(m),0)
  const match=sum(m=>m.matched),total=sum(m=>m.errors.length)
  const sample=observations.some(s=>s.netuid===51&&s.block===9756416)
  const metric=(name,v)=>`<div class="metric">${name}<b>${v}</b></div>`
  return `<div class="wrap mainnet">
    <div class="hero"><div><div class="title"><h1>${t('Mainnet validation','主网验证')}</h1><span class="badge green">${icon('cube',14)}Finney</span></div>
    <div class="subtext">${t('Saved public reads','已保存的公开读数')} · Bittensor SDK ${safe(main.sdk)} · ${t('Mechanism 0','机制 0')} · ${t('Read-only','只读')}</div></div>
    ${btn('chainhelp',icon('code')+t('Reproduce','复现方法'),'outline')}</div>
    <section class="panel summary">
    <h2>${icon('sub')}${t('Settlement checks','结算对照')}</h2>
    <div class="stats">${metric(t('Subnet epochs','子网结算轮次'),observations.length+' / '+networks.size+t(' subnets',' 个子网'))}${metric(t('SDK comparisons','SDK 对照'),groupCount(counts))}${metric(t('Incentives matched · u16','激励吻合 · u16'),groupCount(match)+' / '+groupCount(total))}${metric(t('Largest TV gap','最大分布偏差'),pct(maxTV,4))}</div>
    <p>${t('Among nonzero on-chain incentives, ','链上非零激励中有 ')}<strong>${sum(m=>m.positiveMatched)} / ${sum(m=>m.nonzero)}</strong> ${t('match after u16 conversion. Select a block for per-UID errors and verification steps.','项在 u16 转换后一致。选择区块查看各 UID 误差与复现步骤。')}</p>
    ${sample?`<div class="singleDemo"><span><b>SN51 · UID 3</b> &nbsp; ${t('Can dropping a single vote erase a miner’s reward?','少保留一票会让矿工激励归零吗？')}</span>${btn('single',t('Test top 30','测试前 30 名')+icon('arrow',15),'soft')}</div>`:''}
    </section>
    <section class="panel report"><div class="tableHead row"><h2>${t('Observed vs. modeled','观测值与模型值')}</h2><div class="hint">${t('Normalized incentive shares','归一化激励份额')}</div></div>
    <div class="overflow"><table><thead><tr>${[t('Subnet','子网'),t('Settlement block','结算区块'),t('Validators','验证者'),t('u16 match','u16 一致'),t('Replay TV','回放差异'),t('Carry TV','沿用上轮差异'),t('SDK match','SDK 一致')].map(x=>'<th>'+x+'</th>').join('')}</tr></thead>
    <tbody>${observations.map((s,i)=>{
      const m=results[i], checks=s.metadata.chain.sdkParity
      return `<tr data-act="reviewBlock" data-id="${i}"><td><button>${nameOf(s)} ${icon('next',14)}</button></td><td>${blockNum(s)}</td><td>${s.validators.length}</td><td>${m.matched} / ${s.miners.length}</td><td>${pct(m.tv,5)}</td><td>${m.carry===null?'–':pct(m.carry,5)}</td><td class="${checks.mismatches?'negative':'positive'}">${checks.comparisons-checks.mismatches} / ${checks.comparisons}</td></tr>`
    }).join('')}</tbody></table></div></section>
    <section class="panel summary"><h2>${t('What the checks establish','这些检查证明了什么')}</h2>
    <p>${t('Replay TV compares continuous modeled shares to normalized chain shares. Carry TV uses the previous incentive distribution unchanged. Both use the same settlement as the reference. This is retrospective and can use votes revealed at settlement.','回放差异衡量连续模型值与归一化链上值的偏差。沿用上轮差异用前一区块的激励份额作对照。两者都与当前结算比较。回放可使用结算时才揭示的权重，属于回顾性评估。')}</p>
    <p>${t('The TV gap measures how much normalized share differs from settlement. The SDK check separately compares the Python bridge with official quantization on public rows and deliberately clipped inputs. Neither is a guarantee about a future payout.','分布差异表示模型和链上结算的归一化份额相差多少。SDK 对照另外检查 Python 适配器与官方量化，包括公开权重和特意构造的限幅数据。结果不能保证未来收益。')}</p>
    <p>${t('The browser uses captured files and never connects to a node. The command-line tool can refresh them from an archive node.','页面使用已保存数据，不会联网。可通过命令行从归档节点重新抓取。')}</p></section></div>`
}
function openBlock(i){
  const s=observations[i],m=pairedMetrics(s),meta=s.metadata,c=meta.chain
  modal(nameOf(s)+' · '+blockNum(s),`<h3>${t('Settlement replay','结算回放')} · ${pct(m.tv,6)} ${t('TV gap','分布偏差')}</h3>
    <p>${safe(c.timestamp)} · spec ${c.specVersion}<br>${t('Weights at','权重区块')} #${meta.weightsBlock} · κ ${number(s.kappa,8)} · ${meta.commitReveal?'Commit–reveal':'Direct'}</p>
    <div class="overflow"><table class="votes"><thead><tr><th>UID</th><th>${t('Observed','链上')}</th><th>${t('Model','模型')}</th><th>Δ (pp)</th><th>${t('u16 chain / model','u16 链上 / 模型')}</th></tr></thead>
    <tbody>${m.errors.slice(0,5).map(row=>`<tr><td>${row.uid}</td><td>${pct(row.observed*100,5)}</td><td>${pct(row.predicted*100,5)}</td><td>${row.error.toFixed(5)}</td><td>${row.recorded} / ${row.modeled}</td></tr>`).join('')}</tbody></table></div>
    <p>${t('Chain storage truncates each share to u16. Renormalizing those values can create a TV gap even when the integers match.','链上份额转为 u16 整数时会截断。重新归一化后，即使整数相同，也可能出现分布差异。')}</p>
    ${m.belowUids.length?`<details class="precision"><summary>${t('Below one stored unit','不足一个存储单位')} · ${m.belowUids.length} UIDs · ${pct(m.belowPercent,6)}</summary><p>${t('These positive modeled shares match a recorded integer of zero. Select “Use as replay baseline” and filter by “Below 1 u16” to inspect them. No payment can be inferred from this field.','这些连续模型值为正，链上激励整数为零。用作回放基线后，筛选“不足 1 单位”查看详情。不能根据该字段推断实际付款。')}</p><p>UID · ${m.belowUids.join(', ')}</p></details>`:''}
    <p>${t('SDK checks','SDK 对照')} · ${c.sdkParity.voters} ${t('public rows','行公开权重')} + ${c.sdkParity.constrained} ${t('clipping tests','个限幅测试')} · ${c.sdkParity.mismatches} ${t('mismatches','处不一致')}</p>
    ${btn('useBlock',t('Use as replay baseline','用作回放基线')+icon('arrow'),'primary').replace('data-act','data-id="'+i+'" data-act')}
    <h3>${t('Block pair','区块对')}</h3>
    <pre>#${s.block-1}   ${safe(c.parent)}
#${s.block}   ${safe(c.hash)}</pre>
    <p>${meta.warnings.map(safe).join(' ')}</p>
    <pre>python tools/live.py ${s.netuid} --verify fixtures/finney-${s.netuid}-${s.block}.json</pre>`)
}
