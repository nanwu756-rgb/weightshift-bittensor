import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {plan,policy,replay,scenario,unpack} from '../src/check.mjs'
const {snapshot:s,candidate:c,limits}=unpack(JSON.parse(readFileSync(new URL('../fixtures/mixed.case.json',import.meta.url))))
test('mixed case has a passing witness despite three failing presets',()=>{
  for(const order of ['largest','smallest','uid']){
    const blocked=replay(s,c,{order})
    assert.equal(blocked.status,'BLOCK')
    assert.deepEqual(blocked.points.at(-1).violations,[])
  }
  const answer=plan(s,c,limits)
  assert.equal(answer.status,'found')
  assert.deepEqual(answer.order,[252,59,46,1,61])
  const witness=replay(s,c,{...limits,order:answer.order})
  assert.equal(witness.status,'PASS')
  assert.equal(witness.peak,answer.peak)
  assert.deepEqual(witness.step(5).changes,replay(s,c,limits).step(5).changes)
})
test('partial or duplicate custom orders cannot bypass gate checks',()=>{
  assert.throws(()=>replay({...s,metadata:{mechid:1}},c,limits))
  assert.throws(()=>replay(s,{...c,metadata:{mechid:1}},limits))
  for(const order of [[252], [252,1,59,46,1], [1,59,61,252,1234],['1'],[]]){
    assert.throws(()=>replay(s,c,{order}))
    assert.throws(()=>unpack({kind:'weightshift-case',version:1,snapshot:s,candidate:c,limits:{order}}))
  }
  assert.throws(()=>policy({order:[NaN]}))
})
test('a capped search never claims impossibility or success',()=>{
  assert.equal(plan(s,c,limits,3).status,'budget')
  assert.equal(plan(s,scenario(s,'empty')).status,'terminal')
  const zero={...s,validators:s.validators.map(v=>({...v,weights:[]}))}
  assert.equal(plan(zero,c).status,'baseline')
})
test('an explicit search cap accounts for both endpoints and a one-row route',()=>{
  const single={...c,rows:c.rows.slice(0,1)}
  assert.deepEqual(plan(s,single,limits,0),{status:'budget',checked:0})
  assert.deepEqual(plan(s,single,limits,1),{status:'budget',checked:1})
  const found=plan(s,single,limits,2)
  assert.equal(found.status,'found')
  assert.equal(found.checked,2)
  for(const cap of [-1,0.5,Infinity,NaN]) assert.throws(()=>plan(s,c,limits,cap))
})
test('the default work budget can verify a full passing route on a dense matrix',()=>{
  const miners=Array.from({length:500},(_,i)=>({uid:100+i}))
  const weights=miners.map(m=>[m.uid,1])
  const dense={version:1,block:22,netuid:7,kappa:.5,miners,
    validators:Array.from({length:64},(_,uid)=>({uid,stake:1,weights}))}
  const found=plan(dense,scenario(dense,'control'))
  assert.equal(found.status,'found')
  assert.equal(found.peak,0)
  assert.equal(found.checked,65)
})
test('a two-row swap can have no passing sequence even when the final state passes',()=>{
  const s0={version:1,netuid:1,block:1,kappa:.5,miners:[{uid:5},{uid:6}],validators:[
    {uid:1,stake:1,weights:[[5,9],[6,1]]},
    {uid:2,stake:1,weights:[[5,1],[6,9]]}]}
  const p=scenario(s0,'shift')
  assert.equal(plan(s0,p).status,'impossible')
  assert.equal(plan(s0,p,{drop:41,moved:41}).status,'found')
})
