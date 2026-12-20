// Twelve frozen mechanism-0 settlements. All errors are deliberately injected.
// Reproducibility details and interpretation limits are in docs/regression.md.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { replay, validateSnapshot } from '../src/check.mjs'
import { verify } from '../src/verify.mjs'

const fixtures = new URL('../fixtures/', import.meta.url)
const summary = new URL('provenance/regression.json', fixtures)
const scenarios = ['control', 'filtered', 'shifted', 'swap', 'reordered', 'length', 'missing']

// Same tie rule as Python round() for positive, finite scaled weights.
function roundEven(x) {
  const low = Math.floor(x)
  return x - low === 0.5 ? low + (low % 2) : Math.round(x)
}

export function normalizeRow(pairs) {
  assert(pairs.length && pairs.every(([,score]) => Number.isFinite(score) && score > 0))
  const top = Math.max(...pairs.map(([,score]) => score))
  const row = {uids:[], weights:[]}
  for (const [uid, score] of pairs) {
    const u16 = roundEven(score / top * 65535)
    if (u16) {
      row.uids.push(uid)
      row.weights.push(u16)
    }
  }
  return row
}

export function buildProbes(validator) {
  const scores = validator.weights
  assert(scores.length >= 2 && scores.every(([,w]) => w > 0))
  const control = normalizeRow(scores)
  const original = scores.map(([uid]) => uid)
  assert.deepEqual(control.uids, original)
  const at = Math.floor((scores.length - 1) / 2)
  const tiny = Math.max(...scores.map(([,w]) => w)) * 1e-6
  const filtered = normalizeRow(scores.map(([uid,w],i) => [uid, i === at ? tiny : w]))
  assert.deepEqual(filtered.uids, original.filter((_,i) => i !== at))
  const shifted = {uids:original.slice(0,-1), weights:filtered.weights}
  const swapped = control.weights.slice()
  const a = swapped.indexOf(Math.min(...swapped))
  const b = swapped.indexOf(Math.max(...swapped))
  assert.notEqual(a, b)
  ;[swapped[a], swapped[b]] = [swapped[b], swapped[a]]
  // Each pair is [required reference, observed gateway]. Both are synthetic.
  return {
    control:[control, control],
    filtered:[filtered, filtered],
    shifted:[filtered, shifted],
    swap:[control, {uids:original, weights:swapped}],
    reordered:[filtered, {uids:filtered.uids.toReversed(), weights:filtered.weights.toReversed()}],
    length:[filtered, {uids:original, weights:filtered.weights}],
    missing:[control, null],
  }
}

function packet(snapshot, validator, [expected, observed]) {
  return {
    version:2,
    context:{network:'replay', netuid:snapshot.netuid, mechid:0,
      validatorUid:validator.uid, block:snapshot.block},
    policy:{require:['gateway','sdk']},
    expected,
    observed:{sdk:expected, ...(observed ? {gateway:observed} : {})},
  }
}

// Transparent comparator for this dataset of sparse, unique, positive rows.
// A simple map, if provided the same trusted reference, sees these diffs too.
function baseline([expected, actual]) {
  if (actual === null) return 'UNKNOWN'
  if (actual.uids.length !== actual.weights.length) return 'BLOCK'
  assert.equal(new Set(actual.uids).size, actual.uids.length)
  const map = new Map(expected.uids.map((uid,i) => [uid, expected.weights[i]]))
  const match = map.size === actual.uids.length &&
    actual.uids.every((uid,i) => map.get(uid) === actual.weights[i])
  return match ? 'PASS' : 'BLOCK'
}

function legacyPass(snapshot, validator, row) {
  // No v1 distribution gate can consume an absent or unequal-length gateway row.
  if (!row || row.uids.length !== row.weights.length) return null
  const weights = row.uids.map((uid,i) => [uid, row.weights[i]])
  const proposal = {
    version:1, netuid:snapshot.netuid, block:snapshot.block,
    rows:[{uid:validator.uid, weights}],
  }
  return replay(snapshot, proposal, {}).status === 'PASS'
}

function counters() {
  return Object.fromEntries(scenarios.map(key => [
    key, {n:0, legacyPass:['length','missing'].includes(key) ? null : 0, pass:0, block:0, unknown:0}
  ]))
}

function* rows() {
  const paths = readdirSync(fixtures).filter(x => /^finney-\d+-\d+\.json$/.test(x)).sort()
  assert.equal(paths.length, 12)
  for (const name of paths) {
    const snapshot = validateSnapshot(JSON.parse(readFileSync(new URL(name,fixtures),'utf8')))
    assert.equal(name, 'finney-' + snapshot.netuid + '-' + snapshot.block + '.json')
    assert.equal(snapshot.metadata.chain.network, 'finney')
    for (const validator of snapshot.validators) {
      yield {snapshot, validator, probes:buildProbes(validator)}
    }
  }
}

export function benchmark() {
  const total = counters(), subnets = {}
  for (const {snapshot, validator, probes} of rows()) {
    const group = subnets[snapshot.netuid] ??= counters()
    for (const name of scenarios) {
      const probe = probes[name]
      const report = verify(packet(snapshot, validator, probe))
      assert.equal(report.status, baseline(probe))
      const old = legacyPass(snapshot, validator, probe[1])
      for (const tally of [group[name], total[name]]) {
        assert.equal(old === null, tally.legacyPass === null)
        if (old) tally.legacyPass++
        tally[report.status.toLowerCase()]++
        tally.n++
      }
    }
  }
  assert.equal(total.control.n,134)
  return {epochs:12, origin:'Constructed probes on published Finney rows', total, subnets}
}

export function example(name) {
  assert(scenarios.includes(name), 'Expected one of ' + scenarios.join(', '))
  for (const {snapshot, validator, probes} of rows()) {
    // Prefer a row the distribution check allowed to show different semantics.
    if (legacyPass(snapshot, validator, probes[name][1]) !== false) {
      // Export independent arrays so a UI edit cannot change its own reference.
      return JSON.parse(JSON.stringify(packet(snapshot, validator, probes[name])))
    }
  }
  throw new Error('No example matched')
}

function main(args) {
  if (args.length === 2 && args[0] === '--example') {
    return console.log(JSON.stringify(example(args[1]), null, 2))
  }
  if (args.length === 1 && args[0] === '--vectors') {
    const data = Array.from(rows(), ({snapshot:s, validator:v, probes:p}) => [
      s.netuid, s.block, v.uid, p.control[0], p.filtered[0]
    ])
    return console.log(JSON.stringify(data))
  }
  if (args.length > 1 || (args.length && args[0] !== '--json')) {
    throw new Error('Use --json, --vectors or --example SCENARIO')
  }
  const result = benchmark()
  if (args.length) return console.log(JSON.stringify(result, null, 2))
  assert.deepEqual(result, JSON.parse(readFileSync(summary,'utf8')))
  console.table(result.total)
  console.log('Synthetic probes checked against the stored result. Missing legacy rows are unscorable.')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2))
}
