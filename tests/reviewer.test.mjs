import assert from 'node:assert/strict'
import test from 'node:test'
import {mkdtempSync, readFileSync, rmdirSync, rmSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {verify} from '../src/verify.mjs'
import {readFixture} from '../tools/gate-cases.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
test('same candidate passes a correlated reference but fails the reviewed lock',()=>{
  const shared=readFixture('gate/shared-error')
  const candidate=readFixture('gate/review-candidate')
  const repaired=readFixture('gate/review-fixed')
  const lock=readFixture('gate/review-lock')
  assert.deepEqual(shared.observed,candidate.observed)
  assert.equal(verify(shared).status,'PASS')
  assert.throws(()=>verify(shared,lock),/LOCK_EXPECTED/)
  assert.equal(verify(candidate).status,'UNKNOWN')
  assert.equal(verify(candidate,lock).status,'BLOCK')
  assert.deepEqual(verify(candidate,lock).stages[0].diffs.map(d=>[d.uid,d.expected,d.observed]),[[1,37,1083],[7,1083,37]])
  assert.equal(verify(repaired,lock).status,'PASS')
})
function action(t,obs,reason,status,exit){
  const d=mkdtempSync(join(tmpdir(),'ws-study-'))
  const output=join(d,'out'),summary=join(d,'summary')
  t.after(()=>{for(const f of [output,summary])rmSync(f,{force:true});rmdirSync(d)})
  const task=spawnSync(process.execPath,['gate.mjs','--action'],{cwd:root,encoding:'utf8',timeout:12000,
    env:{...process.env,GITHUB_WORKSPACE:root,GITHUB_OUTPUT:output,GITHUB_STEP_SUMMARY:summary,
      WS_PACKET:'fixtures/gate/finney-baseline.json',WS_LOCK:'fixtures/gate/sn93-update-lock.json',
      WS_OBSERVATION:obs}})
  assert.equal(task.status,exit,task.stderr)
  assert.equal(readFileSync(output,'utf8'),`status=${status}\nexit-code=${exit}\nreason=${reason}\n`)
  return readFileSync(summary,'utf8')
}
test('composite action returns the specific reason for holding a matching public row',t=>{
  const md=action(t,'fixtures/observations/sn93-m1.json','PENDING_COMMITS','UNKNOWN',3)
  assert.match(md,/chain \| PASS \| MATCH/)
  assert.match(md,/4 pending commits/)
})
test('action keeps scope errors distinct from pending evidence',t=>{
  action(t,'fixtures/observations/sn93-m0.json','OBSERVATION_SCOPE','ERROR',2)
})
test('observation path has the same workspace boundary as the lock',t=>{
  action(t,join(root,'fixtures','observations','sn93-m1.json'),'PATH','ERROR',2)
})
test('network summary shows the sample and the held check separately',()=>{
  const args=['tools/judge.mjs','--live-summary','fixtures/observations/sn51-m0.json','fixtures/observations/sn93-m1.json']
  const r=spawnSync(process.execPath,args,{cwd:root,encoding:'utf8',timeout:12000})
  assert.equal(r.status,0,r.stderr)
  assert.match(r.stdout,/9756416 \| 91/)
  assert.match(r.stdout,/UNKNOWN.+PENDING_COMMITS/)
})
