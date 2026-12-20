import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {bindObservation} from '../src/bind.mjs'
import {parseDocument,verify} from '../src/verify.mjs'

const read = (name,parse=parseDocument) => parse(readFileSync(new URL('../fixtures/'+name+'.json',import.meta.url),'utf8'))
const sample = read('observations/sn93-m1')
function packet(o = sample) {
  const {network,netuid,mechid,validatorUid,block,hash,validatorIdentity,targetIdentityDigest}=o
  return {version:2,context:{network,netuid,mechid,validatorUid,block,hash,validatorIdentity,targetIdentityDigest},
    policy:{require:['chain']},expected:structuredClone(o.row),observed:{}}
}
function fail(code, raw, p=packet()) {
  assert.throws(()=>bindObservation(p,raw),{message:code})
}

test('binding is immutable and preserves exact u16 pairs and other stages',()=>{
  const raw=structuredClone(sample), p=packet(raw)
  p.observed.sdk=structuredClone(raw.row)
  const result=bindObservation(p,raw)
  assert.notEqual(result,p)
  assert.notEqual(result.observed,p.observed)
  assert.equal(p.observed.chain,undefined)
  assert.deepEqual(result.observed,{sdk:p.observed.sdk,chain:raw.row})
  result.observed.chain.uids[0]=0
  result.observed.chain.weights[0]=0
  assert.deepEqual(raw,sample)
  fail('CHAIN_ALREADY_SET',raw,result)
  fail('OBSERVATION_PACKET',raw,{version:2,context:p.context})
})

test('all four finalized observations bind to their exact contexts',()=>{
  for(const name of ['sn93-m0','sn93-m1-before','sn93-m1','sn51-m0']) {
    const raw=read('observations/'+name)
    assert.deepEqual(bindObservation(packet(raw),raw).observed.chain,raw.row)
  }
  fail('OBSERVATION_SCOPE',read('observations/sn93-m0'))
  fail('OBSERVATION_SCOPE',read('observations/sn93-m1-before'))
  fail('OBSERVATION_SCOPE',read('observations/sn51-m0'))
})

test('independent fraction path at SN51 joins by UID even in a different order',()=>{
  const o=read('observations/sn51-m0')
  // The v1 settlement has floating-point shares, unlike an integer-only v2 packet.
  const settlement=read('finney-51-9756416',JSON.parse)
  const weights=settlement.validators.find(v=>v.uid===o.validatorUid).weights
  const peak=Math.max(...weights.map(([,w])=>w))
  const pairs=weights.map(([u,w])=>[u,Math.round(w/peak*65535)]).sort(([a],[b])=>a-b)
  assert.equal(settlement.metadata.chain.hash,o.hash)
  assert.notDeepEqual(pairs.map(x=>x[0]),o.row.uids)
  const p=packet(o)
  p.expected={uids:pairs.map(x=>x[0]),weights:pairs.map(x=>x[1])}
  const bound=bindObservation(p,o)
  assert.equal(verify(bound).status,'PASS')
  bound.observed.chain.weights[0]++
  assert.equal(verify(bound).status,'BLOCK')
})

test('requires the complete observation namespace, Finney genesis and finality',()=>{
  const reject=(code,field,value)=>fail(code,{...sample,[field]:value})
  const {pendingCommitBlocks,...missing}=sample
  fail('OBSERVATION_SCHEMA',missing)
  reject('OBSERVATION_SCHEMA','schema','weightshift/observation/2')
  reject('OBSERVATION_SCHEMA','unaccounted',true)
  for(const [field,value] of Object.entries({
    genesis:'0x'+'ab'.repeat(32),network:'test',mechid:0,mechanismIndex:93,
    mechanismCount:1,validatorUid:59,netuid:51,block:9757050,hash:'0x'+'a'.repeat(64)
  }))reject('OBSERVATION_SCOPE',field,value)
  for(const [field,value] of Object.entries({
    finalizedAtRead:sample.block,parent:sample.hash,specVersion:0,timestamp:'2026-02-31T00:00:00+00:00'
  }))reject('OBSERVATION_HEADER',field,value)
  const forged={...sample,hash:'0x'+'0'.repeat(64)}
  fail('OBSERVATION_HEADER',forged,packet(forged))
  const outOfRange={...sample,netuid:4096,mechanismIndex:8192}
  fail('OBSERVATION_SCOPE',outOfRange,packet(outOfRange))
})

test('rejects contradictory update metadata or ambiguous registrations',()=>{
  for(const [field,value] of Object.entries({
    commitReveal:0,lastUpdate:sample.lastUpdate-1,ageBlocks:-1,activityCutoff:false,
    pendingCommitBlocks:[sample.block+1],metagraphActive:null,validatorPermit:1,epochConsensus:'?'
  }))fail('OBSERVATION_UPDATES',{...sample,[field]:value})
  fail('OBSERVATION_UPDATES',{...sample,pendingCommitBlocks:[123,121]})
  fail('OBSERVATION_UPDATES',{...sample,pendingCommitBlocks:[sample.lastUpdate+1]})
  fail('OBSERVATION_REGISTRATION',{...sample,validatorRegistration:sample.lastUpdate+1})
  fail('OBSERVATION_REGISTRATION',{...sample,pendingCommitBlocks:[sample.validatorRegistration-1]})
  fail('OBSERVATION_REGISTRATION',{...sample,targetsRegisteredAfterUpdate:[157]})
})

test('context identity pins must be complete and agree with the archive',()=>{
  const p=packet()
  for (const field of ['validatorIdentity','targetIdentityDigest']) {
    fail('OBSERVATION_IDENTITY',{...sample,[field]:'a'.repeat(64)})
    fail('OBSERVATION_IDENTITY',{...sample,[field]:'0'.repeat(64)})
    const partial=structuredClone(p)
    delete partial.context[field]
    fail('OBSERVATION_IDENTITY',sample,partial)
  }
  delete p.context.validatorIdentity
  delete p.context.targetIdentityDigest
  assert.deepEqual(bindObservation(p,sample).observed.chain,sample.row)
})

test('rejects ambiguous, empty or invalid raw storage rows',()=>{
  for(const row of [null,{}, {uids:[],weights:[]}, {uids:[1],weights:[]},
    {uids:[1,1],weights:[3,2]}, {uids:[true],weights:[2]}, {uids:[1],weights:[0]},
    {uids:[65536],weights:[42]}, {uids:[1],weights:[0.5]}, {uids:[1],weights:[-1]},
    {uids:[1],weights:[65536]}, {uids:[1],weights:[1],extra:0}]) {
    fail('OBSERVATION_ROW',{...sample,row})
  }
})
