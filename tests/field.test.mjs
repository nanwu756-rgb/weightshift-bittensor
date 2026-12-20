import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { replay, analyzeOrders } from '../src/check.mjs'
import { pairedMetrics, storedComparison } from '../src/settled.mjs'
const load=name=>JSON.parse(readFileSync(new URL('../fixtures/'+name+'.json',import.meta.url)))
const before=load('history-51-9748856'), after=load('finney-51-9749216')
const {history}=load('field')
test('SN51 observed changes are the six changed rows and all 64 configurations isolate UID 3',()=>{
  const changed=after.validators.filter((v,i)=>JSON.stringify(v.weights)!==JSON.stringify(before.validators[i].weights))
  assert.deepEqual(history.rows,changed.map(({uid,weights})=>({uid,weights})))
  assert.equal(history.rows.length,6)
  assert.equal(pairedMetrics(before).matched,256)
  assert.equal(pairedMetrics(after).matched,256)
  const outcomes={pass:1,fail:0}
  const baseline=replay(before,history).points[0]
  assert.deepEqual(baseline.violations,[])
  for(let mask=1;mask<64;mask++){
    const rows=history.rows.filter((_,i)=>mask&(1<<i))
    const {violations}=replay(before,{...history,rows}).points.at(-1)
    const has3=rows.some(row=>row.uid===3)
    assert.equal(violations.length>0,has3)
    outcomes[has3?'fail':'pass']++
  }
  assert.deepEqual(outcomes,{pass:32,fail:32})
  const rest={...history,rows:history.rows.filter(v=>v.uid!==3)}
  assert.equal(analyzeOrders(before,rest).passing,120)
})
test('Common resolution truncates before normalization and rejects a different target order',()=>{
  const r=replay(before,history)
  const values=storedComparison(r,after)
  assert.equal(values.moved.toFixed(6),'7.150769')
  assert.equal(values.residual.toFixed(6),'0.001723')
  assert.throws(()=>storedComparison(r,{...after,miners:[...after.miners].reverse()}),/positions/)
  assert.throws(()=>storedComparison(r,{...after,miners:after.miners.map(m=>({...m,incentive:0}))}),/Empty/)
})
test('SN51 SDK emission evidence is held out of the model and matches the sub-unit observations',()=>{
  let count=0
  for(const observation of load('lium-emissions').observations){
    const metrics=pairedMetrics(load('finney-51-'+observation.block))
    const set=observation.zeroIncentiveWithVotes.filter(([,n])=>n>0).map(([uid])=>uid)
    assert.deepEqual(metrics.belowUids,set)
    count+=observation.zeroIncentiveWithVotes.length
  }
  assert.equal(count,97)
})
