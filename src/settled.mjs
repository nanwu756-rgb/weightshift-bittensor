import { epoch } from './yuma.mjs'

// A comparison at a common resolution. Both the baseline and the counterfactual
// are truncated before normalization, just as recorded scores already are.
export function storedComparison(run, observed) {
  const step=run.step(run.order.length)
  function shares(rows,stored) {
    if(rows.length!==observed.miners.length) throw Error('Different UID sets')
    const units=rows.map((m,i)=>{
      if(m.uid!==observed.miners[i].uid) throw Error('Mismatched UID positions')
      return (stored?Math.round:Math.floor)(m.incentive*65535)
    })
    const total=units.reduce((s,v)=>s+v,0)
    if(!Number.isFinite(total)||total<=0) throw Error('Empty recorded allocation')
    return units.map(n=>n/total)
  }
  const prior=shares(step.base.miners,false)
  const modeled=shares(step.after.miners,false)
  const recorded=shares(observed.miners,true)
  const gap=(a,b)=>a.reduce((s,x,i)=>s+50*Math.abs(x-b[i]),0)
  return {moved:gap(prior,modeled),residual:gap(modeled,recorded)}
}

export function pairedMetrics(s) {
  const base=epoch(s)
  const total=s.miners.reduce((sum,m)=>sum+m.incentive,0)
  if (!Number.isFinite(total)||total<=0||!base.retained) throw Error('Empty settlement distribution')
  const errors=s.miners.map((m,i)=>{
    const observed=m.incentive/total
    const predicted=base.miners[i].incentive
    const recorded=Math.round(m.incentive*65535)
    const modeled=Math.floor(predicted*65535)
    return {uid:m.uid,observed,predicted,error:100*(predicted-observed),recorded,modeled}
  }).sort((a,b)=>Math.abs(b.error)-Math.abs(a.error)||a.uid-b.uid)
  const tv=errors.reduce((sum,m)=>sum+Math.abs(m.error),0)/2
  const prior=s.metadata?.previousIncentives
  let carry=null
  if(prior!==undefined) {
    if(!Array.isArray(prior)||prior.length!==s.miners.length||
        prior.some(x=>!Number.isFinite(x)||x<0||x>1)) throw Error('Invalid previous incentive column')
    const sum=prior.reduce((t,x)=>t+x,0)
    if(sum>0) carry=s.miners.reduce((t,m,i)=>t+50*Math.abs(m.incentive/total-prior[i]/sum),0)
  }
  const matched=errors.filter(m=>m.recorded===m.modeled).length
  const nonzero=errors.filter(m=>m.recorded>0).length
  const positiveMatched=errors.filter(m=>m.recorded>0&&m.recorded===m.modeled).length
  const below=errors.filter(m=>m.predicted>0 && m.modeled===0 && m.recorded===0)
  const belowUids=below.map(m=>m.uid).sort((a,b)=>a-b)
  const belowPercent=below.reduce((total,m)=>total+100*m.predicted,0)
  return {tv,carry,errors,nonzero,total,matched,positiveMatched,belowUids,belowPercent}
}
