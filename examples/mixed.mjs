#!/usr/bin/env node
// Selected stress case on a frozen input. All replacement rows are hypothetical.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { bundle, defaults, plan, replay, unpack } from '../src/check.mjs';

const { values } = parseArgs({ options: { write: { type: 'boolean' } } });
const file = new URL('../fixtures/mixed.case.json', import.meta.url);
const snapshot = JSON.parse(readFileSync(new URL('../fixtures/sn64.json', import.meta.url), 'utf8'));
assert.equal(snapshot.netuid, 64);
assert.equal(snapshot.block, 9756364, 'Expected the captured SN64 case at block 9756364');

// Two configurations of the same peak-relative score calibration.
const exponents = new Map([[252, 0.6], [1, 0.6], [59, 3], [46, 3], [61, 3]]);
const rows = Array.from(exponents, ([uid, exponent]) => {
  const original = snapshot.validators.find(v => v.uid === uid);
  const max = Math.max(...original.weights.map(([, w]) => w));
  const weights = original.weights
    .map(([target, w]) => [target, Math.round(65535 * (w / max) ** exponent)])
    .filter(([, w]) => w > 0);
  return { uid, weights };
});
const candidate = { version: 1, netuid: snapshot.netuid, block: snapshot.block, rows };
const selected = bundle(snapshot, candidate, defaults);
const baseline = replay(snapshot, candidate, defaults);
const final = baseline.step(rows.length).after;

function check(order) {
  const run = replay(snapshot, candidate, { ...defaults, order });
  assert.deepEqual(run.step(rows.length).after, final, 'Every order must end at the same state');
  assert.deepEqual(run.points.at(-1).violations, []);
  return {
    order: run.order.join(' '), status: run.status, first: run.first,
    peak: run.peak, maxLoss: Math.max(...run.points.map(p => p.drop)),
    finalMoved: run.points.at(-1).moved
  };
}

const presets = ['largest', 'smallest', 'uid'].map(check);
assert.ok(presets.every(p => p.status === 'BLOCK' && p.first > 0 && p.first < rows.length));

// Enumerate all 5! orders as an independent check on the bounded planner.
function* permutations(left, prefix = []) {
  if (!left.length) yield prefix;
  for (const uid of left) {
    yield* permutations(left.filter(v => v !== uid), [...prefix, uid]);
  }
}
const all = Array.from(permutations([...exponents.keys()].sort((a, b) => a - b)), check);
const passing = all.filter(p => p.status === 'PASS').sort((a, b) => a.peak - b.peak);
assert.equal(all.length, 120);
assert.equal(passing.length, 20);
const suggestion = plan(snapshot, candidate, defaults);
assert.equal(suggestion.status, 'found');
const verified = check(suggestion.order);
assert.equal(verified.status, 'PASS');
assert.ok(passing.some(p => p.order === verified.order));

if (values.write) writeFileSync(file, JSON.stringify(selected) + '\n');
assert.deepEqual(unpack(JSON.parse(readFileSync(file, 'utf8'))), selected);
console.log('SN64 mixed calibration stress case at block', snapshot.block);
console.table([...presets, verified, passing[0]].map((row, i) => ({
  method: ['largest', 'smallest', 'uid', 'planner', 'minimum peak'][i],
  ...row, first: row.first ?? '-', peak: row.peak.toFixed(4),
  maxLoss: row.maxLoss.toFixed(4), finalMoved: row.finalMoved.toFixed(4)
})));
console.log(passing.length, 'of', all.length, 'orders passed every step.');
