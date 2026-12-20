#!/usr/bin/env node
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { replay, scenario, policy, evidence, bundle, unpack, byteLimit, plan, analyzeOrders } from './src/check.mjs'

const usage=`Weightshift · validator release gates
  node cli.mjs check SNAPSHOT (--candidate PATCH | --scenario NAME [--amount N])
  node cli.mjs check CASE
  node cli.mjs plan CASE [--bundle NEW_CASE]
  node cli.mjs orders CASE      (require every order to pass, 1 if inconclusive)
  --scenario   control, sharpen, prune, shift, empty
  --amount     sharpen exponent (1–4, default 2) or prune cutoff (0–100, default 10)
  --order      largest, smallest, uid
  --moved      maximum moved incentive (%)             5
  --drop       maximum individual loss (pp)            2
  --lost       maximum disappeared miners (>=0.1%)     0
  --format     text (default), json, md
  --bundle     save the tested case to a NEW file for browser replay
Gate options may override a saved case. Exit 0 pass, 1 block, 2 input error.`
const read=path=>{
  if (!path || !statSync(path).isFile() || statSync(path).size>byteLimit) throw Error('Expected a file up to 6 MiB')
  return JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,''))
}
function number(v) {
  if(!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(v)) throw Error('Expected a non-negative decimal')
  return Number(v)
}
const fixed=v=>v!==0&&Math.abs(v)<0.0005?(Math.abs(v)<5e-7?v.toExponential(2):v.toFixed(6)):v.toFixed(3)
function pretty(e,md){
  const final=e.points.at(-1)
  const lines=[
    (md?'## ':'')+`Weightshift · ${e.status} · SN${e.netuid} at block ${e.block}`,
    '',`Order ${e.limits.order} | Moved ≤ ${e.limits.moved}% | Loss ≤ ${e.limits.drop} pp | Lost ≤ ${e.limits.lost}`,
    '',`Peak ${fixed(e.peak)}% at step ${e.worst} · Final ${fixed(final.moved)}% · First failed step ${e.first??'none'}`,
    '', '| Step | Validator | Stake updated | Moved | Largest loss | Lost | Failed gates |',
    '|---:|---:|---:|---:|---:|---:|:---|',
    ...e.points.map(p=>`| ${p.n} | ${p.uid??'–'} | ${fixed(p.stake)}% | ${fixed(p.moved)}% | ${fixed(p.drop)} pp | ${p.lost} | ${p.violations.join(', ')||'–'} |`)
  ]
  if(e.first!==null) lines.push('', 'Largest shifts at first failure (percentage points)', '',
    ...e.atFirst.filter(m=>Math.abs(m.delta)>1e-10).slice(0,5).map(m=>`- UID ${m.uid}  ${m.delta>0?'+':''}${fixed(m.delta)} pp`))
  if(final.cleared) lines.push('', 'Cleared validator UIDs · '+final.clearedUids.join(', '))
  lines.push('', 'Modeled incentive shares only. Empty allocations and newly cleared validator rows always block.')
  return lines.join('\n')
}

try {
  const options=Object.fromEntries('candidate scenario amount order moved drop lost format bundle'.split(' ').map(k=>[k,{type:'string'}]))
  options.help={type:'boolean',short:'h'}
  const {values:v,positionals:args}=parseArgs({options,allowPositionals:true})
  if(v.help||!process.argv[2]) console.log(usage)
  else {
    if(args.length!==2||!['check','plan','orders'].includes(args[0])) throw Error('Expected check, orders or plan followed by one file. See --help')
    const doc=read(args[1])
    let snapshot=doc,candidate,saved={}
    if(doc?.kind==='weightshift-case'){
      if(v.candidate!==undefined||v.scenario!==undefined||v.amount!==undefined) throw Error('Case already includes a candidate')
      ;({snapshot,candidate,limits:saved}=unpack(doc))
    }else if(v.candidate!==undefined){
      if(v.scenario!==undefined||v.amount!==undefined) throw Error('Choose a candidate or a scenario')
      candidate=read(v.candidate)
    }else{
      if(v.amount!==undefined&&!['sharpen','prune'].includes(v.scenario)) throw Error('Amount requires sharpen or prune')
      if(!v.scenario) throw Error('Supply --candidate or --scenario. For a self-check use --scenario control')
      candidate=scenario(snapshot,v.scenario,v.amount===undefined?undefined:number(v.amount))
    }
    const settings={...saved}
    for(const key of ['moved','drop','lost','order']) if(v[key]!==undefined) settings[key]=key==='order'?v[key]:number(v[key])
    const planning=args[0]==='plan'
    const analyzing=args[0]==='orders'
    if(analyzing && v.bundle!==undefined) throw Error('Use check or plan to bundle a single order')
    const proposal=planning?plan(snapshot,candidate,settings):null
    const limits=policy(proposal?.order?{...settings,order:proposal.order}:settings)
    const run=replay(snapshot,candidate,limits)
    const report=evidence(run,snapshot)
    if(planning) report.plan=proposal
    let header=''
    if(analyzing) {
      const result=analyzeOrders(snapshot,candidate,limits)
      report.orders=result
      report.selectedOrderStatus=report.status
      report.status=result.status==='budget'?'INCONCLUSIVE':result.passing===result.total?'PASS':'BLOCK'
      header='All orders · '+report.status+'\n\n'
      if(result.status==='exact'){
        header+=`${result.passing} / ${result.total} orders pass. Checked ${result.checked} subsets. Worst peak ${fixed(result.worstPeak)}%.\n\n`
        if(result.bestOrder) header+=`Lowest passing peak ${fixed(result.bestPeak)}% · UID ${result.bestOrder.join(' → ')}\n\n`
      }else header+='Exact search exceeds the work limit. Check a smaller cohort.\n\n'
      header+='Selected order · '+report.selectedOrderStatus+'\n\n'
    }
    if(!['json','md','text'].includes(v.format??'text')) throw Error('Unsupported format')
    if(v.bundle!==undefined && (!planning||proposal.status==='found')) {
      const data=JSON.stringify(bundle(snapshot,candidate,limits))
      if(Buffer.byteLength(data)>byteLimit) throw Error('Combined case exceeds 6 MiB')
      writeFileSync(v.bundle,data,{flag:'wx'})
    }
    const note=planning?'Order search · '+proposal.status+' · '+proposal.checked+' subsets checked\n\n':''
    console.log(v.format==='json'?JSON.stringify(report,null,2):header+note+pretty(analyzing?{...report,status:report.selectedOrderStatus}:report,v.format==='md'))
    process.exitCode=report.status==='PASS'&&(!planning||proposal.status==='found')?0:1
  }
} catch(e) {
  console.error('Weightshift input error · '+e.message.replace(/[\r\n]/g,' ').slice(0,300))
  process.exitCode=2
}
