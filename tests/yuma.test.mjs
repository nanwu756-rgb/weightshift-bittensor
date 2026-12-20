import assert from 'node:assert/strict';
import test from 'node:test';
import { epoch } from '../src/yuma.mjs';

function snapshot(uids, validators, kappa = 0.5) {
  return {
    version: 1, netuid: 1, block: 1, name: 'Fixture', source: 'Test only',
    capturedAt: '2026-01-01T00:00:00Z', kappa,
    miners: uids.map(uid => ({ uid })), validators
  };
}

function close(actual, expected, label = '') {
  assert.ok(Math.abs(actual - expected) <= 1e-12, label + ' ' + actual + ' vs ' + expected);
}

// Numeric cases from Subtensor e51a541, tests/math.rs L1745–1771.
// Restore row sums to 1 with an extra target. Only the first three columns
// are covered by the upstream assertions. Zero-stake rows are prefiltered.
test('upstream sparse weighted medians at four different kappa values', () => {
  const rows = [
    { uid: 4, stake: 75, weights: [[1, 2], [2, 4], [3, 4]] },
    { uid: 5, stake: 25, weights: [[1, 3], [2, 1], [3, 6]] }
  ];
  const more = [
    { ...rows[0], stake: 30 }, { ...rows[1], stake: 20 },
    { uid: 6, stake: 50, weights: [[2, 5], [3, 5]] }
  ];
  for (const [kappa, validators, expected] of [
    [0.24, rows, [0, 0.3, 0.4]],
    [0.26, rows, [0, 0.2, 0.4]],
    [0.76, rows, [0, 0.2, 0.1]],
    [0.51, more, [0, 0, 0.4]]
  ]) {
    const result = epoch(snapshot([0, 1, 2, 3], validators, kappa));
    assert.deepEqual(result.miners.slice(0, 3).map(m => m.consensus), expected);
  }
});

test('upstream inclusive 51% boundary and a stake just below it', () => {
  const evaluate = stake => epoch(snapshot([0, 1], [
    { uid: 2, stake: 100 - stake, weights: [[0, 1], [1, 1]] },
    { uid: 3, stake, weights: [[0, 1]] }
  ], 0.51)).miners[0].consensus;
  assert.equal(evaluate(51), 1);
  assert.equal(evaluate(50.99999999), 0.5);
  assert.equal(evaluate(49), 0.5);
});

// Subtensor e51a541, tests/epoch.rs test_512_graph.
test('64 equal validators, 448 equal targets match the upstream u16 outputs', () => {
  const ids = Array.from({ length: 512 }, (_, uid) => uid);
  const weights = ids.slice(64).map(uid => [uid, 65535]);
  const rows = ids.slice(0, 64).map(uid => ({ uid, stake: 328_125_000_000_000, weights }));
  const { miners, validators, retained } = epoch(snapshot(ids, rows));
  for (const m of miners) {
    const expected = m.uid < 64 ? 0 : 146;
    assert.equal(Math.floor(m.consensus * 65535), expected);
    assert.equal(Math.floor(m.incentive * 65535), expected);
  }
  for (const v of validators) close(v.trust, 1);
  close(retained, 1);
});

test('upstream owner exception, renormalization after diagonal masking', () => {
  const row = { uid: 0, stake: 1, weights: [[0, 32767], [1, 32767]] };
  const owner = epoch(snapshot([0, 1], [{ ...row, owner: true }]));
  assert.deepEqual(owner.miners.map(m => m.incentive), [0.5, 0.5]);
  const normal = epoch(snapshot([0, 1], [row]));
  assert.deepEqual(normal.miners.map(m => m.incentive), [0, 1]);
  assert.deepEqual(normal.validators[0].weights, [[1, 1]]);
});

test('upstream ten self-only rows, empty rows or no validators produce no incentive', () => {
  const ids = Array.from({ length: 10 }, (_, uid) => uid);
  const self = ids.map(uid => ({ uid, stake: 1, weights: [[uid, 65535]] }));
  for (const rows of [self, [{ uid: 30, stake: 1, weights: [] }], []]) {
    const result = epoch(snapshot(ids, rows));
    for (const { uid, ...rest } of result.miners) {
      assert.deepEqual(rest, { rank: 0, incentive: 0, support: 0, consensus: 0 });
    }
    for (const v of result.validators) assert.equal(v.trust, 0);
    assert.equal(result.retained, 0);
  }
});

test('empty permitted rows retain voting stake and can prevent consensus', () => {
  const rows = [
    { uid: 7, stake: 1, weights: [[42, 1]] },
    { uid: 6, stake: 3, weights: [] }
  ];
  const result = epoch(snapshot([42], rows));
  assert.deepEqual(result.miners[0], { uid: 42, rank: 0, incentive: 0, support: 0.25, consensus: 0 });
  assert.deepEqual(result.validators.map(v => v.stakeShare), [0.25, 0.75]);
});

test('unanimity counts even a positive stake below float precision at the total', () => {
  const rows = [
    { uid: 20, stake: 1e25, weights: [[2, 1]] },
    { uid: 21, stake: 1e-15, weights: [[1, 1], [2, 1]] }
  ];
  assert.deepEqual(epoch(snapshot([1, 2], rows, 1)).miners.map(m => m.consensus), [0, 0.5]);
  rows[1].weights = [[1, 1]];
  assert.equal(epoch(snapshot([1, 2], rows, 1)).retained, 0);
});

test('clip once before stake aggregation, keep raw rank, ignore observed incentives', () => {
  const s = snapshot([29, 13, 47], [
    { uid: 2, stake: 6, weights: [[13, 1], [29, 1]] },
    { uid: 3, stake: 4, weights: [[13, 9], [47, 1]] }
  ]);
  s.miners[2].incentive = 1;
  const original = structuredClone(s);
  const result = epoch(s);
  assert.deepEqual(result.miners.map(m => m.consensus), [0.5, 0.5, 0]);
  assert.deepEqual(result.miners.map(m => m.support), [0.6, 1, 0.4]);
  assert.deepEqual(result.miners.map(m => m.rank), [0.3, 0.5, 0]);
  assert.deepEqual(result.validators.map(v => v.trust), [1, 0.5]);
  close(result.retained, 0.8);
  close(result.miners[0].incentive, 0.375);
  close(result.miners[1].incentive, 0.625);
  assert.equal(result.miners[2].incentive, 0);
  result.validators[0].weights[0][1] = 200;
  assert.deepEqual(s, original);
  const reverse = epoch({ ...s, validators: [...s.validators].reverse() });
  assert.deepEqual(result.miners, reverse.miners);
});

// Independent dense oracle for small integer fixtures. Enumerate every
// possible cap and compare supporting stake with integer cross-products.
// No sorting, running quantile, or production helper is shared.
function reference(s, percent) {
  const stake = s.validators.map(v => v.stake);
  const sum = a => a.reduce((x, y) => x + y, 0);
  const total = sum(stake);
  const rows = s.validators.map(v => {
    const raw = s.miners.map(m => m.uid === v.uid && !v.owner ? 0 :
      (v.weights.find(([target]) => m.uid === target)?.[1] ?? 0));
    const mass = sum(raw);
    return raw.map(w => mass ? w / mass : 0);
  });
  const support = j => sum(rows.map((r, i) => r[j] > 0 ? stake[i] : 0)) / total;
  const caps = s.miners.map((_, j) => Math.max(0, ...rows.map(r => r[j]).filter(w =>
    sum(rows.map((r, i) => r[j] >= w ? stake[i] : 0)) * 100 >= percent * total)));
  const clipped = rows.map(r => r.map((w, j) => Math.min(w, caps[j])));
  const ranks = caps.map((_, j) => sum(clipped.map((r, i) => r[j] * stake[i])) / total);
  const retained = sum(ranks);
  return {
    retained, trust: clipped.map(sum),
    miners: ranks.map((rank, j) => ({
      consensus: caps[j], rank, incentive: retained ? rank / retained : 0, support: support(j)
    }))
  };
}

test('1,000 deterministic randomized snapshots agree with an exhaustive dense oracle', () => {
  let seed = 0x51a541;
  const random = n => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * n);
  };
  for (let i = 0; i < 1000; i++) {
    const ids = Array.from({ length: 1 + random(11) }, (_, j) => j * 7 + 9);
    const rows = Array.from({ length: 1 + random(10) }, (_, j) => ({
      uid: j * 7 + 9, stake: 1 + random(9), owner: j === 0 && random(2) === 1,
      weights: ids.filter(() => random(3) > 0).map(uid => [uid, 1 + random(5)])
    }));
    const percent = [1, 25, 33, 49, 50, 51, 67, 75, 99, 100][random(10)];
    const s = snapshot(ids, rows, percent / 100);
    const actual = epoch(s);
    const expected = reference(s, percent);
    close(actual.retained, expected.retained, 'retained case ' + i);
    for (const [j, m] of actual.miners.entries()) {
      assert.equal(m.uid, ids[j]);
      for (const [key, value] of Object.entries(expected.miners[j])) {
        assert.ok(m[key] >= 0 && m[key] <= 1);
        close(m[key], value, key + ' case ' + i);
      }
    }
    for (const [j, v] of actual.validators.entries()) {
      assert.equal(v.uid, rows[j].uid);
      close(v.trust, expected.trust[j], 'trust case ' + i);
    }
    close(actual.validators.reduce((x, v) => x + v.trust * v.stakeShare, 0), actual.retained);
    close(actual.miners.reduce((x, m) => x + m.incentive, 0), actual.retained ? 1 : 0);
  }
});
