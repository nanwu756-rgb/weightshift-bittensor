import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {bindObservation,observationDetails} from '../src/bind.mjs'
import {verify,markdown,parseDocument} from '../src/verify.mjs'

const read = name => parseDocument(readFileSync(new URL('../fixtures/'+name+'.json',import.meta.url),'utf8'))
const archived = read('observations/sn93-m1')
const baseline = read('gate/finney-baseline')
const lock = (p=baseline,since=archived.lastUpdate) => ({
  context:{...p.context},expected:structuredClone(p.expected),
  policy:{require:['chain'],requireUpdateSince:since}
})
// Synthetic control for the disabled mode. All four published observations have CR on.
const plain = () => ({...archived,commitReveal:false,pendingCommitBlocks:[]})
const bound = (o=archived) => bindObservation(structuredClone(baseline),o)

test('a default review distinguishes structure-checked files from a bare row',()=>{
  const p=bound(),r=verify(p)
  assert.equal(r.status,'PASS')
  assert.equal(r.update.status,'NOT_REQUIRED')
  assert.equal(r.update.source,'observation')
  assert.equal(r.update.since,null)
  assert.equal(r.update.lastUpdate,9757051)
  assert.equal(r.update.ageBlocks,9)
  assert.equal(r.update.commitReveal,true)
  assert.deepEqual(r.update.pendingCommitBlocks,[9756734,9756840,9756945,9757051])
  const md=markdown(r)
  assert.match(md,/LastUpdate #9757051.*#9757060 = 9 blocks.*commit-reveal on.*4 pending/)
  assert.match(md,/Reveal remains unproven/)
  const raw=verify(parseDocument(JSON.stringify(p)))
  assert.equal(raw.status,'PASS')
  assert.equal(raw.update.source,'row')
  assert.equal(raw.update.lastUpdate,null)
  assert.equal(raw.update.commitReveal,null)
  assert.equal(raw.update.pendingCommitBlocks,null)
  assert.match(markdown(raw),/No observation was bound/)
  assert.equal(verify(baseline).update.source,'missing')
  assert.equal(verify(read('gate/leadpoet-fixed')).update,undefined)
})

test('SN93 matching rows keep separate outcomes for mapping and the new commit',()=>{
  const p=bound(),l=read('gate/sn93-update-lock'),r=verify(p,l)
  assert.equal(r.status,'UNKNOWN')
  assert.equal(r.exitCode,3)
  assert.equal(r.first,'chain')
  assert.equal(r.code,'PENDING_COMMITS')
  assert.equal(r.policy.requireUpdateSince,9757051)
  assert.equal(r.update.status,'UNKNOWN')
  assert.equal(r.stages[0].status,'PASS')
  assert.equal(r.stages[0].code,'MATCH')
  assert.match(markdown(r),/Required LastUpdate ≥ #9757051 · PENDING_COMMITS/)
  const before=read('observations/sn93-m1-before')
  assert.deepEqual(before.row,p.observed.chain)
  assert.equal(before.pendingCommitBlocks.length+1,r.update.pendingCommitBlocks.length)
  assert.equal(verify(bound({...archived,pendingCommitBlocks:[]}),l).code,'COMMIT_REVEAL')
  assert.equal(verify(bound({...archived,commitReveal:false}),l).code,'PENDING_COMMITS')
})

test('the same subnet and block can have a much older mechanism update',()=>{
  const raw=read('observations/sn93-m0')
  const p=structuredClone(baseline)
  p.context.mechid=0
  p.context.targetIdentityDigest=raw.targetIdentityDigest
  p.expected=raw.row
  const r=verify(bindObservation(p,raw),lock(p))
  assert.equal(r.status,'UNKNOWN')
  assert.equal(r.code,'UPDATE_TOO_OLD')
  assert.equal(r.update.ageBlocks,734600)
  assert.deepEqual(r.update.pendingCommitBlocks,[])
  assert.equal(r.stages[0].code,'MATCH')
})

test('plain readback checks the inclusive lower bound, with no transaction claim',()=>{
  const p=bound(plain()),ok=verify(p,lock())
  assert.equal(ok.status,'PASS')
  assert.equal(ok.update.code,'UPDATE_RECENT')
  assert.equal(ok.update.status,'PASS')
  assert.equal(ok.update.commitReveal,false)
  assert.match(markdown(ok),/cannot identify a transaction/)
  assert.match(markdown(ok),/does not prove submission, settlement or payment/)
  const old=verify(p,lock(p,archived.lastUpdate+1))
  assert.equal(old.status,'UNKNOWN')
  assert.equal(old.update.code,'UPDATE_TOO_OLD')
  assert.equal(verify(p,lock(p,archived.block+1)).status,'UNKNOWN')
})

test('serializing, copying or editing a bound packet cannot carry a previous observation',()=>{
  const o=plain(),p=bound(o),l=lock()
  for(const clone of [{...p},structuredClone(p),parseDocument(JSON.stringify(p))]){
    assert.equal(verify(clone,l).code,'NO_OBSERVATION')
    assert.equal(verify(clone,l).status,'UNKNOWN')
  }
  const missing=verify(baseline,l)
  assert.equal(missing.status,'UNKNOWN')
  assert.equal(missing.code,'MISSING_STAGE')
  assert.equal(missing.update.code,'NO_OBSERVATION')
  o.commitReveal=true
  o.pendingCommitBlocks.push(9757051)
  observationDetails(p).pendingCommitBlocks.push(9757051)
  verify(p,l).update.pendingCommitBlocks.push(9757051)
  assert.equal(verify(p,l).status,'PASS')
  p.context.validatorUid++
  assert.equal(verify(p,lock(p)).code,'NO_OBSERVATION')
  const edited=bound(plain())
  edited.observed.chain.weights[0]--
  assert.equal(verify(edited,l).status,'BLOCK')
  edited.expected.weights[0]--
  assert.equal(verify(edited,lock(edited)).code,'NO_OBSERVATION')
})

test('a known mismatch still blocks when update evidence is inconclusive',()=>{
  const p=bound()
  p.expected.weights[0]--
  const bad=verify(p,lock(p))
  assert.equal(bad.status,'BLOCK')
  assert.equal(bad.code,'MISMATCH')
  assert.equal(bad.update.code,'PENDING_COMMITS')
  p.observed.sdk={uids:[1,2],weights:[5]}
  const earlier=verify(p,lock(p))
  assert.equal(earlier.first,'sdk')
  assert.equal(earlier.code,'LENGTH')
  assert.equal(earlier.exitCode,1)
})

test('only a chain lock can impose a positive integral update bound',()=>{
  const p=bound(plain()),l=lock()
  assert.throws(()=>verify({...p,policy:l.policy},l),/POLICY/)
  assert.throws(()=>verify({...p,update:observationDetails(p)},l),/PACKET/)
  assert.throws(()=>verify({...p,observed:{chain:{...p.observed.chain,ageBlocks:0}}},l),/ROW/)
  for(const v of [0,-1,0.5,NaN,true,'1',null,Number.MAX_SAFE_INTEGER+1]){
    assert.throws(()=>verify(p,lock(p,v)),/UPDATE_POLICY/)
  }
  l.policy.require=['sdk']
  assert.throws(()=>verify(p,l),/UPDATE_POLICY/)
})
