/* Fixed v1 protocol. Synthetic data only. No dependency on the gate for the answer key. */
export const trialVersion='weightshift-pilot-1'
export const capMs=90000
const checkTrial=(condition,message)=>{ if(!condition)throw Error(message) }
export function trialSchedule(code) {
  checkTrial(typeof code==='string'&&/^[ABCD]-[0-9]{6}$/.test(code),'Use the assigned code, e.g. A-123456.')
  const g='ABCD'.indexOf(code[0])
  // Each pair has different UIDs and numbers. Vary order and arm independently.
  const order=[0,1,2,3,1,3,0,2]
  const initial=[false,true,true,false]
  return order.map((pair,i)=>{
    const second=i>=4
    const side=Number(second)^(g>>1)^[0,1,0,1][pair]
    const assisted=Boolean(Number(initial[pair])^Number(second)^(g&1))
    return {id:2*pair+side,assisted}
  })
}
export function trialCase(id){
  checkTrial(Number.isInteger(id)&&id>=0&&id<=8,'Unknown case')
  // The unscored warm-up has a different width. All eight scored rows have 24 pairs.
  const n=id===8?6:24, pair=Math.floor(id/2)
  const uids=Array.from({length:n},(_,i)=>i*9+1+(id*3+i*7)%8)
  const weights=uids.map((_,i)=>i===0?65535:((i*1937+id*1301)%31000)+172)
  const at=pair===1?13+(id%2):Math.min(n-2,6+id%2)
  weights[pair===1?at:Math.min(n-1,14)]=1
  const expected={uids,weights}
  const gateCopy=()=>({uids:uids.slice(),weights:weights.slice()})
  const observed={gateway:gateCopy(),sdk:gateCopy()}
  const target=id%2?'sdk':'gateway'
  const rowToChange=observed[target]
  const answer={stage:target,uid:null,code:'MATCH'}
  if(pair===0||pair===4){
    const other=n-1
    ;[rowToChange.weights[at],rowToChange.weights[other]]=[rowToChange.weights[other],rowToChange.weights[at]]
    Object.assign(answer,{code:'MISMATCH',uid:uids[at]})
  }else if(pair===1){
    rowToChange.uids.splice(at,1)
    rowToChange.weights.splice(at,1)
    Object.assign(answer,{code:'FLOOR',uid:uids[at]})
  }else if(pair===2){
    rowToChange.uids.reverse()
    rowToChange.weights.reverse()
    answer.stage='none'
  }else{
    delete observed[target]
    answer.code='MISSING_STAGE'
  }
  const packet={version:2,context:{network:'local',netuid:71,mechid:0},
    policy:{require:['gateway','sdk'],protect:[uids[weights.indexOf(1)]]},expected,observed}
  return {packet,answer}
}
export function trialClock(mono,wall){
  // Keep elapsed time when the device sleeps. Flag large clock divergence for exclusion.
  const ms=Math.max(1,Math.round(Math.max(mono,wall)))
  return {elapsed:Math.min(ms,capMs),timeout:ms>=capMs,clock:Math.abs(wall-mono)>1500}
}
function exactFields(o,names){
  const fields=names.split(' ')
  checkTrial(o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===fields.length&&fields.every(k=>Object.hasOwn(o,k)),'Invalid fields')
}
// A valid choice of the wrong stage is still an answer. Never use the answer key to filter mistakes.
export function validTrialAnswer({stage,code,uid}){
  if(!['none','gateway','sdk'].includes(stage))return false
  if(['FLOOR','MISMATCH'].includes(code))return Number.isInteger(uid)&&uid>=0&&uid<=65535
  return ['MATCH','MISSING_STAGE'].includes(code)&&uid===null
}
export function reviewTrial(session){
  exactFields(session,'version code practice setupSeconds rows')
  checkTrial(session.version===trialVersion&&typeof session.practice==='boolean','Wrong protocol')
  const schedule=trialSchedule(session.code)
  checkTrial(Number.isInteger(session.setupSeconds)&&session.setupSeconds>=0&&session.setupSeconds<=86400,'Invalid setup')
  checkTrial(Array.isArray(session.rows)&&session.rows.length<=8,'Invalid length')
  return session.rows.map((r,i)=>{
    exactFields(r,'id assisted response elapsed interrupted clock hidden checked reason')
    const {id,assisted}=schedule[i]
    checkTrial(r.id===id&&r.assisted===assisted,'Case order or arm mismatch')
    checkTrial([r.interrupted,r.clock,r.hidden,r.checked].every(x=>typeof x==='boolean'),'Invalid flag')
    checkTrial(Number.isInteger(r.elapsed)&&r.elapsed>=1&&r.elapsed<=capMs,'Bad timer')
    checkTrial(['answer','skip','timeout'].includes(r.reason)&&(r.reason==='timeout')===(r.elapsed===capMs),'Bad stop')
    const ans=trialCase(id).answer
    const a=r.response
    let correct=false
    if(r.reason==='answer'){
      exactFields(a,'stage code uid')
      checkTrial(validTrialAnswer(a),'Invalid answer')
      correct=ans.code===a.code&&ans.stage===a.stage&&ans.uid===a.uid
    }else checkTrial(a===null,'Unexpected response')
    return {...r,correct,clean:ans.code==='MATCH',pair:Math.floor(id/2)}
  })
}
export function trialMedian(a){
  if(!a.length)return null
  const sorted=[...a].sort((x,y)=>x-y)
  return (sorted[Math.floor((a.length-1)/2)]+sorted[Math.floor(a.length/2)])/2
}
export function trialComparison(primary,capped){
  if(primary===null||capped===null){
    const missing=primary===null&&capped===null?'Neither analysis has enough eligible data.':
      primary===null?'The primary analysis lacks enough eligible data.':'The sensitivity analysis lacks four stable pairs per session.'
    return {comparison:'insufficient',interpretation:missing+' No time-saving conclusion is available.'}
  }
  if(Math.sign(primary)!==Math.sign(capped))return {comparison:'divergent',
    interpretation:'The two medians disagree in direction. Withhold any time-saving claim.'}
  return {comparison:'descriptive',
    interpretation:'These medians describe this sample only. They cannot establish a general time saving.'}
}
export function summarizeTrial(session){
  const rows=reviewTrial(session)
  const stats=assisted=>{
    const arm=rows.filter(r=>r.assisted===assisted)
    return {n:arm.length,correct:arm.filter(r=>r.correct).length,
      clean:arm.filter(r=>r.clean).length, falseBlocks:arm.filter(r=>r.clean&&['FLOOR','MISMATCH'].includes(r.response?.code)).length,
      wrong:arm.filter(r=>!r.correct&&r.reason==='answer').length,
      skip:arm.filter(r=>r.reason==='skip').length,timeout:arm.filter(r=>r.reason==='timeout').length,
      noUsualCheck:arm.filter(r=>!r.checked).length,hidden:arm.filter(r=>r.hidden).length,
      interrupted:arm.filter(r=>r.interrupted||r.clock).length}
  }
  const pairs=[0,1,2,3].map(pair=>{
    const match=rows.filter(r=>r.pair===pair)
    const a=match.find(r=>!r.assisted),b=match.find(r=>r.assisted)
    const complete=!!(a&&b)
    const stable=complete&&match.every(r=>!r.clock&&!r.interrupted)
    const both=stable&&match.every(r=>r.correct&&r.checked)
    const penalty=r=>r.correct&&r.checked?r.elapsed:capMs
    return {pair,complete,stable,baselineMs:a?.elapsed??null,assistedMs:b?.elapsed??null,
      savedMs:both?a.elapsed-b.elapsed:null,
      cappedDeltaMs:stable?penalty(a)-penalty(b):null}
  })
  const median=k=>trialMedian(pairs.flatMap(x=>x[k]===null?[]:[x[k]]))
  const complete=rows.length===8, validPairs=pairs.filter(x=>x.savedMs!==null).length
  const stablePairs=pairs.filter(x=>x.stable).length
  const eligible=complete&&!session.practice
  return {complete,setupSeconds:session.setupSeconds,baseline:stats(false),assisted:stats(true),pairs,
    validPairs,stablePairs,medianSavedMs:eligible&&validPairs>=3?median('savedMs'):null,
    medianCappedDeltaMs:eligible&&stablePairs===4?median('cappedDeltaMs'):null}
}
