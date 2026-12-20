import test from 'node:test'
import assert from 'node:assert/strict'
import {trialCase,trialSchedule,reviewTrial,trialVersion,trialClock,summarizeTrial,trialComparison,capMs} from '../src/trial.mjs'
import {analyzeTrial} from '../tools/trial-results.mjs'
import {verify,parseDocument} from '../src/verify.mjs'

// QA only. All records are in memory and never used as observations.
function make(code='A-123456',assisted=12000){
  return {code,version:trialVersion,setupSeconds:60,practice:false,rows:trialSchedule(code).map(t=>({
    ...t,checked:true,elapsed:t.assisted?assisted:20000,reason:'answer',response:trialCase(t.id).answer,
    interrupted:false,clock:false,hidden:false
  }))}
}
const person={code:'A-123456',person:'P00001',consent:true,baselineVerified:true,maintainerVerified:true}

test('answer key is independent and agrees with current product on every output',()=>{
  for(let id=0;id<9;id++){
    const {packet,answer}=trialCase(id),result=verify(packet)
    assert.equal(answer.stage,result.first??'none')
    assert.equal(answer.code,result.code)
    assert.equal(answer.uid,result.stages.flatMap(s=>s.diffs).at(0)?.uid??null)
  }
})
test('forms balance each variant, order and arm within a pair',()=>{
  const schedules=[...'ABCD'].map(x=>trialSchedule(x+'-765432'))
  for(const seq of schedules){
    assert.equal(new Set(seq.map(t=>t.id)).size,8)
    for(const i of [0,1,2,3])assert.equal(seq.filter(t=>t.assisted&&t.id>>1===i).length,1)
    for(const a of [seq.slice(0,4),seq.slice(4)])assert.equal(a.filter(x=>x.assisted).length,2)
  }
  for(let id=0;id<8;id++){
    const positions=schedules.map(s=>s.findIndex(t=>t.id===id))
    assert.equal(new Set(positions.map((p,i)=>[p<4,schedules[i][p].assisted].join())).size,4)
  }
})
test('timer caps and clock disagreement are observable',()=>{
  assert.deepEqual(trialClock(7,8),{elapsed:8,timeout:false,clock:false})
  assert.deepEqual(trialClock(45,100000),{elapsed:capMs,timeout:true,clock:true})
  assert.equal(trialClock(capMs,capMs).timeout,true)
})
test('no participation cannot turn into zero seconds saved',()=>{
  const none=analyzeTrial([],[])
  assert.equal(none.medianSavedMs,null)
  assert.equal(none.medianCappedDeltaMs,null)
  assert.equal(none.comparison,'insufficient')
  assert.equal(analyzeTrial([person],[]).noReturn,1)
  assert.equal(analyzeTrial([],[make()]).eligible,0)
  for(const flag of ['consent','baselineVerified','maintainerVerified'])
    assert.equal(analyzeTrial([{...person,[flag]:false}],[make()]).verifiedReturns,0)
  assert.equal(analyzeTrial([person],[{...make(),practice:true}]).verifiedReturns,0)
})
test('practice files do not consume registrations, collide with each other or count as returns',()=>{
  const code='A-000000', roster=[{...person,code}]
  const practice={...make(code),practice:true}
  const excluded=analyzeTrial(roster,[practice,practice])
  assert.equal(excluded.files,2)
  assert.equal(excluded.returned,0)
  assert.equal(excluded.noReturn,1)
  assert.deepEqual(excluded.excluded,['practice','practice'])
  assert.equal(summarizeTrial(practice).medianSavedMs,null)
  assert.equal(summarizeTrial(practice).medianCappedDeltaMs,null)
  const mixed=analyzeTrial(roster,[practice,make(code),practice,make('B-012345')])
  assert.equal(mixed.files,4)
  assert.equal(mixed.returned,1)
  assert.equal(mixed.noReturn,0)
  assert.equal(mixed.eligible,1)
  assert.deepEqual(mixed.excluded,['practice','practice','not enrolled'])
  assert.throws(()=>analyzeTrial(roster,[practice,make(code),make(code)]),/Duplicate return/)
})
test('first answer, use of the check, clean controls, interruptions and attrition count',()=>{
  const s=make()
  const clean=s.rows.find(r=>r.id===4)
  clean.response={code:'MISMATCH',stage:'gateway',uid:8}
  s.rows.find(r=>r.id===0).interrupted=true
  s.rows.find(r=>r.id===6).checked=false
  const r=summarizeTrial(s)
  assert.equal(r.validPairs,1)
  assert.equal(r.baseline.falseBlocks+r.assisted.falseBlocks,1)
  assert.equal(r.pairs[0].cappedDeltaMs,null)
  assert.notEqual(r.pairs[2].cappedDeltaMs,null)
  assert.equal(analyzeTrial([person],[s]).eligible,0)
  s.rows.pop()
  assert.equal(analyzeTrial([person],[s]).completed,0)
})
test('skips and late submissions remain in counts and capped sensitivity',()=>{
  const s=make()
  Object.assign(s.rows[0],{reason:'timeout',elapsed:capMs,response:null})
  Object.assign(s.rows[1],{reason:'skip',response:null})
  const r=summarizeTrial(s)
  assert.equal(r.baseline.timeout,1)
  assert.equal(r.assisted.skip,1)
  assert.equal(r.pairs[0].savedMs,null)
  assert.equal(r.pairs[0].cappedDeltaMs,capMs-12000)
  assert.equal(r.validPairs,2)
  const summary=analyzeTrial([person],[s])
  assert.equal(summary.eligible,0)
  assert.equal(summary.sensitivityN,1)
})
test('reported times are paired within people and can be negative',()=>{
  const s=make(),t=make('C-654321',34000)
  const r=analyzeTrial([person,{...person,person:'P00002',code:t.code}],[s,t])
  assert.equal(r.eligible,2)
  assert.equal(r.medianSavedMs,-3000)
  assert.equal(r.medianCappedDeltaMs,-3000)
  assert.equal(analyzeTrial([person],[parseDocument(JSON.stringify(s))]).medianSavedMs,8000)
})
test('primary and capped medians each require their own qualifying session',()=>{
  const session=make()
  session.rows.pop()
  const incomplete=analyzeTrial([person],[session]).included[0]
  assert.equal(incomplete.validPairs,3)
  assert.equal(incomplete.medianSavedMs,null)
  assert.equal(incomplete.medianCappedDeltaMs,null)
  const unstable=make()
  unstable.rows[0].clock=true
  const primaryOnly=analyzeTrial([person],[unstable])
  assert.equal(primaryOnly.included[0].medianSavedMs,8000)
  assert.equal(primaryOnly.included[0].medianCappedDeltaMs,null)
  assert.equal(primaryOnly.sensitivityN,0)
  assert.equal(primaryOnly.comparison,'insufficient')
  const unchecked=make()
  unchecked.rows[0].checked=unchecked.rows[1].checked=false
  const cappedOnly=analyzeTrial([person],[unchecked])
  assert.equal(cappedOnly.included[0].medianSavedMs,null)
  assert.equal(cappedOnly.sensitivityN,1)
  assert.notEqual(cappedOnly.included[0].medianCappedDeltaMs,null)
  assert.equal(cappedOnly.comparison,'insufficient')
})
test('the capped sensitivity can reverse the primary result',()=>{
  const s=make()
  s.rows.find(r=>r.id===1).elapsed=50000
  Object.assign(s.rows.find(r=>r.id===6),{reason:'timeout',elapsed:capMs,response:null})
  const r=analyzeTrial([person],[s])
  assert.equal(r.medianSavedMs,8000)
  assert.equal(r.medianCappedDeltaMs,-11000)
  assert.equal(r.comparison,'divergent')
  assert.match(r.interpretation,/Withhold/)
  assert.equal(trialComparison(0,1).comparison,'divergent')
  assert.equal(trialComparison(-1,-2).comparison,'descriptive')
  assert.equal(trialComparison(0,0).comparison,'descriptive')
})
test('the private scorer rejects UID combinations unavailable in the form and keeps genuine mistakes',()=>{
  for(const [code,uid] of [['MISMATCH',null],['FLOOR',null],['MATCH',0],['MISSING_STAGE',17],
                           ['FLOOR',-1],['MISMATCH',65536],['FLOOR',1.5]]){
    const s=make()
    s.rows[0].response={code,stage:'gateway',uid}
    assert.throws(()=>analyzeTrial([person],[s]),/Invalid answer/)
  }
  for(const uid of [0,65535]){
    const s=make()
    s.rows[0].response={code:'FLOOR',stage:'sdk',uid}
    assert.equal(summarizeTrial(s).baseline.wrong,1)
  }
})
test('invalid, duplicate or self-scored reports do not become measurements',()=>{
  assert.throws(()=>analyzeTrial([person],[make(),make()]))
  assert.throws(()=>analyzeTrial([person,{...person,code:'B-112233'}],[]))
  for(const v of [{elapsed:0},{elapsed:90001},{id:8},{correct:true},{reason:'timeout'},{clock:1},{assisted:true}]){
    const s=make();Object.assign(s.rows[0],v);assert.throws(()=>reviewTrial(s))
  }
  assert.throws(()=>reviewTrial({...make(),email:'invalid'}))
})
