import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {parseDocument,verify,markdown,LIMIT} from '../src/verify.mjs'
import {bindObservation} from '../src/bind.mjs'
import {readFixture,contract,incidentCases} from '../tools/gate-cases.mjs'
const cwd=fileURLToPath(new URL('../',import.meta.url))
const read=n=>readFixture('gate/'+n)
const packet=()=>read('split')
const valid=()=>read('leadpoet-fixed')
const obs=()=>readFixture('observations/sn51-m0')
for(const c of incidentCases())test(c.name+' · all reviewed versions reproduce under a fixed lock',()=>{
  for(const v of c.versions){
    const p=read(c.id+'-'+v.id)
    assert.deepEqual(v.packet,p)
    const rep=verify(p,read(c.id+'-lock'))
    assert.equal(rep.code,v.id==='fixed'?'MATCH':v.id==='partial'?'LENGTH':c.id==='leadpoet'?'MISMATCH':'FLOOR')
    assert.equal(rep.status,v.id==='fixed'?'PASS':'BLOCK')
  }
})
test('check all declared outputs, even an optional divergent one',()=>{
  const p=packet()
  p.policy.require=['sdk']
  const r=verify(p)
  assert.equal(r.first,'gateway')
  assert.deepEqual(r.stages.map(x=>x.status),['BLOCK','PASS'])
  assert.deepEqual(r.stages[0].diffs.map(x=>x.uid),[0,5,19,42,89])
  assert.ok(Math.abs(r.stages[0].rowTvPercent-71.43)<0.01)
  assert.match(markdown(r),/UID 5 · 65535 → 32768/)
})
test('complete pairs can be reordered but swapped weights are evidence of change',()=>{
  const p=valid(),r=p.observed.gateway
  r.uids.reverse();r.weights.reverse()
  assert.equal(verify(p).status,'PASS')
  r.weights.reverse()
  assert.equal(verify(p).status,'BLOCK')
})
test('no zipping unequal arrays, no duplicate IDs hidden in a map',()=>{
  const p=valid(),r=p.observed.gateway
  r.uids.push(5)
  assert.equal(verify(p).code,'LENGTH')
  r.weights.push(0)
  assert.equal(verify(p).code,'DUPLICATE')
  p.expected=r
  assert.throws(()=>verify(p),/AMBIGUOUS_REFERENCE/)
})
test('explicit zeros differ from absent targets',()=>{
  const p=valid()
  p.observed.gateway.uids.push(123)
  p.observed.gateway.weights.push(0)
  const result=verify(p)
  assert.equal(result.status,'BLOCK')
  assert.equal(result.stages[0].diffs[0].code,'EXTRA_UID')
  assert.equal(result.stages[0].rowTvPercent,0)
})
test('protected UID missing even if the reference is absent',()=>{
  const p=valid()
  delete p.expected
  assert.equal(verify(p).status,'UNKNOWN')
  p.policy.protect=[19]
  assert.equal(verify(p).code,'FLOOR')
  assert.equal(verify(p).status,'BLOCK')
})
test('a missing stage cannot mask a known violation or become a PASS',()=>{
  const p=packet()
  delete p.observed.sdk
  assert.equal(verify(p).status,'BLOCK')
  p.observed.gateway=p.expected
  assert.equal(verify(p).status,'UNKNOWN')
  assert.equal(verify(p).exitCode,3)
  p.observed.sdk={uids:[],weights:[]}
  assert.equal(verify(p).status,'BLOCK')
})
test('trusted lock pins environment, policy and independent expected output',()=>{
  const p=valid(),l=contract(structuredClone(p))
  l.policy.require.push('sdk')
  assert.equal(verify(p,l).status,'UNKNOWN')
  l.policy.protect.push(19)
  assert.equal(verify(p,l).status,'BLOCK')
  l.context.mechid=1
  assert.throws(()=>verify(p,l),/LOCK_CONTEXT/)
  l.context.mechid=0
  p.expected.weights[0]=1
  assert.throws(()=>verify(p,l),/LOCK_EXPECTED/)
})
test('malformed data is never a pass',()=>{
  for(const n of [-1,1.25,65536,NaN,Infinity,{},null,false,'2']){
    const p=valid();p.expected.uids[0]=n
    assert.throws(()=>verify(p),/U16_RANGE/)
  }
  for(const require of [[],['gateway','gateway'],['gatewy'],null])assert.throws(()=>verify({...valid(),policy:{require}}))
  assert.throws(()=>verify({...valid(),observed:{gateway:{uids:[2],weight:[1]}}}))
  assert.throws(()=>verify({...valid(),unknown:1}))
  assert.throws(()=>verify({...valid(),context:{...valid().context,validatorIdentity:'f'.repeat(64)}}))
})
test('guards raw documents including escaped duplicate keys',()=>{
  assert.deepEqual(parseDocument('\ufeff'+JSON.stringify(valid())),valid())
  assert.throws(()=>parseDocument('{"x":1,"\\u0078":2}'),/DUPLICATE_KEY/)
  assert.throws(()=>parseDocument('{"x":42.0000000000000003}'),/NON_INTEGER/)
  assert.throws(()=>parseDocument(' '.repeat(LIMIT+1)),/SIZE/)
  assert.throws(()=>parseDocument('['.repeat(25)),/DEPTH/)
})
test('two independent SN51 public reads match despite different order',()=>{
  const p=read('sn51-baseline'),raw=obs()
  assert.equal(verify(p).status,'UNKNOWN')
  const r=verify(bindObservation(p,raw))
  assert.equal(r.expectedCount,91)
  assert.equal(r.status,'PASS')
  raw.row.weights[0]--
  assert.equal(verify(bindObservation(p,raw)).status,'BLOCK')
})
test('SN93 shows new pending data without changing its public row',()=>{
  const [a,b,c]=['m0','m1-before','m1'].map(k=>readFixture('observations/sn93-'+k))
  assert.equal(a.hash,c.hash)
  assert.equal(a.validatorIdentity,c.validatorIdentity)
  assert.equal(b.validatorIdentity,c.validatorIdentity)
  assert.deepEqual(b.row,c.row)
  assert.equal(c.pendingCommitBlocks.length,b.pendingCommitBlocks.length+1)
  assert.equal(c.pendingCommitBlocks.at(-1),c.lastUpdate)
  assert.ok(a.ageBlocks>a.activityCutoff&&c.ageBlocks<c.activityCutoff)
})
test('CLI exit codes, JSON parity and pinned observation',()=>{
  for(const [file,status] of [['leadpoet-before',1],['leadpoet-fixed',0],['incomplete',3],['not-found',2]]){
    const r=spawnSync(process.execPath,['gate.mjs','fixtures/gate/'+file+'.json','--format','json'],{cwd,encoding:'utf8'})
    assert.equal(r.status,status,r.stderr)
    const v=JSON.parse(r.stdout)
    if(status!==2)assert.deepEqual(v,verify(read(file)))
  }
  const r=spawnSync(process.execPath,['gate.mjs','fixtures/gate/sn51-baseline.json','--observation','fixtures/observations/sn51-m0.json'],{cwd,encoding:'utf8'})
  assert.equal(r.status,0,r.stderr)
  assert.match(r.stdout,/91 \/ 91/)
})
test('reports changed ownership without guessing among equal values',()=>{
  const p=packet(),r=verify(p)
  assert.deepEqual(r.stages[0].assignment.moves[0],{value:65535,expectedUid:5,observedUid:0})
  assert.match(markdown(r),/expected UID 5 · observed UID 0/)
  p.expected.weights=[8,8,3]
  p.observed.gateway.weights=[8,8,3]
  const diagnosis=verify(p).stages[0].assignment
  assert.equal(diagnosis.sameValues,true)
  assert.equal(diagnosis.ambiguous,true)
  assert.equal(diagnosis.moves.length,1)
  assert.deepEqual(diagnosis.moves[0],{value:3,expectedUid:89,observedUid:19})
})
test('an independent lock may never omit the reference',()=>{
  const p=valid()
  assert.throws(()=>verify(p,{context:p.context,policy:p.policy}),/LOCK_EXPECTED/)
})
