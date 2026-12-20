// Regenerate the browser examples with the same Python adapters used in CLI.
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { replay, analyzeOrders } from '../src/check.mjs'
import { pairedMetrics, storedComparison } from '../src/settled.mjs'

const root=fileURLToPath(new URL('../', import.meta.url))
const fixture=name=>new URL('../fixtures/'+name+'.json',import.meta.url)
const load=name=>JSON.parse(readFileSync(fixture(name),'utf8'))
const py=process.platform==='win32'?'python':'python3'
function adapter(tool,...args) {
  const result=spawnSync(py,['-B','tools/'+tool+'.py',...args],{cwd:root,encoding:'utf8',timeout:30000,windowsHide:true})
  if(result.error) throw result.error
  assert.equal(result.status,0,tool+' · '+result.stderr)
  return JSON.parse(result.stdout)
}
const params=process.argv.slice(2)
assert.ok(params.every(a=>['--write','--json'].includes(a)),'Use --write or --json')
const data=Object.fromEntries(['history','vanta','lium','chutes'].map(k=>[k,adapter(k)]))
const control=adapter('vanta','--control','--audit')
const stress=adapter('vanta','--audit')
assert.deepEqual(stress.patch,data.vanta)
assert.equal(control.conversion.positiveAfter,83)
assert.equal(stress.conversion.positiveAfter,2)
assert.equal(stress.conversion.roundedToZero,81)
data.control=control.patch
const before=load('history-51-9748856')
const after=load('finney-51-9749216')
const baseline=p=>p===data.history?before:load('finney-'+p.netuid+'-'+p.block)
const checks={}
for(const [name,p] of Object.entries(data)){
  const s=baseline(p)
  const r=replay(s,p)
  const last=r.points.at(-1)
  checks[name]={block:s.block,subnet:s.netuid,rows:p.rows.length,gate:r.status,finalMoved:last.moved,
    largestLoss:last.drop,lossUid:last.worstUid}
}
const orders=analyzeOrders(before,data.history)
const stored=storedComparison(replay(before,data.history),after)
assert.equal(stored.moved.toFixed(6),'7.150769')
assert.equal(stored.residual.toFixed(6),'0.001723')
assert.equal(orders.total,720)
assert.equal(orders.passing,0)
assert.deepEqual(orders.firstFailures,[0,120,120,120,120,120,120])
assert.equal(data.history.rows.length,6)
assert.ok(data.history.rows.every(v=>JSON.stringify(v.weights)===JSON.stringify(after.validators.find(u=>v.uid===u.uid).weights)))
assert.equal(pairedMetrics(after).carry.toFixed(6),'7.150852')
assert.equal(replay(before,adapter('history','--only','3')).status,'BLOCK')
assert.equal(replay(before,adapter('history','--without','3')).status,'PASS')
assert.equal(checks.history.finalMoved.toFixed(6),'7.142546')
assert.equal(checks.history.lossUid,199)
assert.equal(checks.vanta.gate,'BLOCK')
assert.equal(checks.lium.gate,'PASS')
assert.equal(checks.chutes.gate,'PASS')
assert.equal(checks.chutes.finalMoved.toFixed(6),'0.000206')
assert.equal(checks.lium.finalMoved.toFixed(6),'0.000839')

let below=0,positive=0
for(const {block,zeroIncentiveWithVotes} of load('lium-emissions').observations){
  const {belowUids}=pairedMetrics(load('finney-51-'+block))
  const amount=new Map(zeroIncentiveWithVotes)
  below+=belowUids.length
  positive+=belowUids.filter(uid=>amount.get(uid)>0).length
}
assert.deepEqual([below,positive],[94,94])
const dest=fixture('field')
if(params.includes('--write')) writeFileSync(dest,JSON.stringify(data)+'\n')
else assert.deepEqual(load('field'),data,'Embedded cases stale. Check inputs before using --write.')
if(params.includes('--json'))console.log(JSON.stringify({checks,orders,stored,below,positive},null,2))
else{
  console.table(checks)
  console.log('SN51 · '+positive+'/'+below+' sub-unit incentive records have positive emission')
  console.log('Six observed row changes · '+orders.passing+'/'+orders.total+' modeled orders pass')
  console.log('After u16 conversion · '+stored.moved.toFixed(6)+'% moved · '+stored.residual.toFixed(6)+'% TV to observed result')
}
