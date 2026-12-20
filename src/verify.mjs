// One offline verifier shared by the browser, CLI, Python adapter and GitHub Action.
// Input order has no semantics. Never zip arrays of unequal length.
import {observationDetails} from './bind.mjs'

export const LIMIT = 2 * 1024 * 1024
export const EXIT = Object.freeze({PASS:0, BLOCK:1, ERROR:2, UNKNOWN:3})
const kinds = ['budget','gateway','sdk','chain']
const own = (x,k)=>Object.prototype.hasOwnProperty.call(x,k)
function demand(ok,code) { if (!ok) throw new Error(code) }
function object(x,keys,code) {
  demand(x && typeof x==='object' && !Array.isArray(x) && Object.keys(x).every(k=>keys.includes(k)),code)
}
const uint=(n,limit=65535)=>Number.isSafeInteger(n)&&n>=0&&n<=limit
function scope(x) {
  object(x,['netuid','mechid','network','validatorUid','block','hash','validatorIdentity','targetIdentityDigest'],'CONTEXT')
  demand(['finney','test','replay','local'].includes(x.network) && (uint(x.netuid)||x.network==='replay'&&x.netuid===null)
    && uint(x.mechid,255), 'CONTEXT')
  if(own(x,'validatorUid')) demand(uint(x.validatorUid),'VALIDATOR_UID')
  if(own(x,'block')) demand(uint(x.block,Number.MAX_SAFE_INTEGER),'BLOCK_HEIGHT')
  if(own(x,'hash')) demand(typeof x.hash==='string'&&/^0x[0-9a-f]{64}$/.test(x.hash)&&own(x,'block'),'BLOCK_HASH')
  if(own(x,'validatorIdentity')||own(x,'targetIdentityDigest')){
    demand(['validatorIdentity','targetIdentityDigest'].every(k=>typeof x[k]==='string'&&/^[a-f0-9]{64}$/.test(x[k]))&&own(x,'validatorUid')&&own(x,'hash'),'IDENTITY')
  }
  return x
}
function policy(x,fromLock=false) {
  object(x,fromLock?['require','protect','requireUpdateSince']:['require','protect'],'POLICY')
  demand(Array.isArray(x.require)&&x.require.length>0&&x.require.every(k=>kinds.includes(k))
    && new Set(x.require).size===x.require.length,'REQUIRED_STAGES')
  const protectedUids=own(x,'protect')?x.protect:[]
  demand(Array.isArray(protectedUids)&&protectedUids.length<=65536&&protectedUids.every(n=>uint(n))
    &&new Set(protectedUids).size===protectedUids.length,'PROTECTED_UIDS')
  const spec={require:x.require, protect:protectedUids}
  if(fromLock && own(x,'requireUpdateSince')){
    demand(x.require.includes('chain') && uint(x.requireUpdateSince,Number.MAX_SAFE_INTEGER)
      && x.requireUpdateSince>0,'UPDATE_POLICY')
    spec.requireUpdateSince=x.requireUpdateSince
  }
  return spec
}

// LastUpdate can advance at commit time. Keep it separate from the visible
// mapping even when the lock makes both checks mandatory.
function updateEvidence(packet,since=null) {
  const detail=observationDetails(packet)
  const source=detail?'observation':packet.observed.chain==null?'missing':'row'
  const code=since===null?'NOT_REQUIRED':
    !detail?'NO_OBSERVATION':
    detail.lastUpdate<since?'UPDATE_TOO_OLD':
    detail.pendingCommitBlocks.length?'PENDING_COMMITS':
    detail.commitReveal?'COMMIT_REVEAL':'UPDATE_RECENT'
  const status=since===null?'NOT_REQUIRED':code==='UPDATE_RECENT'?'PASS':'UNKNOWN'
  const limitation=!detail?'No observation was bound to this row.':
    detail.commitReveal || detail.pendingCommitBlocks.length
      ?'A commitment can advance LastUpdate before a public row changes. Reveal remains unproven.'
      :'LastUpdate alone cannot identify a transaction or establish when the mode changed.'
  return {source,since,status,code,limitation,
    lastUpdate:detail?.lastUpdate??null,ageBlocks:detail?.ageBlocks??null,
    commitReveal:detail?.commitReveal??null,pendingCommitBlocks:detail?.pendingCommitBlocks??null}
}
function row(x) {
  object(x,['uids','weights'],'ROW')
  demand(Array.isArray(x.uids)&&Array.isArray(x.weights)&&x.uids.length<=65536&&x.weights.length<=65536,'ARRAYS')
  demand(x.uids.every(n=>uint(n))&&x.weights.every(n=>uint(n)),'U16_RANGE')
  const pairs=new Map(),seen=new Set()
  if (x.uids.length!==x.weights.length) return {problem:'LENGTH'}
  for(let i=0;i<x.uids.length;i++) {
    const key=x.uids[i]
    if (seen.has(key)) return {problem:'DUPLICATE',uid:key}
    seen.add(key)
    pairs.set(key,x.weights[i])
  }
  return {pairs}
}
function sameContext(a,b) {
  return Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>a[k]===b[k])
}
// Pair equal integers by value only when both sides have a single owner.
// Repeated amounts do not identify a unique path through a serializer.
function compareOwners(base,actual) {
  const group=map=>{
    const index=new Map()
    for(const [uid,value] of map){
      let g=index.get(value)
      if(!g){g=[];index.set(value,g)}
      g.push(uid)
    }
    return index
  }
  const left=group(base),right=group(actual),moves=[]
  let sameValues=base.size===actual.size, ambiguous=false
  for(const [value,ids] of left){
    const others=right.get(value)
    if(!others||ids.length!==others.length)sameValues=false
    if(!others||value===0)continue
    if(ids.length===1&&others.length===1){
      if(ids[0]!==others[0])moves.push({value,expectedUid:ids[0],observedUid:others[0]})
    }else if(ids.some(u=>actual.get(u)!==value)||others.some(u=>base.get(u)!==value))ambiguous=true
  }
  moves.sort((a,b)=>b.value-a.value)
  return {sameValues,ambiguous,moves}
}
function resultMap(base,actual,protect) {
  const ids=[...new Set([...base.keys(),...actual.keys(),...protect])].sort((a,b)=>a-b)
  const diffs=[]
  const sum=m=>[...m.values()].reduce((a,b)=>a+b,0)
  const sa=sum(base),sb=sum(actual)
  let movement=0
  for(const uid of ids){
    const expected=base.get(uid)??0, observed=actual.get(uid)??0
    if (sa&&sb) movement+=Math.abs(expected/sa-observed/sb)
    const code=protect.has(uid)&&!observed?'FLOOR':expected===observed&&base.has(uid)===actual.has(uid)?null:
      !base.has(uid)?'EXTRA_UID':!actual.has(uid)?'MISSING_UID':
      'CHANGED'
    if(code) diffs.push({uid,expected:base.get(uid)??null,observed:actual.get(uid)??null,code})
  }
  return {diffs,rowTvPercent:sa&&sb?50*movement:null}
}
export function verify(packet,lock) {
  object(packet,['version','context','policy','expected','observed'],'PACKET')
  demand(packet.version===2,'VERSION')
  const context=scope(packet.context)
  const spec=policy(packet.policy)
  if(lock!==undefined){
    object(lock,['context','policy','expected'],'LOCK')
    demand(sameContext(scope(lock.context),context),'LOCK_CONTEXT')
    const pinned=policy(lock.policy,true)
    spec.require=[...new Set([...pinned.require,...spec.require])]
    spec.protect=[...new Set([...pinned.protect,...spec.protect])]
    if(own(pinned,'requireUpdateSince'))spec.requireUpdateSince=pinned.requireUpdateSince
    demand(own(lock,'expected'),'LOCK_EXPECTED')
    {
      const pin=row(lock.expected)
      demand(!pin.problem&&pin.pairs.size>0&&[...pin.pairs.values()].some(Boolean),'LOCK_EXPECTED')
      if(packet.expected!=null){
        const test=row(packet.expected)
        demand(!test.problem&&!resultMap(pin.pairs,test.pairs,new Set()).diffs.length,'LOCK_EXPECTED')
      }
    }
  }
  const reference=lock?.expected??packet.expected
  const anchor=reference==null?null:row(reference)
  demand(!anchor?.problem,'AMBIGUOUS_REFERENCE')
  const expected=anchor?.pairs
  const required=new Set(spec.require),protect=new Set(spec.protect)
  object(packet.observed,kinds,'OBSERVED')
  const stages=[]
  for(const key of kinds){
    if(!required.has(key)&&!own(packet.observed,key))continue
    const current=packet.observed[key]
    let evidence={key,status:'UNKNOWN',code:'MISSING_STAGE',diffs:[],rowTvPercent:null}
    if(current!=null){
      const {pairs,problem,uid}=row(current)
      evidence.uids=current.uids.length
      evidence.weights=current.weights.length
      if(problem) Object.assign(evidence,{status:'BLOCK',code:problem,...(uid===undefined?{}:{uid})})
      else if(!expected?.size||![...expected.values()].some(Boolean)){
        evidence.code='MISSING_REFERENCE'
        const absent=[...protect].filter(u=>!pairs.get(u))
        if(absent.length)Object.assign(evidence,{status:'BLOCK',code:'FLOOR',diffs:absent.map(uid=>({uid,expected:null,observed:pairs.get(uid)??null,code:'FLOOR'}))})
      }
      else {
        const diff=resultMap(expected,pairs,protect)
        const code=diff.diffs.some(x=>x.code==='FLOOR')?'FLOOR':diff.diffs.length?'MISMATCH':'MATCH'
        if(code==='MISMATCH')evidence.assignment=compareOwners(expected,pairs)
        Object.assign(evidence,diff,{status:code==='MATCH'?'PASS':'BLOCK',code})
      }
    }
    stages.push(evidence)
  }
  let update
  if(required.has('chain')||own(packet.observed,'chain')){
    // A chain comparison must be explicitly pinned to a validator and finalized block.
    demand(own(context,'validatorUid')&&own(context,'hash')&&!/^0x0+$/.test(context.hash)&&context.netuid>0&&context.netuid<4096&&context.mechid<16&&['finney','test'].includes(context.network),'CHAIN_SCOPE')
    update=updateEvidence(packet,spec.requireUpdateSince)
  }
  const first=stages.find(x=>x.status==='BLOCK')??stages.find(x=>x.status==='UNKNOWN')
    ??(update?.status==='UNKNOWN'?{key:'chain',status:update.status,code:update.code}:null)
  const status=first?.status??'PASS'
  return {version:2,status,exitCode:EXIT[status],context,policy:spec,expectedCount:expected?.size??0,
    first:first?.key??null,code:first?.code??'MATCH',stages,...(update?{update}:{})}
}

export function parseDocument(text) {
  demand(typeof text==='string'&&new TextEncoder().encode(text).length<=LIMIT,'SIZE')
  // Duplicate JSON keys can silently substitute a different policy or row.
  const scan=text.replace(/^\ufeff/,'')
  const stack=[]
  for (const token of scan.matchAll(/"(?:\\.|[^"\\])*"\s*:?|[{}[\]]/g)){
    const t=token[0]
    if (t==='{'||t==='['){demand(stack.length<24,'DEPTH');stack.push(new Set())}
    else if(t==='}'||t===']') stack.pop()
    else if(t.endsWith(':')){
      let k
      try {k=JSON.parse(t.slice(0,-1))}catch{throw new Error('JSON')}
      const keys=stack.at(-1)
      demand(keys&&!keys.has(k),'DUPLICATE_KEY')
      keys.add(k)
    }
  }
  // The wire schema contains integers only. Reject decimals before JS can round them.
  if(/[.eE]/.test(scan.replace(/"(?:\\.|[^"\\])*"/g,'').replace(/true|false/g,'')))throw new Error('NON_INTEGER')
  try{return JSON.parse(scan)}catch{throw new Error('JSON')}
}
export function markdown(report) {
  const {context:c}=report
  const lines=['## Weightshift 2 · '+report.status,'',
    c.network+' · SN'+(c.netuid??'–')+' · mechanism '+c.mechid+
      (own(c,'validatorUid')?' · validator '+c.validatorUid:'')+(own(c,'block')?' · block '+c.block:''),'',
    '| Output | Status | Reason | UID / value count | UID differences |','|---|---|---|---:|---:|']
  for(const s of report.stages){
    const compared=['MATCH','MISMATCH','FLOOR'].includes(s.code)
    lines.push('| '+[s.key,s.status,s.code,s.uids===undefined?'–':s.uids+' / '+s.weights,compared?s.diffs.length:'–'].join(' | ')+' |')
  }
  for(const s of report.stages)if(s.diffs.length){
    lines.push('','**'+s.key+'** (first 8, u16)','')
    if(s.assignment?.sameValues)lines.push('Same values, different mapping. Check whether IDs and values were sorted or filtered separately.','')
    for(const m of s.assignment?.moves.slice(0,3)??[])lines.push('- Weight '+m.value+' · expected UID '+m.expectedUid+' · observed UID '+m.observedUid)
    if(s.assignment?.ambiguous)lines.push('- Repeated weights have ambiguous owners. See the per-UID differences.')
    for(const d of s.diffs.slice(0,8))lines.push('- UID '+d.uid+' · '+(d.expected??(d.code==='FLOOR'?'≥1':'∅'))+' → '+(d.observed??'∅')+' · '+d.code)
  }
  const update=report.update
  if(update){
    lines.push('','### Update evidence · '+update.status,'')
    if(update.since!==null)lines.push('Required LastUpdate ≥ #'+update.since+' · '+update.code,'')
    if(update.source==='observation'){
      lines.push('Observation file checked for structure and scope. This report performs no network read.','',
        'LastUpdate #'+update.lastUpdate+' · age at #'+c.block+' = '+update.ageBlocks+' blocks · commit-reveal '+
        (update.commitReveal?'on':'off')+' · '+update.pendingCommitBlocks.length+' pending commits','')
    }
    lines.push(update.limitation)
  }
  lines.push('',(update?'Supplied evidence only. ':'Supplied row comparison only. ')+
    'This does not prove submission, settlement or payment.')
  return lines.join('\n')+'\n'
}
