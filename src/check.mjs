import { epoch } from './yuma.mjs'

export const defaults = Object.freeze({ moved: 5, drop: 2, lost: 0, order: 'largest' })
export const strategies = ['sharpen', 'prune', 'shift', 'empty', 'control']
export const byteLimit = 6 * 1024 * 1024
const ensure = (ok, message) => { if (!ok) throw new Error(message) }
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x)
const finite = (n, low, high) => Number.isFinite(n) && n >= low && n <= high
const int = (n, high = 65535) => Number.isInteger(n) && finite(n, 0, high)
function header(x, label) {
  ensure(object(x) && x.version === 1, label + ' must be a version 1 object')
  ensure(int(x.netuid) && x.netuid !== 0 && int(x.block, Number.MAX_SAFE_INTEGER), label + ' needs a positive netuid and integer block')
  ensure((x.mechid ?? 0) === 0 && (x.metadata?.mechid ?? 0) === 0, 'Only mechanism 0 is supported')
}
function checkRows(rows, targets, voters) {
  ensure(Array.isArray(rows) && rows.length && rows.length <= 256, 'Expected 1–256 validator rows')
  const ids = new Set()
  let edges = 0
  for (const row of rows) {
    ensure(object(row) && int(row.uid), 'Invalid validator UID')
    const prefix = 'Validator ' + row.uid + ' · '
    ensure(!ids.has(row.uid), prefix + 'duplicate row')
    ids.add(row.uid)
    if (voters) ensure(voters.has(row.uid), prefix + 'outside the snapshot validator set')
    else {
      ensure(finite(row.stake, 1e-15, 1e25), prefix + 'stake must be positive and finite')
      ensure(row.owner === undefined || typeof row.owner === 'boolean', prefix + 'owner must be boolean')
    }
    ensure(Array.isArray(row.weights), prefix + 'expected a weights array')
    const seen = new Set()
    for (const w of row.weights) {
      ensure(Array.isArray(w) && w.length === 2 && targets.has(w[0]), prefix + 'expected [known target UID, weight]')
      ensure(!seen.has(w[0]), prefix + 'duplicate target UID ' + w[0])
      ensure(finite(w[1], 1e-30, 65535), prefix + 'weight must be positive and at most 65535. Omit zero entries.')
      seen.add(w[0])
    }
    edges += seen.size
  }
  ensure(edges <= 150000, 'Too many weights (150,000 maximum per input)')
}
export function validateSnapshot(s) {
  header(s, 'Snapshot')
  ensure(finite(s.kappa, 0.000001, 1), 'kappa must be in [0.000001, 1]')
  ensure(Array.isArray(s.miners) && s.miners.length > 0 && s.miners.length <= 4096, 'Expected 1–4096 targets')
  for (const key of ['source','name','capturedAt']) if (s[key] !== undefined)
    ensure(typeof s[key] === 'string' && s[key].length <= 500, key + ' must be a short string')
  const targets = new Set()
  for (const m of s.miners) {
    ensure(object(m) && int(m.uid) && !targets.has(m.uid), 'Missing, invalid or duplicate target UID')
    ensure(m.incentive === undefined || finite(m.incentive, 0, 1), 'Expected observed incentive in [0,1]')
    targets.add(m.uid)
  }
  checkRows(s.validators, targets)
  ensure(s.validators.filter(v=>v.owner).length <= 1, 'At most one owner row is allowed')
  return s
}
export function validateCandidate(s, p) {
  header(p, 'Candidate')
  ensure(s.netuid === p.netuid && s.block === p.block, 'Candidate must match snapshot netuid and block')
  checkRows(p.rows, new Set(s.miners.map(m=>m.uid)), new Set(s.validators.map(v=>v.uid)))
  return p
}
export function policy(settings = {}) {
  ensure(object(settings) && Object.keys(settings).every(k=>Object.hasOwn(defaults,k)), 'Unknown gate setting')
  const p = {...defaults, ...settings}
  ensure(finite(p.moved,0,100) && finite(p.drop,0,100) && int(p.lost,4096), 'Expected moved and drop in [0,100] and integer lost in [0,4096]')
  ensure(['largest','smallest','uid'].includes(p.order) ||
    (Array.isArray(p.order) && p.order.length>0 && p.order.every(x=>int(x)) && new Set(p.order).size===p.order.length),
    'Order must be largest, smallest, uid or a permutation of candidate UIDs')
  return p
}

function checkOrder(order, rows) {
  if(Array.isArray(order)) {
    ensure(order.length===rows.size && order.every(uid=>rows.has(uid)),
      'Custom order must include every candidate UID exactly once')
  }
}

// Synthetic changes operate on emitted rows. They do not invoke a wallet or chain.
export function scenario(s, kind, amount) {
  validateSnapshot(s)
  ensure(strategies.includes(kind), 'Unknown scenario')
  const ids = s.miners.map(m=>m.uid).sort((a,b)=>a-b)
  const next = new Map(ids.map((u,i)=>[u, ids[(i+1)%ids.length]]))
  if (kind === 'sharpen') ensure(finite(amount ?? 2,1,4), 'Exponent must be 1–4')
  if (kind === 'prune') ensure(finite(amount ?? 10,0,100), 'Cutoff must be 0–100% of the largest weight')
  return {version:1, netuid:s.netuid, block:s.block, rows:s.validators.map(({uid,weights})=>{
    const peak = weights.reduce((max, [,w])=>Math.max(max,w),0)
    let out = weights
    if (kind === 'sharpen' && (amount ?? 2) !== 1) {
      out = weights.map(([u,w])=>[u,Math.round((w/peak)**(amount ?? 2)*65535)]).filter(([,w])=>w>0)
    }
    if (kind === 'prune') out = weights.filter(([,w])=>w*100>=peak*(amount ?? 10))
    if (kind === 'shift') out = weights.map(([u,w])=>[next.get(u),w])
    if (kind === 'empty') out = []
    return {uid,weights:out}
  })}
}
const eps = 1e-10
function compare(base, after, limits, details=true) {
  let gains=0, losses=0, lost=0, drop=0, worstUid=null
  const changes = []
  for (let i=0;i<base.miners.length;i++) {
    const m = base.miners[i]
    const next = after.miners[i]
    ensure(m.uid === next.uid, 'Unstable epoch output ordering')
    const delta = 100*(next.incentive-m.incentive)
    if (delta>0) gains+=delta
    else losses-=delta
    if (-delta>drop) { drop=-delta; worstUid=m.uid }
    const disappears = m.incentive >= 0.001-1e-14 && next.incentive <= 1e-14
    if (disappears) lost++
    if(details) changes.push({uid:m.uid, before:m.incentive, after:next.incentive, delta, disappears, capBefore:m.consensus, capAfter:next.consensus, supportBefore:m.support, supportAfter:next.support})
  }
  // Inspect the effective rows after self-vote masking. Normalizing miner
  // incentives can otherwise hide even a large validator going silent.
  const clearedUids = []
  for (let i=0;i<base.validators.length;i++) {
    const voter=base.validators[i]
    if(voter.weights.length && !after.validators[i].weights.length) clearedUids.push(voter.uid)
  }
  // Include the unallocated bin if one side has no surviving rank.
  const moved = Math.min(100,Math.max(gains,losses))
  const violations = []
  if (!base.retained) violations.push('baseline')
  if (!after.retained) violations.push('empty')
  if (clearedUids.length) violations.push('cleared')
  if (moved > limits.moved+eps) violations.push('moved')
  if (drop > limits.drop+eps) violations.push('drop')
  if (lost > limits.lost) violations.push('lost')
  return {moved,drop,worstUid,lost,cleared:clearedUids.length,clearedUids,violations,changes}
}

export function prepare(s, candidate, settings) {
  validateSnapshot(s)
  validateCandidate(s,candidate)
  const limits=policy(settings)
  const rows=new Map(candidate.rows.map(v=>[v.uid, v.weights]))
  const base=epoch(s)
  const stake=new Map(base.validators.map(v=>[v.uid,v.stakeShare]))
  const custom=Array.isArray(limits.order)
  checkOrder(limits.order,rows)
  const order=s.validators.filter(v=>rows.has(v.uid)).sort((a,b)=>{
    if(custom) return limits.order.indexOf(a.uid)-limits.order.indexOf(b.uid)
    const d = limits.order==='largest' ? b.stake-a.stake : limits.order==='smallest' ? a.stake-b.stake : 0
    return d || a.uid-b.uid
  })
  const index=new Map(order.map((v,i)=>[v.uid,i]))
  const shares=[0]
  for (const v of order) shares.push(shares.at(-1) + 100*stake.get(v.uid))
  function step(n) {
    ensure(int(n,order.length), 'Step outside rollout')
    const after=n===0 ? base : epoch({...s, validators:s.validators.map(v=>
      index.get(v.uid)<n ? {...v,weights:rows.get(v.uid)} : v)})
    const {changes,...metrics}=compare(base,after,limits)
    return {base,after,changes,point:{n,uid:order[n-1]?.uid ?? null,stake:shares[n],retained:after.retained,...metrics}}
  }
  return {step,order:order.map(v=>v.uid),limits,base}
}

export function summarize(points) {
  const first=points.find(p=>p.violations.length)
  const worst=points.reduce((a,b)=>b.moved>a.moved+eps?b:a)
  return {status:first?'BLOCK':'PASS',first:first?.n ?? null,worst:worst.n,peak:worst.moved}
}

// The state at a prefix depends on membership alone. Cache every proven dead
// subset once. Bound CPU work and distinguish exhaustion from impossibility.
export function plan(s,candidate,settings={},budget=4096) {
  const run=prepare(s,candidate,settings)
  const n=run.order.length
  ensure(int(budget,Number.MAX_SAFE_INTEGER),'Search budget must be a nonnegative integer')
  if(budget===0) return {status:'budget',checked:0}
  if(run.step(0).point.violations.length) return {status:'baseline',checked:1}
  if(budget===1) return {status:'budget',checked:1}
  if(run.step(n).point.violations.length) return {status:'terminal',checked:2}
  const penalty=s.miners.length+[...s.validators,...candidate.rows].reduce((a,v)=>a+v.weights.length,0)
  // Reserve enough work for one complete order, including both endpoints.
  // Only an explicit caller budget may cut this initial path short.
  const limit=Math.min(budget,Math.max(n+1,4,Math.floor(3500000/penalty)))
  const failed=new Set()
  const rows=new Map(candidate.rows.map(r=>[r.uid,r.weights]))
  const ix=new Map(run.order.map((u,i)=>[u,1n<<BigInt(i)]))
  const path=[]
  let checked=2,stopped=false
  function visit(mask){
    if(path.length===n) return true
    if(failed.has(mask)) return false
    if(mask!==0n) {
      if(checked>=limit){stopped=true;return false}
      checked++
      const after=epoch({...s,validators:s.validators.map(v=>
        (mask & (ix.get(v.uid)??0n)) ? {...v,weights:rows.get(v.uid)} : v)})
      if(compare(run.base,after,run.limits,false).violations.length){
        failed.add(mask)
        return false
      }
    }
    for(const u of run.order){
      if(mask & ix.get(u)) continue
      path.push(u)
      if(visit(mask | ix.get(u))) return true
      path.pop()
      if(stopped) return false
    }
    failed.add(mask)
    return false
  }
  if(!visit(0n)) return {status:stopped?'budget':'impossible',checked}
  const verified=replay(s,candidate,{...settings,order:path})
  ensure(verified.status==='PASS','Order verification failed')
  return {status:'found',order:path,peak:verified.peak,checked}
}

// Count all n! orders using the 2^n distinct sets of updated rows. We must
// evaluate even unreachable sets to bound movement across *all* orders.
// See docs/orders.md for the recurrence, tie rule and workload limit.
export function analyzeOrders(s,candidate,settings={}) {
  const run=prepare(s,candidate,settings)
  const n=run.order.length
  const work=s.miners.length+s.validators.length+
    [...s.validators,...candidate.rows].reduce((a,v)=>a+v.weights.length,0)
  if(n>12 || (2**n)*work>2_000_000) return {status:'budget'}

  const ids=run.order.slice().sort((a,b)=>a-b)
  const bits=new Map(ids.map((uid,i)=>[uid,1<<i]))
  const weights=new Map(candidate.rows.map(r=>[r.uid,r.weights]))
  const replacements=s.validators.map(v=>weights.has(v.uid)?{...v,weights:weights.get(v.uid)}:v)
  const flags=s.validators.map(v=>bits.get(v.uid)??0)
  const states=1<<n, full=states-1
  const factorial=[1]
  for(let i=1;i<=n;i++) factorial.push(i*factorial[i-1])
  const firstFailures=Array(n+1).fill(0)
  const count=new Uint32Array(states) // 12! fits in unsigned 32 bits.
  const size=new Uint8Array(states)
  const peak=new Float64Array(states)
  count[0]=1
  let worstPeak=0
  for(let mask=0;mask<states;mask++) {
    if(mask) size[mask]=size[mask&(mask-1)]+1
    const after=mask===0?run.base:epoch({...s, validators:s.validators.map((v,i)=>
      mask & flags[i] ? replacements[i] : v)})
    const point=compare(run.base,after,run.limits,false)
    worstPeak=Math.max(worstPeak,point.moved)
    if(point.violations.length) {
      // None of the suffixes following this first failing prefix can pass.
      firstFailures[size[mask]]+=count[mask]*factorial[n-size[mask]]
      count[mask]=0
      peak[mask]=Infinity
      continue
    }
    peak[mask]=point.moved
    for(let bit=1;bit<states;bit<<=1) {
      if(!(mask & bit)) count[mask|bit]+=count[mask]
    }
  }
  const passing=count[full]
  const total=factorial[n]
  ensure(firstFailures.reduce((a,b)=>a+b,passing)===total,'Order counts do not balance')
  let bestOrder=null, bestPeak=null
  if(passing) {
    // Reverse pass gives the least possible maximum movement from each set.
    for(let mask=full-1;mask>=0;mask--) {
      let suffix=Infinity
      for(let bit=1;bit<states;bit<<=1) {
        if(!(mask & bit)) suffix=Math.min(suffix,peak[mask|bit])
      }
      peak[mask]=Math.max(peak[mask],suffix)
    }
    bestPeak=peak[0]
    bestOrder=[]
    let mask=0
    while(mask!==full) {
      // Ascending IDs make optimal ties independent of input and display order.
      const uid=ids.find(id=>!(mask & bits.get(id)) && peak[mask|bits.get(id)]<=bestPeak)
      ensure(uid!==undefined,'No continuation for the passing order')
      mask|=bits.get(uid)
      bestOrder.push(uid)
    }
    const witness=replay(s,candidate,{...run.limits,order:bestOrder})
    ensure(witness.status==='PASS' && Math.abs(witness.peak-bestPeak)<=eps,'Best order verification failed')
  }
  return {status:'exact',total,passing,firstFailures,bestOrder,bestPeak,worstPeak,checked:states}
}

export function replay(s,p,settings) {
  const run=prepare(s,p,settings)
  const points=Array.from({length:run.order.length+1},(_,n)=>run.step(n).point)
  return {...run,points,...summarize(points)}
}
export function evidence(run,s) {
  const {limits,points,status,first,worst,peak}=run
  const collect = n=>run.step(n).changes.sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta)||a.uid-b.uid)
  return {version:1,model:'weightshift/1',netuid:s.netuid,block:s.block,kappa:s.kappa,limits,status,first,worst,peak,points,
    atFirst:first===null?[]:collect(first),atPeak:collect(worst),atFinal:collect(points.length-1)}
}

export function explain(step,uid) {
  const cap = step.changes.find(x=>x.uid===uid)
  ensure(cap,'Unknown target UID')
  const old=new Map(step.base.validators.map(v=>[v.uid,v]))
  const weight=v=>v.weights.find(w=>w[0]===uid)?.[1]??0
  return step.after.validators.map(v=>{
    const before=weight(old.get(v.uid)), after=weight(v)
    const keptBefore=Math.min(before,cap.capBefore), keptAfter=Math.min(after,cap.capAfter)
    const rawDelta=v.stakeShare*(keptAfter-keptBefore)
    return {uid:v.uid,stake:v.stakeShare,before,after,keptBefore,keptAfter,rawDelta}
  }).sort((a,b)=>Math.abs(b.rawDelta)-Math.abs(a.rawDelta)||b.stake-a.stake||a.uid-b.uid)
}

export function calibration(s,kind,amount,limits) {
  // Exhaust only the lower points on the displayed grid. No monotonicity assumption.
  if (!['sharpen','prune'].includes(kind)) return null
  const scale=kind==='sharpen'?10:1
  const floor=kind==='sharpen'?10:0
  for(let i=Math.ceil(amount*scale)-1;i>=floor;i--) {
    const value=i/scale
    const trial=prepare(s,scenario(s,kind,value),limits)
    let peak=0
    for(let n=trial.order.length;n>=0;n--) {
      const point=trial.step(n).point
      if(point.violations.length) break
      peak=Math.max(peak,point.moved)
      if(n===0) return {value,peak}
    }
  }
  return null
}
export function bundle(snapshot,candidate,limits) {
  return {kind:'weightshift-case',version:1,snapshot,candidate,limits}
}
export function unpack(data) {
  ensure(data?.kind==='weightshift-case' && data.version===1 && object(data.limits), 'Expected a Weightshift v1 case')
  const s=validateSnapshot(data.snapshot)
  const candidate=validateCandidate(s,data.candidate)
  const limits=policy(data.limits)
  checkOrder(limits.order,new Set(candidate.rows.map(row=>row.uid)))
  return bundle(s,candidate,limits)
}
