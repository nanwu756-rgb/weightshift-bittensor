// Read-only independent entry point for reviewers. Uses packaged results only.
import assert from 'node:assert/strict'
import {performance} from 'node:perf_hooks'
import {readFileSync} from 'node:fs'
import {verify,parseDocument} from '../src/verify.mjs'
import {bindObservation} from '../src/bind.mjs'
import {generate,readFixture,chainPacket} from './gate-cases.mjs'
import {benchmark} from './regression.mjs'
function strictProof(raw){
  const baseline=readFixture('gate/finney-baseline')
  const p=bindObservation(baseline,raw)
  const result=verify(p,readFixture('gate/sn93-update-lock'))
  assert.equal(result.stages[0].status,'PASS')
  assert.equal(result.update.source,'observation')
  assert.equal(result.code,'PENDING_COMMITS')
  assert.equal(result.status,'UNKNOWN')
  assert.equal(result.exitCode,3)
  assert.equal(result.update.pendingCommitBlocks.length,4)
  return result
}

function liveSummary(latest,sn93){
  // Validate the new row's context only. There is no independently approved row at this height.
  assert.deepEqual([latest.netuid,latest.mechid,latest.validatorUid],[51,0,3])
  bindObservation(chainPacket(latest),latest)
  const pending=strictProof(sn93)
  console.log(`## Finney · observations from this run

| Scope | Block | Visible targets | LastUpdate | Pending |
|---|---:|---:|---:|---:|
| SN51 · M0 · UID 3 | ${latest.block} | ${latest.row.uids.length} | ${latest.lastUpdate} | ${latest.pendingCommitBlocks.length} |
| SN93 · M1 · UID 60 | ${sn93.block} | ${sn93.row.uids.length} | ${sn93.lastUpdate} | ${pending.update.pendingCommitBlocks.length} |

The new SN51 sample is observational. Its hash is ${latest.hash}.

SN93 row **PASS**, required update **${pending.status}** (${pending.code}). No settlement is inferred. This rule would hold a release despite the row match.`)
}
if(process.argv.length>2){
  assert.equal(process.argv[2],'--live-summary')
  assert.equal(process.argv.length,5)
  liveSummary(...process.argv.slice(3).map(file=>parseDocument(readFileSync(file,'utf8'))))
}else{
  reviewOffline()
}

function reviewOffline(){
  const start=performance.now()
  console.log('Weightshift 2.0 · Offline evidence review')
  console.log('Historical code · controlled inputs')
  generate()
  const first=verify(readFixture('gate/leadpoet-before'), readFixture('gate/leadpoet-lock'))
  assert.equal(first.stages[0].assignment.moves.length,3)
  console.table(first.stages[0].assignment.moves)
  console.log('Previously captured SDK call · local chain settings')
  for(const file of ['bad','fixed']){
    const result=verify(readFixture('capture/'+file))
    assert.deepEqual(result.stages.map(x=>x.status),[file==='bad'?'BLOCK':'PASS','PASS'])
    console.log(file,...result.stages.map(x=>x.key+'='+x.status))
  }
  assert.equal(verify(readFixture('gate/incomplete')).status,'UNKNOWN')
  console.log('Missing required output -> UNKNOWN')
  console.log('Blockmachine readback control · synthetic swap, identical candidate')
  const duplicateReference=readFixture('gate/shared-error')
  const candidate=readFixture('gate/review-candidate')
  assert.deepEqual(duplicateReference.observed,candidate.observed)
  const reference=readFixture('gate/review-lock')
  const compared=[verify(duplicateReference),verify(candidate,reference),verify(readFixture('gate/review-fixed'),reference)]
  assert.deepEqual(compared.map(r=>r.status),['PASS','BLOCK','PASS'])
  assert.deepEqual(compared[1].stages[0].diffs.map(d=>d.uid),[1,7])
  console.log('Same mistake on both sides → PASS. Reviewed reference → BLOCK. Repaired → PASS.')
  console.table(compared[1].stages[0].diffs)
  const control=readFixture('gate/sn51-baseline'),raw=readFixture('observations/sn51-m0')
  const result=verify(bindObservation(control,raw))
  assert.equal(result.status,'PASS')
  console.log('SN51 two stored reads ·',result.expectedCount,'pairs match')
  const early=readFixture('observations/sn93-m1-before'),later=readFixture('observations/sn93-m1')
  assert.equal(early.validatorIdentity,later.validatorIdentity)
  assert.deepEqual(early.row,later.row)
  assert.equal(early.pendingCommitBlocks.length+1,later.pendingCommitBlocks.length)
  strictProof(later)
  console.log('SN93 mechanism 1 · new pending commitment, same public row · settlement UNKNOWN')
  const b=benchmark()
  assert.deepEqual(b,readFixture('provenance/regression'))
  console.table(b.total)
  console.log('Verified controlled outcomes in '+Math.round(performance.now()-start)+' ms. This command made no network calls.')
  console.log('To verify upstream code and mainnet records separately, follow docs/ci.md.')
}
