import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {epoch} from '../src/yuma.mjs'
import {validateSnapshot} from '../src/check.mjs'
import {pairedMetrics} from '../src/settled.mjs'

const fixtures=[[8,9756459],[51,9756416],[64,9756403]].flatMap(([id,h])=>
  [0,360,7200,50400].map(delta=>validateSnapshot(JSON.parse(
    readFileSync(new URL(`../fixtures/finney-${id}-${h-delta}.json`,import.meta.url))))))
test('All twelve pinned epochs agree at stored precision, including every nonzero UID',()=>{
  let checks=0,positives=0,matched=0,clipped=0,closer=0
  for(const s of fixtures){
    const meta=s.metadata,c=meta.chain,m=pairedMetrics(s)
    assert.equal(meta.inputBlock,s.block-1)
    assert.equal(meta.weightsBlock,s.block-(meta.commitReveal?0:1))
    assert.equal(meta.settlementBlock,c.lastYumaStep)
    assert.equal(c.lastYumaStep,s.block)
    assert.equal(c.specVersion,s.block>9750000?600:s.block>9740000?508:502)
    assert.equal(c.sdkParity.mismatches,0)
    assert.equal(m.positiveMatched,m.nonzero)
    assert.equal(m.matched,256)
    assert.ok(m.tv>0&&m.tv<0.133)
    assert.ok(m.carry!==null)
    if(s.netuid===8) assert.equal(m.carry,0)
    matched+=m.matched
    positives+=m.nonzero
    checks+=c.sdkParity.comparisons
    clipped+=c.sdkParity.constrained
    closer+=Number(m.tv<m.carry)
    assert.doesNotMatch(JSON.stringify(s),/"(hotkey|coldkey|axon|ip|endpoint|commitments)"\s*:/i)
  }
  assert.deepEqual([checks,clipped,matched,positives,closer],[268,134,3072,397,8])
})
test('Model outputs are independent of settled labels and the carry-forward baseline',()=>{
  for(const s of fixtures) {
    const zero={...s,metadata:{},miners:s.miners.map(({uid})=>({uid,incentive:0}))}
    assert.deepEqual(epoch(zero),epoch(s))
  }
})
test('One altered recorded unit breaks agreement at the correct UID',()=>{
  const s=structuredClone(fixtures[0])
  const target=s.miners.find(m=>m.incentive>0)
  target.incentive-=1/65535
  const m=pairedMetrics(s)
  assert.equal(m.matched,255)
  assert.deepEqual(m.errors.filter(e=>e.modeled!==e.recorded).map(e=>e.uid),[target.uid])
})
test('An unavailable carry baseline is distinct from an unchanged distribution',()=>{
  const s=structuredClone(fixtures[0])
  s.metadata.previousIncentives.fill(0)
  assert.equal(pairedMetrics(s).carry,null)
  s.metadata.previousIncentives.pop()
  assert.throws(()=>pairedMetrics(s),/previous incentive/)
})
test('Positive model shares below storage resolution are not counted as nonzero integers',()=>{
  const rows=fixtures.map(pairedMetrics)
  assert.deepEqual(rows.map(r=>r.belowUids.length),[81,81,81,81,20,21,28,25,0,0,0,0])
  assert.ok(rows[4].belowUids.includes(2))
  assert.equal(rows[0].belowPercent.toFixed(6),'0.113795')
  const changed=structuredClone(fixtures[0])
  changed.miners.find(m=>m.uid===4).incentive=1/65535
  assert.equal(pairedMetrics(changed).belowUids.length,80)
})
