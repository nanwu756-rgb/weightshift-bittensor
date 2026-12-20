import {readFileSync,readdirSync} from 'node:fs'
import {validateSnapshot} from '../src/check.mjs'
import {pairedMetrics} from '../src/settled.mjs'
import assert from 'node:assert/strict'

const folder=new URL('../fixtures/',import.meta.url)
const files=process.argv.slice(2).filter(v=>v!=='--json')
if(!files.length)files.push(...readdirSync(folder).filter(f=>/^finney-\d+-\d+\.json$/.test(f)).sort().map(f=>new URL(f,folder)))
assert.ok(files.length,'No settlement captures')
const rows=files.map(file=>{
  const s=validateSnapshot(JSON.parse(readFileSync(file,'utf8')))
  const m=s.metadata, c=m.chain, parity=c.sdkParity
  assert.equal(m.kind,'settlement')
  assert.equal(c.network,'finney')
  assert.equal(c.genesis,'0x2f0555cc76fc2840a25a6ea3b9637146806f1f44b090c175ffde2a7e5ab36c03')
  assert.equal(m.inputBlock,s.block-1)
  assert.equal(m.settlementBlock,s.block)
  assert.equal(c.lastYumaStep,s.block)
  assert.ok(c.finalizedAtRead>s.block)
  assert.match(c.hash,/^0x[0-9a-f]{64}$/)
  assert.match(c.parent,/^0x[0-9a-f]{64}$/)
  assert.equal(parity.mismatches,0)
  assert.equal(parity.voters,s.validators.filter(v=>v.weights.length).length)
  assert.equal(parity.comparisons,parity.voters+parity.constrained)
  assert.ok(s.miners.every(m=>Math.abs(m.incentive*65535-Math.round(m.incentive*65535))<1e-7),'Expected u16 observations')
  const {tv,carry,errors,nonzero,total,matched,positiveMatched,belowUids,belowPercent}=pairedMetrics(s)
  const worst=errors[0]
  return {netuid:s.netuid,block:s.block,voters:s.validators.length,positive:nonzero,positiveMatched,matched,targets:errors.length,reportedSum:total,
    below:belowUids.length,belowPercent,belowUids,
    tvPercent:tv,carryPercent:carry,maxErrorPp:Math.abs(worst.error),largestUid:worst.uid,checks:parity.comparisons}
})
if(process.argv.includes('--json'))console.log(JSON.stringify(rows,null,2))
else console.table(rows.map(({belowUids,positiveMatched,reportedSum,...x})=>({...x,belowPercent:x.belowPercent.toFixed(6),tvPercent:x.tvPercent.toFixed(6),carryPercent:x.carryPercent?.toFixed(6)??'n/a',maxErrorPp:x.maxErrorPp.toFixed(6)})))
