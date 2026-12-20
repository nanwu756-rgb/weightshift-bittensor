import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { benchmark, buildProbes, example, normalizeRow } from '../tools/regression.mjs'
import { parseDocument, verify } from '../src/verify.mjs'

test('normalization rounds exact half units to even, preserving UID pairing', () => {
  const row = normalizeRow([[1,65535],[8,0.5],[9,1.5],[11,2.5],[6,3.5]])
  assert.deepEqual(row, {uids:[1,9,11,6], weights:[65535,2,2,4]})
  assert.throws(() => normalizeRow([[0,NaN]]))
})

test('mutation changes target identity while lengths and value totals can agree', () => {
  const input = {weights:[[7,1],[8,0.5],[9,0.25]]}
  const {shifted, swap, reordered} = buildProbes(input)
  assert.deepEqual(shifted[0].uids,[7,9])
  assert.deepEqual(shifted[1].uids,[7,8])
  assert.deepEqual(shifted[0].weights,shifted[1].weights)
  assert.deepEqual(swap[0].uids,swap[1].uids)
  assert.deepEqual(swap[1].weights,[16384,32768,65535])
  assert.deepEqual(reordered[1],{uids:[9,7],weights:[16384,65535]})
  assert.deepEqual(input.weights,[[7,1],[8,0.5],[9,0.25]])
})

test('replay gates and exact pairing checks have different scopes', () => {
  const result = benchmark()
  const fixture = new URL('../fixtures/provenance/regression.json',import.meta.url)
  assert.deepEqual(result,JSON.parse(readFileSync(fixture,'utf8')))
  assert.deepEqual(Object.values(result.subnets).map(sn=>sn.control.n), [48,33,53])
  for (const [name,counts] of Object.entries(result.total)) {
    assert.equal(counts.n,134)
    for (const field of ['n','pass','block','unknown']) {
      assert.equal(Object.values(result.subnets).reduce((s,x)=>s+x[name][field],0),counts[field])
    }
    assert.equal(counts.pass+counts.block+counts.unknown,counts.n)
  }
  for (const name of ['control','reordered','filtered']) assert.equal(result.total[name].pass,134)
  for (const name of ['shifted','swap','length']) assert.equal(result.total[name].block,134)
  assert.equal(result.total.missing.unknown,134)
  assert.equal(result.total.shifted.legacyPass,119)
  assert.equal(result.total.swap.legacyPass,106)
  assert.equal(result.total.filtered.legacyPass,133)
  assert.equal(result.total.length.legacyPass,null)
  assert.equal(result.total.missing.legacyPass,null)
})

test('gateway fault is isolated while the synthetic SDK side remains intact', () => {
  for (const [name,code] of Object.entries({shifted:'MISMATCH',swap:'MISMATCH',length:'LENGTH',missing:'MISSING_STAGE'})) {
    const result = verify(example(name))
    assert.equal(result.context.network,'replay')
    assert.equal(result.first,'gateway')
    assert.equal(result.code,code)
    assert.equal(result.stages.find(s=>s.key==='sdk').status,'PASS')
  }
  const normal = example('control')
  normal.observed.gateway.weights[0] = 0
  assert.equal(verify(normal).status,'BLOCK')
  assert.throws(()=>example('unknown'))
})

test('example command emits an importable v2 packet with no banner', () => {
  const run = spawnSync(process.execPath,['tools/regression.mjs','--example','swap'],{
    cwd:new URL('../',import.meta.url), encoding:'utf8',timeout:10000
  })
  assert.equal(run.status,0,run.stderr)
  const packet = parseDocument(run.stdout)
  assert.deepEqual(packet,example('swap'))
  assert.equal(verify(packet).stages[0].diffs.length,2)
})
