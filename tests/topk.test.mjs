import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { replay, validateCandidate } from '../src/check.mjs';
import { topK } from '../src/topk.mjs';

const root = new URL('../', import.meta.url);
const fixture = name => JSON.parse(readFileSync(new URL('fixtures/' + name + '.json', root)));
const settlement = fixture('finney-51-9756416');
const close = (value, expected) => assert.ok(Math.abs(value - expected) < 1e-10, value + ' vs ' + expected);

function synthetic(weights) {
  return {
    version: 1, netuid: 5, block: 88, kappa: 0.5,
    miners: weights.map(([uid]) => ({ uid })),
    validators: [{ uid: 0, stake: 1, weights }]
  };
}

function python(args, input) {
  const executable = process.platform === 'win32' ? 'python' : 'python3';
  const child = spawnSync(executable, ['-B', ...args], {
    cwd: root, input, encoding: 'utf8', windowsHide: true, timeout: 15000
  });
  if (child.error) throw child.error;
  assert.equal(child.status, 0, child.stderr);
  return child.stdout.trimEnd();
}

test('single SN51 validator revision changes only [66,82] between a lost miner and a pass', () => {
  const remove = topK(settlement, 3, 30);
  const retain = topK(settlement, 3, 31);
  assert.equal(remove.rows.length, 1);
  assert.equal(remove.rows[0].weights.length, 30);
  assert.deepEqual(retain.rows[0].weights.filter(([uid]) => uid === 66), [[66, 82]]);
  assert.deepEqual(retain.rows[0].weights.filter(([uid]) => uid !== 66), remove.rows[0].weights);
  const blocked = replay(settlement, remove);
  const allowed = replay(settlement, retain);
  assert.equal(blocked.status, 'BLOCK');
  assert.equal(allowed.status, 'PASS');
  assert.deepEqual(blocked.points[1].violations, ['lost']);
  assert.equal(blocked.points[1].lost, 1);
  close(blocked.points[1].stake, 67.12077746646838);
  close(blocked.peak, 0.9460189476081783);
  close(allowed.peak, 0.8447818983994041);
  const change = blocked.step(1).changes.find(m => m.uid === 66);
  close(change.before, 0.0010123704920876535);
  assert.equal(change.after, 0);
  close(change.supportBefore, 1);
  close(change.supportAfter, 0.3287922253353161);
  assert.equal(change.capAfter, 0);
  close(allowed.step(1).changes.find(m => m.uid === 66).after, 0.0010210495790770845);
});

test('cutoff ties are selected before rounding and target UIDs sort numerically', () => {
  const s = synthetic([[50, 65535], [102, 10.01], [2, 10.01], [1, 10.001]]);
  const before = structuredClone(s);
  const p = topK(s, 0, 2);
  assert.deepEqual(p, {
    version: 1, netuid: 5, block: 88,
    rows: [{ uid: 0, weights: [[2, 10], [50, 65535], [102, 10]] }]
  });
  assert.equal(validateCandidate(s, p), p);
  assert.deepEqual(topK(s, 0, 10), topK(s, 0, 4));
  p.rows[0].weights[0][1] = 3;
  assert.deepEqual(s, before);
  const sn8 = topK(fixture('finney-8-9756459'), 1, 3);
  assert.equal(sn8.rows[0].weights.length, 6);
});

test('halfway values round to even and emitted zero weights disappear', () => {
  const s = synthetic([[7, 65535], [6, 0.5], [4, 1.5], [5, 2.5], [8, 3.5], [9, 4.5]]);
  assert.deepEqual(topK(s, 0, 6).rows[0].weights, [[4, 2], [5, 2], [7, 65535], [8, 4], [9, 4]]);
});

test('the scorer preserves self-votes for the epoch model to mask', () => {
  const s = synthetic([[0, 5], [9, 2]]);
  const p = topK(s, 0, 1);
  assert.deepEqual(p.rows[0].weights, [[0, 65535]]);
  assert.deepEqual(replay(s, p).points[1].clearedUids, [0]);
});

test('invalid K, unknown and empty rows, malformed scores and ambiguous identities fail explicitly', () => {
  const s = synthetic([[1, 8], [4, 3]]);
  for (const k of [0, -1, NaN, Infinity, 1.5, '2', true, 2 ** 53]) assert.throws(() => topK(s, 0, k));
  for (const uid of [1, -1, 65536, '0', false]) assert.throws(() => topK(s, uid, 1));
  for (const change of [
    { block: -1 }, { version: 2 }, { mechid: 1 }, { metadata: { mechid: 1 } },
    { netuid: 0 }, { miners: [{ uid: 1 }, { uid: 1 }] }, { validators: [...s.validators, ...s.validators] }
  ]) assert.throws(() => topK({ ...s, ...change }, 0, 1));
  for (const weights of [
    [], [[1, 0]], [[1, 1], [1, 2]], [[1, 2], [8, 1]], [[4, 1, 2]],
    [[1, -1]], [[1, 65536]], [[1, NaN]], [[1, '1']], [[1, Infinity]], [[1, 1e-40]]
  ]) assert.throws(() => topK({ ...s, validators: [{ uid: 0, stake: 1, weights }] }, 0, 1));
});

test('compact JSON matches the real Python scorer CLI byte for byte on public and SDK inputs', () => {
  for (const [name, uid, k] of [
    ['finney-51-9756416', 3, 30], ['finney-51-9756416', 3, 31],
    ['finney-8-9756459', 1, 3], ['finney-64-9756403', 252, 3], ['sn64', 252, 100]
  ]) {
    const stdout = python(['examples/scorer.py', 'fixtures/' + name + '.json',
      '--validator', String(uid), '--top-k', String(k)]);
    assert.equal(JSON.stringify(topK(fixture(name), uid, k)), stdout);
  }
});

test('Python parity includes half-even ties, very small positives and every nonempty SDK voter', () => {
  const inputs = [[synthetic([[3, 65535], [4, 0.5], [2, 1.5], [1, 2.5], [9, 1e-30]]), 0, 9]];
  for (const name of ['finney-51-9756416', 'finney-8-9756459', 'finney-64-9756403']) {
    const s = fixture(name);
    for (const v of s.validators) {
      if (!v.weights.length) continue;
      // Keep a single row to minimize data passed to the subprocess.
      const one = { ...s, validators: [v], metadata: undefined };
      for (const k of [1, 3, v.weights.length]) inputs.push([one, v.uid, k]);
    }
  }
  const stdout = python(['-c', [
    'import json, sys',
    'from examples.scorer import make_patch',
    'for snapshot, uid, k in json.load(sys.stdin):',
    '    print(json.dumps(make_patch(snapshot, k, uid), separators=(",", ":")))'
  ].join('\n')], JSON.stringify(inputs));
  assert.deepEqual(stdout.split(/\r?\n/), inputs.map(args => JSON.stringify(topK(...args))));
});
