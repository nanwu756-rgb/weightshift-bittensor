import {readFileSync,statSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {reviewTrial,summarizeTrial,trialComparison,trialMedian,trialSchedule} from '../src/trial.mjs'
import {parseDocument} from '../src/verify.mjs'

// Roster is a private manual attestation kept outside the distributable.
// No direct identifiers, account names, URLs or raw packet data go into results.
export function analyzeTrial(roster,sessions){
  if(!Array.isArray(roster)||!Array.isArray(sessions))throw Error('Expected roster and return list')
  const registrations=new Map(),participants=new Set()
  for(const r of roster){
    if(!r||Object.keys(r).sort().join(' ')!=='baselineVerified code consent maintainerVerified person'||
      !/^P[0-9]{5}$/.test(r.person)||typeof r.person!=='string'||
      ![r.baselineVerified,r.maintainerVerified,r.consent].every(x=>typeof x==='boolean'))
      throw Error('Use a de-identified roster with explicit boolean verification fields')
    trialSchedule(r.code)
    if(registrations.has(r.code)||participants.has(r.person))throw Error('Duplicate code or reviewer')
    registrations.set(r.code,r)
    participants.add(r.person)
  }
  const seen=new Set(),included=[],excluded=[]
  for(const s of sessions){
    reviewTrial(s)
    // Blank-code practice files share a default code. They cannot consume a study registration.
    if(s.practice){excluded.push('practice');continue}
    if(seen.has(s.code))throw Error('Duplicate return')
    seen.add(s.code)
    const r=registrations.get(s.code)
    const omit=!r?'not enrolled':!r.consent?'no consent':
      !r.maintainerVerified?'role unverified':!r.baselineVerified?'usual check unverified':null
    if(omit){excluded.push(omit);continue}
    included.push({person:r.person,form:s.code[0],...summarizeTrial(s)})
  }
  const completed=included.filter(x=>x.complete)
  const usable=completed.filter(x=>x.medianSavedMs!==null)
  const sensitivity=completed.filter(x=>x.medianCappedDeltaMs!==null)
  const medianSavedMs=trialMedian(usable.map(r=>r.medianSavedMs))
  const medianCappedDeltaMs=trialMedian(sensitivity.map(r=>r.medianCappedDeltaMs))
  const noReturn=[...registrations.keys()].filter(k=>!seen.has(k)).length
  const {comparison,interpretation}=trialComparison(medianSavedMs,medianCappedDeltaMs)
  return {files:sessions.length,enrolled:roster.length,returned:roster.length-noReturn,noReturn,
    excluded,verifiedReturns:included.length,completed:completed.length,eligible:usable.length,
    coverage:usable.map(x=>x.form),included,
    medianSavedMs,sensitivityN:sensitivity.length,medianCappedDeltaMs,comparison,
    interpretation:interpretation+' No public-use permission is implied.'}
}
function loadTrialFile(p){
  if(!statSync(p).isFile()||statSync(p).size>131072)throw Error('Use small local JSON files')
  return parseDocument(readFileSync(p,'utf8'))
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const [roster,...returns]=process.argv.slice(2)
    if(roster==='--help')console.log('node tools/trial-results.mjs [local/roster.json local/return1.json ...]  See docs/pilot.md')
    else console.log(JSON.stringify(analyzeTrial(roster?loadTrialFile(roster):[],returns.map(loadTrialFile)),null,2))
  }catch(e){console.error('Review failed.',e.message);process.exitCode=2}
}
